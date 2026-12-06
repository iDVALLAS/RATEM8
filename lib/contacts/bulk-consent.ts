/**
 * lib/contacts/bulk-consent.ts — record the permission a loan officer
 * already holds for their past clients, in one step (D12.2). SERVER-ONLY.
 *
 * Owner, 2026-11-19: "i have permission" (for texts and M8 calls to past
 * clients). Many loan applications carry a signed consent to calls and
 * texts; this puts that permission on file so the send gate can see it,
 * with where the proof lives.
 *
 * Guardrails:
 *  - only the loan officer's own past clients
 *  - never contacts on hold, or from a previous employer's system
 *    (permission given to another company doesn't carry over)
 *  - never anyone who said stop: a revocation always wins
 *  - the loan officer confirms each point that makes the permission valid,
 *    and every entry names where the proof is
 *  - AI-voice calls need permission that covers an artificial or AI voice,
 *    confirmed separately
 *  - each entry is in the consent log and the audit log, so it can be
 *    reviewed or undone
 *  - D93: from an import's "Record permission for this import" (or people
 *    picked on Contacts), only those people are covered
 *  - D96: the pop-up after an import records it in one step
 *    (`previewImportConsent` / `recordImportConsent`, rules in
 *    ./import-consent.ts): the import's people only, each checked with
 *    `canSee`, every count worked out again here; agents, stops, holds,
 *    previous employers' lists and do-not-call left out; each entry carries
 *    the import's id so undoing the import takes it back
 *  - D116: the page covers the people you picked (an import, a selection or a
 *    list) or your whole book's past clients, split into past clients,
 *    agents, leads and everyone else, each with its own settings and proof
 *    (rules in ./pick-consent.ts). Your word is recorded as your word; the
 *    send gate decides what it allows.
 */
import { accountStore, type User } from "@/lib/accounts/store";
import { contactsImportCopy } from "@/lib/content/contacts-import";
import { eventId, leadEventStore } from "@/lib/leads/events";
import { importedLeadCallable, isImportedLead } from "@/lib/leads/backfill";
import { BOOK_CAP, CONSENT_BATCH, contactStore, listAll, PICKER_CAP, type Contact, type ConsentEntry } from "./store";
import { canSee } from "./service";
import { getImport } from "./imports";
import { chunks, entriesFor, selection, sortPeople, type Entry, type Kinds, type LeftOut } from "./import-consent";
import { HOWS, PICK_GROUPS, PROOF_MAX, pickEntries, pickPairs, pickProblem, sortPicked, type PickEntry, type PickGroup, type PickLeft, type PickSettings, type PickSorted } from "./pick-consent";
import { importPeople } from "./imports";
import { checkScope, scopePeople } from "./scope";
import { recordPermissionCopy } from "@/lib/content/record-permission";
import { z } from "zod";
import { MAX_CONTACT_TAGS, sameTag } from "./tags";

// ---- D116: Record permission for the people you picked (or the whole book's past clients) ----

/** Who the page covers: an import's people, the people picked on Contacts or a list (`scope`), else your past clients. */
export type Who = { importId: string | null; scope: string; since: number | null };
export type WhoMode = "import" | "picked" | "book";

/** The people a page covers, each one the viewer may see; the whole book means your own past clients (closed in or after `since`). */
export async function whoPeople(actor: User, who: Who): Promise<{ mode: WhoMode; people: Contact[]; importId: string | null }> {
  const imp = who.importId && IMP.test(who.importId) ? who.importId : null;
  if (imp) return { mode: "import", people: await importPeople(actor, imp), importId: imp };
  const sc = checkScope(new URLSearchParams(who.scope.slice(0, 20_000)));
  if (sc) return { mode: "picked", people: await scopePeople(actor, sc), importId: null };
  const { contacts } = await listAll({ ownerUserId: actor.id, kind: "contact" });
  const since = who.since && who.since >= 1990 && who.since <= 2100 ? who.since : null;
  return { mode: "book", people: contacts.filter((c) => c.relationship === "past_client" && (!since || (!!c.loan?.closedOn && Number(c.loan.closedOn.slice(0, 4)) >= since))), importId: null };
}

async function logsFor(people: readonly Contact[]): Promise<ConsentEntry[]> {
  const out: ConsentEntry[] = [];
  for (const part of chunks(people.map((c) => c.id), 500)) out.push(...(await contactStore().consentsFor(part)));
  return out;
}

const countsOf = (s: PickSorted<Contact>) => Object.fromEntries(PICK_GROUPS.map((g) => [g, s.groups[g].length])) as Record<PickGroup, number>;

export type PickedPreview = { mode: WhoMode; total: number; counts: Record<PickGroup, number>; have: Record<PickGroup, number>; left: PickLeft; canRecord: boolean };

/** What the page shows at the top: who's in each group, who already has text permission, and who's left alone. Saves nothing. */
export async function previewPicked(actor: User, who: Who): Promise<PickedPreview> {
  return previewOf(actor, await whoPeople(actor, who));
}

/** The same, for people the page already read with `whoPeople`. */
export async function previewOf(actor: User, w: { mode: WhoMode; people: Contact[] }): Promise<PickedPreview> {
  const { mode, people } = w;
  const sorted = sortPicked(people, await logsFor(people), actor.id);
  return { mode, total: people.length, counts: countsOf(sorted), have: sorted.have, left: sorted.left, canRecord: actor.role !== "assistant" && actor.status === "active" };
}

const Cells = z.object({ textService: z.boolean(), textMarketing: z.boolean(), callService: z.boolean(), callMarketing: z.boolean(), aiCall: z.boolean() }).strict();
const Setting = z.object({ on: z.boolean(), kinds: Cells, how: z.enum(HOWS), proof: z.string().max(2000) }).strict();
export const PickSettingsSchema = z.object({ past: Setting, agents: Setting, leads: Setting, others: Setting }).strict();

export type PickedResult = { ok: true; people: number; entries: number; already: number; byGroup: Record<PickGroup, number> } | { ok: false; error: string };

/**
 * Records the yes for every ticked group, worked out again here from the server's own reading of who's covered
 * (never the browser's counts). Left alone: holds, previous employers' lists, stops, and anyone outside your own book.
 */
export async function recordPickedConsent(actor: User, who: Who, raw: unknown, confirms: { ours: boolean; aiVoice: boolean }, now = new Date()): Promise<PickedResult> {
  const c = recordPermissionCopy;
  if (actor.status !== "active" || actor.role === "assistant") return { ok: false, error: c.err.assistant };
  const parsed = PickSettingsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: c.err.bad };
  const settings = parsed.data as PickSettings;
  const { people, importId } = await whoPeople(actor, who);
  const logs = await logsFor(people);
  const sorted = sortPicked(people, logs, actor.id);
  const counts = countsOf(sorted);
  const problem = pickProblem(settings, counts, confirms);
  if (problem) return { ok: false, error: c.err[problem] };
  const at = now.toISOString();
  const day = at.slice(0, 10);
  const logOf = new Map<string, ConsentEntry[]>();
  for (const e of logs) logOf.set(e.contactId, [...(logOf.get(e.contactId) ?? []), e]);
  const write: PickEntry[] = [];
  const byGroup = Object.fromEntries(PICK_GROUPS.map((g) => [g, 0])) as Record<PickGroup, number>;
  const allowed: Contact[] = [];
  let already = 0;
  for (const g of PICK_GROUPS) {
    const s = settings[g];
    if (!s.on) continue;
    const proof = s.proof.trim().replace(/\s+/g, " ").slice(0, PROOF_MAX);
    // Past clients' permission counts from the loan's closing for the reassigned-number check (lib/messaging/service.ts reads this mark).
    const stamp = g === "past" ? `${proof} (recorded for past clients by ${actor.email}, ${day})` : `${proof} (recorded by ${actor.email}, ${day})`;
    for (const p of sorted.groups[g]) {
      const es = pickEntries(p.id, s, logOf.get(p.id) ?? [], { proof: stamp.slice(0, 500), at, actor: actor.email, importId });
      if (!es.length) already++;
      write.push(...es);
      allowed.push(p);
      byGroup[g]++;
    }
  }
  const store = contactStore();
  for (const part of chunks(write, CONSENT_BATCH)) await store.addConsents(part);
  await refreshLeadEvents(actor.id, allowed, logOf, write).catch(() => 0);
  const how = (g: PickGroup) => (settings[g].on && counts[g] ? `${g}:${settings[g].how}:${pickPairs(settings[g]).map((x) => `${x.channel}.${x.purpose}`).join("+")}` : "");
  await accountStore().audit({
    at,
    actor: actor.email,
    action: "consent.bulk_grant",
    detail: { people: allowed.length, entries: write.length, already, ...byGroup, groups: PICK_GROUPS.map(how).filter(Boolean).join(" "), ...sorted.left, importId, scoped: who.scope ? people.length : null },
  });
  return { ok: true, people: allowed.length, entries: write.length, already, byGroup };
}

// ---- D96: the permission pop-up after an import ----

const IMP = /^imp_[A-Za-z0-9_-]{6,40}$/;
const nameOf = (c: Contact) => `${c.firstName} ${c.lastName}`.trim() || c.email || c.phone || "(no name)";

export type PickPerson = { id: string; name: string };
export type ImportConsentPreview =
  | { ok: true; past: PickPerson[]; others: PickPerson[]; counts: { past: number; others: number }; left: LeftOut; capped: boolean; canRecord: boolean }
  | { ok: false; error: "gone" };

/** The import's people this user may see, with their consent logs, sorted into the two groups (read in pages; nothing changes). */
async function importGroups(actor: User, importId: string) {
  const run = IMP.test(importId) ? await getImport(actor, importId) : null;
  if (!run) return null;
  const store = contactStore();
  const people = (await store.byImport(run.owner, run.id, BOOK_CAP)).filter((c) => canSee(actor, c));
  const entries: ConsentEntry[] = [];
  for (const part of chunks(people.map((c) => c.id), 500)) entries.push(...(await store.consentsFor(part)));
  return { run, people, entries, sorted: sortPeople(people, entries) };
}

/** What the pop-up shows: the two groups (names for Pick who, up to PICKER_CAP each) and who's left out. Saves nothing. */
export async function previewImportConsent(actor: User, importId: string): Promise<ImportConsentPreview> {
  const g = await importGroups(actor, importId);
  if (!g) return { ok: false, error: "gone" };
  const byName = (a: PickPerson, b: PickPerson) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);
  const pick = (list: Contact[]) => list.map((c) => ({ id: c.id, name: nameOf(c).slice(0, 80) })).sort(byName).slice(0, PICKER_CAP);
  const { past, others, left } = g.sorted;
  return { ok: true, past: pick(past), others: pick(others), counts: { past: past.length, others: others.length }, left, capped: past.length > PICKER_CAP || others.length > PICKER_CAP, canRecord: actor.role !== "assistant" };
}

export type ImportConsentInput = { past: boolean; others: boolean; unticked: string[]; kinds: Kinds; proof: string };
export type ImportConsentResult =
  | { ok: true; allowed: number; entries: number; already: number; tagged: number; tagFull: number; left: LeftOut; tagOnly: boolean }
  | { ok: false; error: string };

/**
 * Allow: records the yes for the people ticked (past clients as signed
 * consent with the proof line, the others on the loan officer's word), and
 * tags everyone else who could have been allowed "Check permission".
 * Counts come from the server's own reading of the import, never the
 * browser's; an unticked id that isn't one of this import's people refuses
 * the whole request before anything changes. An assistant can only tag.
 */
export async function recordImportConsent(actor: User, importId: string, input: ImportConsentInput, now = new Date()): Promise<ImportConsentResult> {
  const d = contactsImportCopy.done.dialog;
  if (actor.status !== "active") return { ok: false, error: d.failed };
  const g = await importGroups(actor, importId);
  if (!g) return { ok: false, error: d.failed };
  const ids = new Set(g.people.map((c) => c.id));
  if (input.unticked.some((id) => !ids.has(id))) return { ok: false, error: d.failed };
  const tagOnly = actor.role === "assistant";
  const pick = tagOnly ? { past: [], others: [], notAllowed: [...g.sorted.past, ...g.sorted.others] } : selection(g.sorted, input);
  const proof = input.proof.trim().replace(/\s+/g, " ").slice(0, 400);
  const k = input.kinds;
  if (!tagOnly) {
    if (!pick.past.length && !pick.others.length) return { ok: false, error: d.pickSome };
    if (!(k.text || k.call || (k.aiCall && pick.past.length)) || !(k.service || k.marketing)) return { ok: false, error: d.pickSome };
    if (pick.past.length && proof.length < 12) return { ok: false, error: d.proofShort };
  }
  const at = now.toISOString();
  const day = at.slice(0, 10);
  const logOf = new Map<string, ConsentEntry[]>();
  for (const e of g.entries) logOf.set(e.contactId, [...(logOf.get(e.contactId) ?? []), e]);
  const base = (text: string) => ({ proof: `${text} (recorded by ${actor.email} after import, ${day})`.slice(0, 500), at, actor: actor.email, importId: g.run.id });
  const write: Entry[] = [];
  let already = 0;
  for (const [group, list, text] of [["past", pick.past, proof], ["others", pick.others, d.othersProof]] as const) {
    for (const c of list) {
      const es = entriesFor(c.id, group, k, logOf.get(c.id) ?? [], base(text));
      if (!es.length) already++;
      write.push(...es);
    }
  }
  const store = contactStore();
  for (const part of chunks(write, CONSENT_BATCH)) await store.addConsents(part);
  // Everyone who could have been allowed and wasn't: the removable tag.
  const tag = d.checkTag;
  const tagged: Contact[] = [];
  let tagFull = 0;
  for (const c of pick.notAllowed) {
    if (c.tags.some((t) => sameTag(t, tag))) continue;
    if (c.tags.length >= MAX_CONTACT_TAGS) {
      tagFull++;
      continue;
    }
    tagged.push({ ...c, tags: [...c.tags, tag], updatedAt: at });
  }
  for (const part of chunks(tagged, 200)) await store.putMany(part);
  if (tagged.length) {
    const { onTagsAdded } = await import("@/lib/campaigns/service");
    await onTagsAdded(tagged.map((contact) => ({ contact, added: [tag] })), now).catch(() => 0);
  }
  // D87.3: an imported lead the loan officer just allowed for texts or calls is one "you can call".
  await refreshLeadEvents(g.run.owner, [...pick.past, ...pick.others], logOf, write).catch(() => 0);
  await accountStore().audit({
    at,
    actor: actor.email,
    action: tagOnly ? "contacts.tags.add" : "consent.import_grant",
    detail: { importId: g.run.id, allowed: pick.past.length + pick.others.length, past: pick.past.length, others: pick.others.length, entries: write.length, already, tagged: tagged.length, tagFull, ...g.sorted.left, channels: [k.text && "text", k.call && "call", k.aiCall && "ai_call"].filter(Boolean).join(","), purposes: [k.service && "service", k.marketing && "marketing"].filter(Boolean).join(",") },
  });
  return { ok: true, allowed: pick.past.length + pick.others.length, entries: write.length, already, tagged: tagged.length, tagFull, left: g.sorted.left, tagOnly };
}

/** Imported leads whose import event already exists: "you can call" read again with the new entries. */
async function refreshLeadEvents(owner: string, allowed: Contact[], logOf: Map<string, ConsentEntry[]>, written: readonly (Entry | PickEntry)[]): Promise<number> {
  const leads = allowed.filter(isImportedLead);
  if (!leads.length) return 0;
  const events = leadEventStore();
  const byId = new Map((await events.list(owner)).map((e) => [e.id, e]));
  const newOf = new Map<string, (Entry | PickEntry)[]>();
  for (const e of written) newOf.set(e.contactId, [...(newOf.get(e.contactId) ?? []), e]);
  const changes = leads.flatMap((c) => {
    const ev = byId.get(eventId(owner, c.id, "import"));
    if (!ev || ev.origin !== "import" || ev.contactId !== c.id) return [];
    const namesYou = importedLeadCallable(c, [...(logOf.get(c.id) ?? []), ...(newOf.get(c.id) ?? [])]);
    return ev.namesYou !== namesYou ? [{ id: ev.id, namesYou }] : [];
  });
  return changes.length ? events.setImportedNamesYou(owner, changes) : 0;
}
