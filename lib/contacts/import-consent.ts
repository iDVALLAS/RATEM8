/**
 * lib/contacts/import-consent.ts — the rules behind the permission pop-up
 * after an import (D96). Pure: no store, no network, safe in the browser.
 *
 * Owner, 2026-11-30 ("A with C"): permission is recorded right in the pop-up.
 *  - Two groups from the import: its past clients (ticked, with the proof
 *    line "Consent in our loan application") and everyone else (unticked).
 *  - "Consent for all" ticks the four kinds of messages: texts and calls
 *    from me, about their loan or account (service) and offers and
 *    check-ins (marketing). These are the same channel and purpose pairs the
 *    Record permission page writes, so the send gate reads them the same.
 *  - Recorded or AI-voice calls (`ai_call`) are never part of "all": their
 *    own box, unticked, and only for past clients (they need written
 *    permission that covers the voice; the gate refuses "your word").
 *  - Left out and never changed: agents, anyone who asked to stop texts or
 *    calls, anyone on hold or from a previous employer's list, and anyone
 *    on a do-not-call list.
 *  - Everyone who could have been allowed but wasn't gets the removable tag
 *    "Check permission".
 */

export type Kinds = { text: boolean; call: boolean; service: boolean; marketing: boolean; aiCall: boolean };
/** The four boxes "Consent for all" ticks. `aiCall` is never one of them. */
export const ALL_KINDS = ["text", "call", "service", "marketing"] as const;
export const DEFAULT_KINDS: Kinds = { text: true, call: true, service: true, marketing: true, aiCall: false };

export type AllState = "all" | "none" | "mixed";

/** The "Consent for all" box: ticked, unticked, or mixed when only some of the four are. */
export function allState(k: Kinds): AllState {
  const on = ALL_KINDS.filter((x) => k[x]).length;
  return on === ALL_KINDS.length ? "all" : on === 0 ? "none" : "mixed";
}

/** Ticking or unticking "Consent for all": the four kinds follow; recorded or AI-voice calls stay as they were. */
export function setAll(k: Kinds, on: boolean): Kinds {
  return { text: on, call: on, service: on, marketing: on, aiCall: k.aiCall };
}

/** A click on a mixed or unticked master box ticks all; on a ticked one, unticks all. */
export const toggleAll = (k: Kinds): Kinds => setAll(k, allState(k) !== "all");

export type Group = "past" | "others";
export type Pair = { channel: "text" | "call" | "ai_call"; purpose: "service" | "marketing" };

/** The consent entries one person in a group gets. Recorded or AI-voice calls: past clients only. */
export function pairsFor(k: Kinds, group: Group): Pair[] {
  const channels = [...(k.text ? (["text"] as const) : []), ...(k.call ? (["call"] as const) : []), ...(k.aiCall && group === "past" ? (["ai_call"] as const) : [])];
  const purposes = [...(k.service ? (["service"] as const) : []), ...(k.marketing ? (["marketing"] as const) : [])];
  return channels.flatMap((channel) => purposes.map((purpose) => ({ channel, purpose })));
}

/** How a group's yes is recorded: past clients' signed consent (the page's "Signed" option), the others on the loan officer's word. */
export const evidenceFor = (group: Group): "written" | "attested" => (group === "past" ? "written" : "attested");

export type ConsentFact = { contactId: string; channel: string; purpose: string; granted: boolean; evidence: string; at: string; mergedFrom?: string | null };
export type PersonFact = { id: string; kind: "contact" | "agent"; relationship: string; locked: boolean; provenance: string; dnc?: { onList: boolean } | null };
export type LeftOut = { stopped: number; held: number; dnc: number; agents: number };
export type Sorted<P> = { past: P[]; others: P[]; left: LeftOut };

const PHONE = ["call", "ai_call", "text"];

/** The latest live answer for each channel and purpose (merged copies are history only). */
export function latestOf(entries: readonly ConsentFact[]): Map<string, ConsentFact> {
  const out = new Map<string, ConsentFact>();
  for (const e of [...entries].filter((x) => !x.mergedFrom).sort((a, b) => a.at.localeCompare(b.at))) out.set(`${e.channel}:${e.purpose}`, e);
  return out;
}

/** A stop to texts or calls (any of them, either purpose) is still the latest answer. A stop to one is a stop to all three. */
export function saidStop(entries: readonly ConsentFact[]): boolean {
  for (const [k, e] of latestOf(entries)) if (PHONE.includes(k.split(":")[0]) && e.evidence === "revoked") return true;
  return false;
}

/** Splits an import's people into the two groups and the ones left out (each counted once, first reason wins). */
export function sortPeople<P extends PersonFact>(people: readonly P[], entries: readonly ConsentFact[]): Sorted<P> {
  const byId = new Map<string, ConsentFact[]>();
  for (const e of entries) byId.set(e.contactId, [...(byId.get(e.contactId) ?? []), e]);
  const out: Sorted<P> = { past: [], others: [], left: { stopped: 0, held: 0, dnc: 0, agents: 0 } };
  for (const p of people) {
    if (p.kind === "agent" || p.relationship === "agent") out.left.agents++;
    else if (p.locked || p.provenance === "prior_employer") out.left.held++;
    else if (saidStop(byId.get(p.id) ?? [])) out.left.stopped++;
    else if (p.dnc?.onList) out.left.dnc++;
    else if (p.relationship === "past_client") out.past.push(p);
    else out.others.push(p);
  }
  return out;
}

export type Choice = { past: boolean; others: boolean; unticked: readonly string[] };

/** Who is allowed in each group, and everyone who could have been but wasn't (they get the tag). */
export function selection<P extends { id: string }>(g: Pick<Sorted<P>, "past" | "others">, c: Choice): { past: P[]; others: P[]; notAllowed: P[] } {
  const off = new Set(c.unticked);
  const take = (list: P[], on: boolean) => (on ? list.filter((p) => !off.has(p.id)) : []);
  const past = take(g.past, c.past);
  const others = take(g.others, c.others);
  const yes = new Set([...past, ...others].map((p) => p.id));
  return { past, others, notAllowed: [...g.past, ...g.others].filter((p) => !yes.has(p.id)) };
}

/** A group's box: ticked when everyone in it is, mixed when some are, unticked when none are. */
export function groupState(ids: readonly string[], on: boolean, unticked: ReadonlySet<string>): AllState {
  if (!on || !ids.length) return "none";
  const off = ids.filter((id) => unticked.has(id)).length;
  return off === 0 ? "all" : off === ids.length ? "none" : "mixed";
}

export type Entry = { contactId: string; channel: Pair["channel"]; purpose: Pair["purpose"]; granted: true; evidence: "written" | "attested"; proof: string; at: string; actor: string; importId: string };

/**
 * The entries to write for one allowed person. A pair already granted is
 * left as it is (nothing to add), except a yes on the loan officer's word,
 * which signed consent replaces.
 */
export function entriesFor(contactId: string, group: Group, k: Kinds, existing: readonly ConsentFact[], base: { proof: string; at: string; actor: string; importId: string }): Entry[] {
  const latest = latestOf(existing);
  const ev = evidenceFor(group);
  return pairsFor(k, group).flatMap(({ channel, purpose }) => {
    const was = latest.get(`${channel}:${purpose}`);
    if (was?.granted && !(was.evidence === "attested" && ev === "written")) return [];
    return [{ contactId, channel, purpose, granted: true as const, evidence: ev, proof: base.proof, at: base.at, actor: base.actor, importId: base.importId }];
  });
}

/** Splits a list into batches (consent rows and tag changes are written this many at a time). */
export function chunks<T>(list: readonly T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** Search in "Pick who": every word typed must be in the name (case and accents ignored). */
export function nameMatches(name: string, q: string): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const n = fold(name);
  return fold(q).split(/\s+/).filter(Boolean).every((w) => n.includes(w));
}
