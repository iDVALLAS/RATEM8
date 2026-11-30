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
 */
import { accountStore, type User } from "@/lib/accounts/store";
import { contactsImportCopy } from "@/lib/content/contacts-import";
import { eventId, leadEventStore } from "@/lib/leads/events";
import { importedLeadCallable, isImportedLead } from "@/lib/leads/backfill";
import { BOOK_CAP, CONSENT_BATCH, contactStore, listAll, PICKER_CAP, type Contact, type ConsentEntry, type Evidence, type Purpose } from "./store";
import { canSee, summarize } from "./service";
import { getImport } from "./imports";
import { chunks, entriesFor, selection, sortPeople, type Entry, type Kinds, type LeftOut } from "./import-consent";
import { MAX_CONTACT_TAGS, sameTag } from "./tags";

export type BulkConsentInput = {
  /** "text" and/or "ai_call". */
  channels: ("text" | "ai_call")[];
  purposes: Purpose[];
  evidence: Extract<Evidence, "written" | "web_form">;
  /** Where the signed permission lives (for example, "TCPA consent in our application, signed at application, copies in ARIVE"). */
  proof: string;
  /** The loan officer confirms each of these. */
  confirms: { namesUs: boolean; canProduce: boolean; coversAiVoice: boolean };
  /** Only clients whose loan closed in or after this year (optional). */
  sinceYear?: number | null;
  /** D93: only these people (an import's, or the ones picked on Contacts). */
  onlyIds?: ReadonlySet<string> | null;
};

export type BulkPreview = { eligible: Contact[]; skipped: { stopped: number; held: number; priorEmployer: number; notPastClient: number } };

export async function previewBulk(actor: User, sinceYear: number | null = null, onlyIds?: ReadonlySet<string> | null): Promise<BulkPreview> {
  const { contacts: all } = await listAll({ ownerUserId: actor.id, kind: "contact" });
  const contacts = onlyIds ? all.filter((c) => onlyIds.has(c.id)) : all;
  const consents = await contactStore().consentsFor(contacts.map((c) => c.id));
  const out: BulkPreview = { eligible: [], skipped: { stopped: 0, held: 0, priorEmployer: 0, notPastClient: 0 } };
  for (const c of contacts) {
    if (c.ownerUserId !== actor.id) continue;
    if (c.relationship !== "past_client") {
      out.skipped.notPastClient++;
      continue;
    }
    if (sinceYear && !(c.loan?.closedOn && Number(c.loan.closedOn.slice(0, 4)) >= sinceYear)) continue;
    if (c.locked) {
      out.skipped.held++;
      continue;
    }
    if (c.provenance === "prior_employer") {
      out.skipped.priorEmployer++;
      continue;
    }
    const s = summarize(consents.filter((e) => e.contactId === c.id));
    if (Object.values(s).some((p) => p.service.evidence === "revoked" || p.marketing.evidence === "revoked")) {
      out.skipped.stopped++;
      continue;
    }
    out.eligible.push(c);
  }
  return out;
}

export async function recordBulkConsent(actor: User, input: BulkConsentInput, now = new Date()): Promise<{ ok: true; people: number; entries: number } | { ok: false; error: string }> {
  if (actor.role === "assistant") return { ok: false, error: "Only the loan officer can record permission for their clients." };
  const channels = [...new Set(input.channels)].filter((c) => c === "text" || c === "ai_call");
  const purposes = [...new Set(input.purposes)].filter((p) => p === "service" || p === "marketing");
  const proof = input.proof.trim();
  if (!channels.length || !purposes.length) return { ok: false, error: "Pick what the permission covers." };
  if (input.evidence !== "written" && input.evidence !== "web_form") return { ok: false, error: "Pick how they gave it." };
  if (proof.length < 12) return { ok: false, error: "Say where the signed permission is (the form, and where copies are kept)." };
  if (!input.confirms.namesUs || !input.confirms.canProduce) return { ok: false, error: "Confirm both points before recording." };
  if (channels.includes("ai_call") && !input.confirms.coversAiVoice) return { ok: false, error: "For M8 calls, confirm the permission covers calls with an artificial or AI voice." };
  const { eligible } = await previewBulk(actor, input.sinceYear ?? null, input.onlyIds ?? null);
  const at = now.toISOString();
  const store = contactStore();
  const stamp = `${proof.slice(0, 400)} (recorded for past clients by ${actor.email}, ${at.slice(0, 10)})`;
  let entries = 0;
  for (const c of eligible) for (const channel of channels) for (const purpose of purposes) {
    await store.addConsent({ contactId: c.id, channel, purpose, granted: true, evidence: input.evidence, proof: stamp, at, actor: actor.email });
    entries++;
  }
  await accountStore().audit({ at, actor: actor.email, action: "consent.bulk_grant", detail: { people: eligible.length, entries, channels: channels.join(","), purposes: purposes.join(","), evidence: input.evidence, aiVoice: channels.includes("ai_call"), sinceYear: input.sinceYear ?? null, ...(input.onlyIds ? { scoped: input.onlyIds.size } : {}), proof: proof.slice(0, 200) } });
  return { ok: true, people: eligible.length, entries };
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
async function refreshLeadEvents(owner: string, allowed: Contact[], logOf: Map<string, ConsentEntry[]>, written: Entry[]): Promise<number> {
  const leads = allowed.filter(isImportedLead);
  if (!leads.length) return 0;
  const events = leadEventStore();
  const byId = new Map((await events.list(owner)).map((e) => [e.id, e]));
  const newOf = new Map<string, Entry[]>();
  for (const e of written) newOf.set(e.contactId, [...(newOf.get(e.contactId) ?? []), e]);
  const changes = leads.flatMap((c) => {
    const ev = byId.get(eventId(owner, c.id, "import"));
    if (!ev || ev.origin !== "import" || ev.contactId !== c.id) return [];
    const namesYou = importedLeadCallable(c, [...(logOf.get(c.id) ?? []), ...(newOf.get(c.id) ?? [])]);
    return ev.namesYou !== namesYou ? [{ id: ev.id, namesYou }] : [];
  });
  return changes.length ? events.setImportedNamesYou(owner, changes) : 0;
}
