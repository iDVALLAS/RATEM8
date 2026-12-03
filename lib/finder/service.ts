/**
 * lib/finder/service.ts — Agent Finder for one loan officer's book (D106). SERVER-ONLY.
 *
 * `syncBook` reads the agents on the loan officer's own closed loans (contacts' loans, the loan
 * sync, D101 agent links) and the agents in their Contacts, merges them with what their own vendor
 * feed delivered, works out the events and stores both. `ingestVendor` takes one delivery from the
 * loan officer's own RETR, MMI or Modex account. Everything stays in that book: an owner or team
 * lead sees their own book, an assistant their loan officer's. Nothing here sends a message or
 * calls an AI model; vendor data never reaches one.
 */
import { createHash } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, listAll, type Contact } from "@/lib/contacts/store";
import { splitName } from "@/lib/contacts/normalize";
import { pipelineStore } from "@/lib/pipeline/store";
import { mloById } from "@/lib/config";
import { deriveEvents, firmKey, publicKeysOf, vendorEvents } from "./signals";
import { finderStore, SUPPRESSING, type Removal } from "./store";
import { readVendorAgent, vendorRecords } from "./vendor";
import { coreOfKey, emailHashOf, licenseKeyOf } from "./keys-pure";
import { STATE_FILES, isStateFile } from "./sources";
import { publicLeads, type PublicLead } from "./public-leads";
import { nameMatch, nameParts } from "./table";
import type { Closing, Detail, DetailField, FinderAgent, FinderEvent, LoanAgent, SourceId, VendorId } from "./types";

/** CC_FINDER="false" turns Agent Finder off everywhere (pages, actions, the connection link and the morning run). */
export const finderOn = (env: Record<string, string | undefined> = process.env) => env.CC_FINDER !== "false";

/** Whose book a person works in Agent Finder: an assistant's loan officer's, everyone else's own (never pooled). */
export function finderBook(u: User): string | null {
  if (u.status !== "active") return null;
  if (u.role === "assistant") return u.assistsUserId || null;
  return u.id;
}
/** Connecting a vendor feed or removing an agent is the book owner's (and a team lead's or owner's own book); assistants look. */
export const canManageFinder = (u: User) => u.status === "active" && u.role !== "assistant";

/** The states the book's loan officer is licensed in. */
export async function licensedStates(owner: string): Promise<string[]> {
  const u = await accountStore().userById(owner).catch(() => null);
  return [...new Set(mloById(u?.mloId)?.licenses.map((l) => l.state) ?? [])].sort();
}

const DAY = 86400000;
/** How far back a book reads public-file events about its own agents, and about anyone in its states (D106.1). */
export const FIND = { lookbackDays: 400, recentDays: 90 } as const;
/** The states with a loan officer file (where a partner loan officer known only by name and company can be matched). */
const LO_STATES = [...new Set(STATE_FILES.filter((s) => s.file?.role.startsWith("lo_") && !s.reserved && s.states !== "all").flatMap((s) => s.states as readonly string[]))];
const idFor = (owner: string, key: string) => `fa_${createHash("sha256").update(`${owner}|${key}`).digest("base64url").slice(0, 18)}`;
const nameKey = (first: string, last: string) => `${first} ${last}`.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

type Incoming = { first: string; last: string; firm: string | null; license: string | null; licenseState: string | null; email: string | null; phone: string | null; city?: string | null; state?: string | null; source: SourceId; at: string; contactId?: string | null };

function identity(p: { licenseKey: string | null; email: string | null; name: string; firm: string | null }) {
  if (p.licenseKey) return `lic:${p.licenseKey}`;
  if (p.email) return `em:${p.email.toLowerCase()}`;
  return `nf:${p.name}|${firmKey(p.firm)}`;
}

/** The agent this incoming record is: same license, else same email, else same name (at the same firm, or either firm unknown). */
export function findAgent(agents: FinderAgent[], p: Incoming): FinderAgent | undefined {
  const lic = licenseKeyOf(p.licenseState ?? p.state ?? null, p.license);
  if (lic) {
    // D106.1: the same license written two ways ("860834-SA", "860834") is the same agent.
    const core = coreOfKey(lic);
    const hit = agents.find((a) => a.licenseKey === lic) ?? agents.find((a) => publicKeysOf(a).has(core));
    if (hit) return hit;
  }
  if (p.email) {
    const h = emailHashOf(p.email);
    const hit = agents.find((a) => a.emailHashes.includes(h));
    if (hit) return hit;
  }
  if (p.contactId) {
    const hit = agents.find((a) => a.contactId === p.contactId);
    if (hit) return hit;
  }
  const nk = nameKey(p.first, p.last);
  if (!nk) return undefined;
  const fk = firmKey(p.firm);
  return agents.find((a) => nameKey(a.firstName, a.lastName) === nk && (!fk || !a.firm || firmKey(a.firm) === fk || a.closings.some((c) => firmKey(c.firm) === fk)));
}

function blankAgent(owner: string, p: Incoming): FinderAgent {
  const licenseKey = licenseKeyOf(p.licenseState ?? p.state ?? null, p.license);
  return {
    id: idFor(owner, identity({ licenseKey, email: p.email, name: nameKey(p.first, p.last), firm: p.firm })),
    ownerUserId: owner,
    firstName: p.first,
    lastName: p.last,
    firm: null,
    licenseState: null,
    licenseNumber: null,
    licenseKey: null,
    emailHashes: [],
    city: null,
    state: null,
    details: [],
    removed: [],
    closings: [],
    vendor: null,
    vendorPrev: null,
    vendorRaw: null,
    sources: [],
    contactId: null,
    hidden: false,
    createdAt: p.at,
    updatedAt: p.at,
  };
}

/** Adds what an incoming record says to the agent (a removed detail stays removed). Newer wins for the headline values. */
export function mergeInto(a: FinderAgent, p: Incoming): FinderAgent {
  const removed = (f: DetailField, v: string) => a.removed.some((r) => r.field === f && r.value.toLowerCase() === v.toLowerCase());
  const add = (field: DetailField, value: string | null | undefined) => {
    const v = (value ?? "").trim();
    if (!v || removed(field, v)) return false;
    const same = a.details.find((d) => d.field === field && d.value.toLowerCase() === v.toLowerCase() && d.source === p.source);
    // The list stays in the order details were last seen (same-day deliveries share a date, so order breaks the tie).
    if (same) {
      if (p.at > same.at) same.at = p.at;
      a.details.splice(a.details.indexOf(same), 1);
      a.details.push(same);
    } else a.details.push({ field, value: v, source: p.source, at: p.at });
    return true;
  };
  if (!a.firstName && !a.lastName) [a.firstName, a.lastName] = [p.first, p.last];
  if (add("firm", p.firm) && (!a.firm || p.at.slice(0, 10) >= a.updatedAt.slice(0, 10))) a.firm = p.firm!.trim();
  if (add("email", p.email)) {
    const h = emailHashOf(p.email!);
    if (!a.emailHashes.includes(h)) a.emailHashes.push(h);
  }
  add("phone", p.phone);
  const st = p.licenseState ?? p.state ?? null;
  if (p.license && add("license", st ? `${st} ${p.license}` : p.license) && st) {
    a.licenseState = st;
    a.licenseNumber = p.license;
    a.licenseKey = licenseKeyOf(st, p.license);
  }
  if (p.city && add("city", p.state ? `${p.city}, ${p.state}` : p.city)) {
    a.city = p.city;
    a.state = p.state ?? a.state;
  } else if (p.state && !a.state) a.state = p.state; // D106.1: a state without a city still places them (for joins by name and state)
  if (p.contactId) a.contactId ??= p.contactId;
  if (!a.sources.includes(p.source)) a.sources.push(p.source);
  a.details = a.details.slice(-60);
  return a;
}

/** The removal list, as sets (statuses that suppress). */
export async function suppressed(): Promise<{ lic: Set<string>; em: Set<string> }> {
  const list: Removal[] = await finderStore().removals();
  const on = list.filter((r) => SUPPRESSING.includes(r.status));
  // D106.1: each license also as its core, so "860834-SA" on a state file matches "860834" typed on the removal page.
  const lic = on.map((r) => r.licenseKey).filter((x): x is string => !!x);
  return { lic: new Set([...lic, ...lic.map(coreOfKey)]), em: new Set(on.map((r) => r.emailHash)) };
}
export const isSuppressed = (a: Pick<FinderAgent, "licenseKey" | "emailHashes"> & { publicKeys?: string[] }, s: { lic: Set<string>; em: Set<string> }) =>
  (!!a.licenseKey && (s.lic.has(a.licenseKey) || s.lic.has(coreOfKey(a.licenseKey)))) || (a.publicKeys ?? []).some((k) => s.lic.has(k)) || a.emailHashes.some((h) => s.em.has(h));

/** D106.1: the agent a public-file lead is: the same license, else the same name in that state with a brokerage in common. */
export function findPublic(agents: FinderAgent[], l: PublicLead): { a: FinderAgent; by: "key" | "name" } | undefined {
  const byKey = agents.find((a) => publicKeysOf(a).has(l.key) || (a.nameKeys ?? []).includes(l.key));
  if (byKey) return { a: byKey, by: (byKey.nameKeys ?? []).includes(l.key) ? "name" : "key" };
  const me = nameParts(`${l.first} ${l.last}`);
  const want = [l.firm, l.from].map(firmKey).filter(Boolean);
  if (!me || !want.length) return undefined;
  const a = agents.find((a) => {
    if (a.licenseKey && a.licenseState === l.state) return false;
    if (a.licenseState !== l.state && a.state !== l.state) return false;
    const firms = new Set([a.firm, ...a.details.filter((d) => d.field === "firm").map((d) => d.value), ...a.closings.map((c) => c.firm)].map(firmKey));
    return nameMatch(me, nameParts(`${a.firstName} ${a.lastName}`)) && want.some((f) => firms.has(f));
  });
  return a ? { a, by: "name" } : undefined;
}

/** Every agent on the book's own loans, one entry per loan and side. */
async function ownLoanAgents(owner: string): Promise<{ agent: LoanAgent; closing: Closing }[]> {
  const out: { agent: LoanAgent; closing: Closing }[] = [];
  const seen = new Set<string>();
  const loans = await pipelineStore().list(owner);
  for (const l of loans) {
    if (!l.closed || !l.agents?.length) continue;
    const closedOn = l.keyDates.closing ?? l.updatedAt.slice(0, 10);
    for (const a of l.agents) {
      const k = `${l.contactId ?? l.id}|${a.side}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ agent: a, closing: { contactId: l.contactId, loanId: l.id, closedOn, side: a.side, firm: a.firm, source: "own_loans" } });
    }
  }
  return out.concat(await contactLoanAgents(owner, seen));
}

async function contactLoanAgents(owner: string, seen: Set<string>) {
  const out: { agent: LoanAgent; closing: Closing }[] = [];
  const { contacts } = await listAll({ ownerUserId: owner, kind: "contact" });
  for (const c of contacts) {
    const agents = c.loan?.agents ?? [];
    const closedOn = c.loan?.closedOn;
    if (!closedOn || !agents.length) continue;
    for (const a of agents) {
      const k = `${c.id}|${a.side}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ agent: a, closing: { contactId: c.id, loanId: null, closedOn, side: a.side, firm: a.firm, source: "own_loans" } });
    }
  }
  return out;
}

/** D101/D10: a client linked to an agent contact (`partnerUpdates.agentContactId`) is a closing together when the loan closed. */
function linkedClosings(clients: Contact[]) {
  const by = new Map<string, Closing[]>();
  for (const c of clients) {
    const agentId = c.partnerUpdates?.agentContactId;
    if (!agentId || !c.loan?.closedOn) continue;
    const list = by.get(agentId) ?? [];
    list.push({ contactId: c.id, loanId: null, closedOn: c.loan.closedOn, side: "buyer", firm: null, source: "own_loans" });
    by.set(agentId, list);
  }
  return by;
}

/**
 * Works the book out again: the agents on your own closed loans and in your Contacts, merged with
 * your vendor feed's, and their events. Closings are rebuilt from your files each time, so a loan
 * that's gone leaves no closing behind. Suppressed agents are dropped.
 */
export async function syncBook(owner: string, now = new Date()): Promise<{ agents: number; events: number }> {
  const at = now.toISOString();
  const store = finderStore();
  const sup = await suppressed();
  const existing = await store.agents(owner);
  // Own files and public state files are rebuilt every time; vendor deliveries stay as delivered.
  const rebuilt = (s: SourceId) => s === "own_loans" || s === "own_contacts" || isStateFile(s);
  const agents = existing.map((a) => ({ ...a, closings: [] as Closing[], publicKeys: [] as string[], nameKeys: [] as string[], sources: a.sources.filter((s) => !rebuilt(s)), details: a.details.filter((d) => !rebuilt(d.source)) }));
  const fresh: FinderAgent[] = [];
  const upsert = (p: Incoming) => {
    let a = findAgent([...agents, ...fresh], p);
    if (!a) {
      a = blankAgent(owner, p);
      fresh.push(a);
    }
    return mergeInto(a, p);
  };
  for (const { agent: la, closing } of await ownLoanAgents(owner)) {
    const [first, last] = la.name ? splitName(la.name) : ["", la.firm ?? ""];
    if (!first && !last) continue;
    const a = upsert({ first, last, firm: la.firm, license: la.license, licenseState: la.licenseState, email: la.email, phone: la.phone, source: "own_loans", at: closing.closedOn });
    a.closings.push(closing);
  }
  const { contacts: agentContacts } = await listAll({ ownerUserId: owner, kind: "agent" });
  const { contacts: clients } = await listAll({ ownerUserId: owner, kind: "contact" });
  const linked = linkedClosings(clients);
  for (const c of agentContacts) {
    if (!c.firstName && !c.lastName) continue;
    const a = upsert({ first: c.firstName, last: c.lastName, firm: c.agent?.brokerage ?? null, license: null, licenseState: null, email: c.email, phone: c.phone, city: c.city, state: c.state, source: "own_contacts", at: c.updatedAt.slice(0, 10), contactId: c.id });
    a.contactId = c.id;
    for (const cl of linked.get(c.id) ?? []) if (!a.closings.some((x) => x.contactId === cl.contactId)) a.closings.push(cl);
  }
  // D106.1: agents in your licensed states whom a public state file shows moving, new to the state or newly licensed.
  const licensed = await licensedStates(owner);
  const bookStates = new Set<string>(licensed);
  for (const a of [...agents, ...fresh]) for (const st of [a.licenseState, a.state]) if (st) bookStates.add(st);
  const recentSince = new Date(now.getTime() - FIND.recentDays * DAY).toISOString().slice(0, 10);
  const recent = bookStates.size ? await store.platformEventsFor({ since: recentSince, states: [...bookStates] }) : [];
  for (const l of publicLeads(recent, licensed, now)) {
    if (isSuppressed({ licenseKey: l.license ? licenseKeyOf(l.state, l.license) : null, emailHashes: [], publicKeys: [l.key] }, sup)) continue;
    const pool = [...agents, ...fresh];
    const inc: Incoming = { first: l.first, last: l.last, firm: l.firm, license: l.license, licenseState: l.state, email: null, phone: null, city: l.city, state: l.state, source: l.source, at: l.at };
    const found = findPublic(pool, l);
    let a: FinderAgent;
    if (!found) {
      a = blankAgent(owner, inc);
      a.createdAt = at;
      fresh.push(a);
    } else {
      a = found.a;
      // Their license elsewhere stays the one on the card (this one is in publicKeys); a name match never adds a license number.
      if (a.licenseKey || found.by === "name") inc.license = null;
    }
    mergeInto(a, inc);
    a.state ??= l.state;
    if (found?.by === "name") a.nameKeys = [...new Set([...(a.nameKeys ?? []), l.key])];
    else a.publicKeys = [...new Set([...(a.publicKeys ?? []), l.key])];
  }
  // An agent who no longer comes from anywhere (no own data, no vendor record, no recent public fact) is dropped.
  const all = [...agents, ...fresh].filter((a) => a.sources.length > 0 && !isSuppressed(a, sup));
  for (const a of all) {
    a.updatedAt = at;
    // The firm shown is the newest one seen; on the same date, the one seen last.
    a.firm = detailsOf(a, "firm")[0]?.value ?? a.firm;
  }
  const keep = new Set(all.map((a) => a.id));
  for (const a of existing) if (!keep.has(a.id)) await store.deleteAgent(owner, a.id);
  await store.putAgents(all);
  // Public-file events about these agents' licenses (and moves from them) and their partner loan officers, plus the recent ones in your states.
  const since = new Date(now.getTime() - FIND.lookbackDays * DAY).toISOString().slice(0, 10);
  const keys = new Set<string>();
  let namedLos = false;
  for (const a of all) {
    for (const k of [...publicKeysOf(a), ...(a.nameKeys ?? [])]) keys.add(k);
    for (const lo of a.vendor?.partnerLos ?? []) {
      if (lo.nmls) keys.add(lo.nmls);
      else if (lo.company) namedLos = true;
    }
  }
  const byKey = keys.size ? await store.platformEventsFor({ since, keys: [...keys] }) : [];
  // Partner loan officers your feed names without an NMLS ID are matched by name and company, so the states' loan officer changes are read too.
  const loFiles = namedLos ? await store.platformEventsFor({ since, loStates: LO_STATES }) : [];
  const seen = new Set<string>();
  const platform = [...byKey, ...loFiles, ...recent].filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
  const events = all.flatMap((a) => deriveEvents(a, platform, now));
  await store.replaceDerived(owner, events);
  await store.setMeta(`sync:${owner}`, at);
  return { agents: all.length, events: events.length };
}

/** Synced within the last 10 minutes? Pages sync on view when it's older. */
export async function syncIfStale(owner: string, now = new Date()) {
  const last = await finderStore().meta(`sync:${owner}`);
  if (last && now.getTime() - Date.parse(last) < 10 * 60000) return false;
  await syncBook(owner, now);
  return true;
}

export type IngestResult = { received: number; saved: number; skipped: number };

/** One delivery from the loan officer's own vendor account, into their book only. */
export async function ingestVendor(owner: string, vendor: VendorId, body: unknown, now = new Date()): Promise<IngestResult> {
  const at = now.toISOString();
  const store = finderStore();
  const recs = vendorRecords(body);
  const sup = await suppressed();
  const agents = await store.agents(owner);
  const touched = new Map<string, FinderAgent>();
  const events: FinderEvent[] = [];
  let skipped = 0;
  const source = `vendor_${vendor}` as SourceId;
  for (const raw of recs) {
    const v = readVendorAgent(raw, vendor, at);
    if (!v) {
      skipped++;
      continue;
    }
    const p: Incoming = { first: v.firstName, last: v.lastName, firm: v.firm, license: v.licenseNumber, licenseState: v.licenseState ?? v.state, email: v.email, phone: v.phone, city: v.city, state: v.state, source, at: at.slice(0, 10) };
    const probe = { licenseKey: licenseKeyOf(p.licenseState, p.license), emailHashes: p.email ? [emailHashOf(p.email)] : [] };
    if (isSuppressed(probe, sup)) {
      skipped++;
      continue;
    }
    let a = findAgent([...agents, ...touched.values()], p);
    if (!a) {
      a = blankAgent(owner, p);
      agents.push(a);
    }
    mergeInto(a, p);
    if (isSuppressed(a, sup)) {
      skipped++;
      continue;
    }
    a.vendorPrev = a.vendor ?? a.vendorPrev;
    a.vendor = v.stats;
    a.vendorRaw = Object.keys(v.raw).length ? v.raw : null;
    a.updatedAt = at;
    events.push(...vendorEvents(a));
    touched.set(a.id, a);
  }
  await store.putAgents([...touched.values()]);
  if (events.length) await store.addEvents(events);
  return { received: recs.length, saved: touched.size, skipped };
}

// ---- Reading for the pages ----

export type BookView = { agents: FinderAgent[]; events: Map<string, FinderEvent[]>; vendorConnected: boolean; lastSync: string | null };

export async function readBook(owner: string): Promise<BookView> {
  const store = finderStore();
  const [agents, events, keys, lastSync, sup] = await Promise.all([store.agents(owner), store.events(owner), store.keys(owner), store.meta(`sync:${owner}`), suppressed()]);
  const by = new Map<string, FinderEvent[]>();
  for (const e of events) if (e.agentId) by.set(e.agentId, [...(by.get(e.agentId) ?? []), e]);
  return { agents: agents.filter((a) => !isSuppressed(a, sup)), events: by, vendorConnected: keys.length > 0, lastSync };
}

/** One agent in this book (never another book's), or null. */
export async function readAgent(owner: string, id: string): Promise<{ agent: FinderAgent; events: FinderEvent[] } | null> {
  const store = finderStore();
  const a = await store.agent(owner, id);
  if (!a || isSuppressed(a, await suppressed())) return null;
  const events = (await store.events(owner)).filter((e) => e.agentId === id).sort((x, y) => y.at.localeCompare(x.at));
  return { agent: a, events };
}

// ---- Changes the loan officer makes ----

async function audit(actor: User, action: string, detail: Record<string, string | number | boolean | null>, now: Date) {
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action, detail });
}

export async function setHidden(actor: User, id: string, hidden: boolean, now = new Date()) {
  const owner = finderBook(actor);
  if (!owner) return false;
  const a = await finderStore().agent(owner, id);
  if (!a) return false;
  a.hidden = hidden;
  await finderStore().putAgents([a]);
  await audit(actor, hidden ? "finder.hide" : "finder.show", { agentId: id }, now);
  return true;
}

/** "Remove this agent" from this book (they come back only if your own files or feed name them again). */
export async function removeAgent(actor: User, id: string, now = new Date()) {
  const owner = finderBook(actor);
  if (!owner || !canManageFinder(actor)) return false;
  const a = await finderStore().agent(owner, id);
  if (!a) return false;
  // Kept hidden rather than forgotten, so a sync doesn't bring them straight back.
  a.hidden = true;
  a.details = [];
  a.vendorRaw = null;
  await finderStore().putAgents([a]);
  await audit(actor, "finder.remove", { agentId: id }, now);
  return true;
}

/** "Wrong? Remove": drops one detail and keeps it out. */
export async function removeDetail(actor: User, id: string, field: DetailField, value: string, now = new Date()) {
  const owner = finderBook(actor);
  if (!owner) return false;
  const a = await finderStore().agent(owner, id);
  if (!a) return false;
  const v = value.trim().toLowerCase();
  if (!a.details.some((d) => d.field === field && d.value.toLowerCase() === v)) return false;
  a.details = a.details.filter((d) => !(d.field === field && d.value.toLowerCase() === v));
  a.removed.push({ field, value: value.trim().slice(0, 200) });
  if (field === "firm" && firmKey(a.firm) === firmKey(value)) a.firm = detailsOf(a, "firm")[0]?.value ?? null;
  if (field === "license") [a.licenseKey, a.licenseNumber, a.licenseState] = [null, null, null];
  if (field === "email") a.emailHashes = a.details.filter((d) => d.field === "email").map((d) => emailHashOf(d.value));
  await finderStore().putAgents([a]);
  await audit(actor, "finder.detail_removed", { agentId: id, field }, now);
  return true;
}

/** The details to show: newest of each value first (on the same date, the one seen last; `details` is kept in that order). */
export const detailsOf = (a: FinderAgent, field: DetailField): Detail[] =>
  a.details
    .map((d, i) => [d, i] as const)
    .filter(([d]) => d.field === field)
    .sort((x, y) => y[0].at.localeCompare(x[0].at) || y[1] - x[1])
    .map(([d]) => d);

/** Whether any of this agent's facts came from a vendor feed (then nothing about them goes to AI). */
export const fromVendor = (a: Pick<FinderAgent, "sources">) => a.sources.some((s) => s.startsWith("vendor_"));
/** D106.1: whether any of this agent's facts came from a public state file (then nothing about them goes to AI either). */
export const fromStateFile = (a: Pick<FinderAgent, "sources">) => a.sources.some((s) => isStateFile(s));

/**
 * "Add to my contacts": an agent contact in this book (or the one already there with the same phone
 * or email), tagged "Agent Finder". No permission is recorded: texts and calls still go through the
 * contact rules. Production numbers are never copied into Contacts.
 */
export async function addToContacts(actor: User, id: string, now = new Date()): Promise<{ ok: true; contactId: string; existed: boolean } | { ok: false }> {
  const owner = finderBook(actor);
  if (!owner) return { ok: false };
  const store = finderStore();
  const a = await store.agent(owner, id);
  if (!a) return { ok: false };
  const cs = contactStore();
  if (a.contactId) {
    const c = await cs.get(a.contactId);
    if (c && c.ownerUserId === owner) return { ok: true, contactId: c.id, existed: true };
  }
  const email = detailsOf(a, "email")[0]?.value ?? null;
  const phone = detailsOf(a, "phone")[0]?.value ?? null;
  const dup = (await cs.findMatches(owner, phone ? [phone] : [], email ? [email] : [])).find((x) => x.kind === "agent");
  const at = now.toISOString();
  let contactId: string;
  if (dup) contactId = dup.id;
  else {
    const vendor = a.sources.find((s) => s.startsWith("vendor_"));
    const stateFile = a.sources.find((s) => isStateFile(s));
    const c: Contact = {
      id: `c_${createHash("sha256").update(`${owner}|${a.id}|${at}`).digest("base64url").slice(0, 12)}`,
      ownerUserId: owner,
      kind: "agent",
      provenance: a.closings.length ? "own_closings" : "unknown",
      locked: false,
      // D106: where this agent came from; a vendor or (D106.1) state-file source keeps every AI path away from them (lib/finder/vendor-guard.ts).
      source: vendor ? `finder:${vendor.replace("_", ":")}` : stateFile ? `finder:state:${stateFile}` : "finder:own",
      createdAt: at,
      updatedAt: at,
      firstName: a.firstName.slice(0, 60),
      lastName: a.lastName.slice(0, 80),
      email,
      phone,
      phone2: null,
      street: null,
      city: a.city,
      state: a.state,
      zip: null,
      relationship: "agent",
      tags: ["Agent Finder"],
      notes: null,
      loan: null,
      agent: { brokerage: a.firm, units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null },
    };
    await cs.put(c);
    contactId = c.id;
  }
  a.contactId = contactId;
  await store.putAgents([a]);
  await audit(actor, "finder.add_contact", { agentId: id, contactId, existed: !!dup }, now);
  return { ok: true, contactId, existed: !!dup };
}

/** Kept for the agent cards' "a client of yours": how many of your closed loans they were on. */
export const closingCount = (a: FinderAgent) => new Set(a.closings.map((c) => c.loanId ?? c.contactId ?? c.closedOn)).size;

/**
 * D107 hook (the Agent M8 partner portal, built in parallel): an agent who signs up on the portal
 * through this loan officer becomes an Agent Finder agent in this book, source "agent_m8", with only
 * what they chose to share. Returns the agent's id, or null when they asked to be left out.
 * D113: called by the portal's join (lib/partners/join.ts) with the agent's contact in this book, so
 * the Finder agent links to it (an agent already linked to that contact takes the facts).
 */
export async function finderAgentFromPartner(
  owner: string,
  p: { firstName: string; lastName: string; brokerage?: string | null; licenseState?: string | null; licenseNumber?: string | null; email?: string | null; phone?: string | null; city?: string | null; state?: string | null; contactId?: string | null },
  now = new Date(),
): Promise<string | null> {
  if (!finderOn()) return null;
  const at = now.toISOString();
  const inc: Incoming = { first: p.firstName.trim().slice(0, 60), last: p.lastName.trim().slice(0, 80), firm: p.brokerage ?? null, license: p.licenseNumber ?? null, licenseState: p.licenseState ?? null, email: p.email ?? null, phone: p.phone ?? null, city: p.city ?? null, state: p.state ?? null, source: "agent_m8", at: at.slice(0, 10) };
  if (!inc.first && !inc.last) return null;
  const sup = await suppressed();
  if (isSuppressed({ licenseKey: licenseKeyOf(inc.licenseState, inc.license), emailHashes: inc.email ? [emailHashOf(inc.email)] : [] }, sup)) return null;
  const store = finderStore();
  const agents = await store.agents(owner);
  const linked = p.contactId ? agents.find((x) => x.contactId === p.contactId) : undefined;
  const a = mergeInto(linked ?? findAgent(agents, inc) ?? blankAgent(owner, inc), inc);
  if (p.contactId && !a.contactId && !agents.some((x) => x.id !== a.id && x.contactId === p.contactId)) a.contactId = p.contactId;
  a.updatedAt = at;
  await store.putAgents([a]);
  return a.id;
}
