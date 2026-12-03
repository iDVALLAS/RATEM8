/**
 * lib/finder/signals.ts — the changes worked out for one agent from the loan officer's own data,
 * their own vendor feed and public files (D106). Pure.
 *
 * From your own closed loans: a dormant partner (you closed 2 or more together, then nothing for
 * 180 days), a new partner (your first closing together in the last 120 days), and a firm change
 * (their brokerage on your files changed). From your own vendor feed: a loyalty shift (their main
 * loan officer changed, or the loans with their loan partner fell by 30% and at least 2) and a
 * firm change. From public files, joined by license or NMLS ID: their loan officer changed
 * companies or went inactive (the agent's usual loan officer comes from your own vendor feed),
 * and the agent's own license changes. Nothing here reads anything about who the agent is as a
 * person: no protected trait and no neighborhood demographics.
 */
import { createHash } from "node:crypto";
import { coreOfKey } from "./keys-pure";
import { nameMatch, nameParts, type NameParts } from "./table";
import type { FinderAgent, FinderEvent, FinderEventKind, PartnerLo, SourceId } from "./types";

export const SIGNALS = {
  dormantDays: 180,
  dormantMin: 2,
  newPartnerDays: 120,
  loyaltyDropShare: 0.3,
  loyaltyDropMin: 2,
  /** The partner loan officer counts as "their usual" one at this many loans with them (or as the top one). */
  usualLoMin: 2,
  /** Buyer-side deals in 12 months. */
  producer: { top: 20, strong: 10, rising: 5 },
  /** "Rising": at least the rising count and up by half since the last report. */
  risingGrowth: 1.5,
} as const;

const DAY = 86400000;
const days = (from: string, to: Date) => Math.floor((to.getTime() - Date.parse(`${from.slice(0, 10)}T12:00:00Z`)) / DAY);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** "Compass, Inc." and "COMPASS" are the same firm. */
export const firmKey = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(inc|llc|l l c|co|corp|corporation|company|the|ltd|pllc|pc)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const eventId = (owner: string, agentId: string, kind: FinderEventKind, at: string, source: SourceId) => `fe_${createHash("sha256").update(`${owner}|${agentId}|${kind}|${at}|${source}`).digest("base64url").slice(0, 22)}`;

const ev = (a: FinderAgent, kind: FinderEventKind, at: string, source: SourceId, detail: FinderEvent["detail"], origin: FinderEvent["origin"] = "derived"): FinderEvent => ({ id: eventId(a.ownerUserId, a.id, kind, at, source), ownerUserId: a.ownerUserId, agentId: a.id, subject: null, kind, at, source, origin, detail });

/** Your closings with them, one per loan, oldest first. */
export function closingsOf(a: FinderAgent) {
  const seen = new Set<string>();
  return a.closings
    .filter((c) => {
      const k = c.loanId ?? c.contactId ?? `${c.closedOn}|${c.side}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((x, y) => x.closedOn.localeCompare(y.closedOn));
}

export function ownEvents(a: FinderAgent, now: Date): FinderEvent[] {
  const out: FinderEvent[] = [];
  const cs = closingsOf(a).filter((c) => days(c.closedOn, now) >= 0);
  if (!cs.length) return out;
  const last = cs[cs.length - 1];
  const quiet = days(last.closedOn, now);
  if (cs.length >= SIGNALS.dormantMin && quiet >= SIGNALS.dormantDays) out.push(ev(a, "dormant_partner", addDays(last.closedOn, SIGNALS.dormantDays), "own_loans", { count: cs.length, days: quiet }));
  if (days(cs[0].closedOn, now) <= SIGNALS.newPartnerDays) out.push(ev(a, "new_partner", cs[0].closedOn, "own_loans", { count: cs.length }));
  // Their firm on your files: the newest firm differs from the one before it.
  const firms = cs.filter((c) => c.firm && firmKey(c.firm));
  for (let i = firms.length - 1; i > 0; i--) {
    if (firmKey(firms[i].firm) !== firmKey(firms[i - 1].firm)) {
      // The first closing at the new firm dates the change.
      out.push(ev(a, "firm_change", firms[i].closedOn, "own_loans", { from: firms[i - 1].firm, to: firms[i].firm }));
      break;
    }
  }
  return out;
}

export function vendorEvents(a: FinderAgent): FinderEvent[] {
  const v = a.vendor;
  const p = a.vendorPrev;
  if (!v || !p) return [];
  const out: FinderEvent[] = [];
  const at = v.at.slice(0, 10);
  const src = `vendor_${v.vendor}` as SourceId;
  const topNow = v.partnerLos[0];
  const topBefore = p.partnerLos[0];
  if (topBefore && topNow && topBefore.loans >= SIGNALS.usualLoMin && (topBefore.nmls && topNow.nmls ? topBefore.nmls !== topNow.nmls : topBefore.name.toLowerCase() !== topNow.name.toLowerCase())) {
    out.push(ev(a, "loyalty_shift", at, src, { from: topBefore.name, to: topNow.name, loName: topBefore.name }, "delivery"));
  } else if (p.partnerLoanCount !== null && v.partnerLoanCount !== null && p.partnerLoanCount - v.partnerLoanCount >= SIGNALS.loyaltyDropMin && v.partnerLoanCount <= p.partnerLoanCount * (1 - SIGNALS.loyaltyDropShare)) {
    out.push(ev(a, "loyalty_shift", at, src, { from: String(p.partnerLoanCount), to: String(v.partnerLoanCount), count: p.partnerLoanCount - v.partnerLoanCount, loName: topBefore?.name ?? null }, "delivery"));
  }
  if (p.firm && v.firm && firmKey(p.firm) !== firmKey(v.firm)) out.push(ev(a, "firm_change", at, src, { from: p.firm, to: v.firm }, "delivery"));
  return out;
}

/** The loan officers this agent closes with most, from your own vendor feed. */
export function usualLos(a: FinderAgent) {
  const los = a.vendor?.partnerLos ?? [];
  return los.filter((lo, i) => lo.nmls && (i === 0 || lo.loans >= SIGNALS.usualLoMin));
}

const AGENT_KINDS: ReadonlySet<FinderEventKind> = new Set(["new_licensee", "firm_change", "status_change", "disappeared", "new_in_state"]);

/** Every key this agent is known by on public files: their license (as its core, D106.1) and the records they were found through. */
export function publicKeysOf(a: Pick<FinderAgent, "licenseKey" | "publicKeys">): Set<string> {
  const keys = new Set(a.publicKeys ?? []);
  if (a.licenseKey) keys.add(coreOfKey(a.licenseKey));
  return keys;
}

/**
 * Public-file events that reach this agent (D106, D106.1):
 * - their usual loan officer's (from your own vendor feed): by NMLS ID, else by the same name at the same company;
 * - their own license's: by license number (any way it's written), a move from a license they hold
 *   elsewhere (`new_in_state`'s other license), or, when the file and your records have no license in
 *   common, by the same name, the same state and a brokerage in common. A name match is marked so.
 */
export function joinedEvents(a: FinderAgent, platform: FinderEvent[]): FinderEvent[] {
  const los = new Map(usualLos(a).map((lo) => [lo.nmls!, lo]));
  const named = (a.vendor?.partnerLos ?? [])
    .filter((lo, i) => !lo.nmls && lo.company && (i === 0 || lo.loans >= SIGNALS.usualLoMin))
    .map((lo) => ({ lo, parts: nameParts(lo.name) }))
    .filter((x): x is { lo: PartnerLo; parts: NameParts } => !!x.parts);
  const keys = publicKeysOf(a);
  const byName = new Set(a.nameKeys ?? []);
  const me =nameParts(`${a.firstName} ${a.lastName}`);
  const myStates = new Set([a.licenseState, a.state].filter((s): s is string => !!s));
  const myFirms = new Set([a.firm, ...a.details.filter((d) => d.field === "firm").map((d) => d.value), ...a.closings.map((c) => c.firm)].map(firmKey).filter(Boolean));
  const out: FinderEvent[] = [];
  const push = (p: FinderEvent, detail: FinderEvent["detail"]) => out.push({ ...ev(a, p.kind, p.at, p.source, detail), origin: "platform" });
  for (const p of platform) {
    if (!p.subject) continue;
    if (p.subject.kind === "lo") {
      if (p.kind !== "lo_company_change" && p.kind !== "lo_inactive") continue;
      const byId = los.get(p.subject.key);
      if (byId) {
        push(p, { ...p.detail, loName: byId.name, count: byId.loans });
        continue;
      }
      // Your feed may name the company they left or the one they're at now.
      const pp = nameParts(p.detail.loName);
      const firms = new Set([p.detail.firm, p.detail.from, p.detail.to].map(firmKey).filter(Boolean));
      const hit = pp && firms.size ? named.find((x) => nameMatch(x.parts, pp) && firms.has(firmKey(x.lo.company))) : undefined;
      if (hit) push(p, { ...p.detail, loName: hit.lo.name, count: hit.lo.loans, matched: "name" });
      continue;
    }
    if (!AGENT_KINDS.has(p.kind)) continue;
    if (keys.has(p.subject.key) || (p.kind === "new_in_state" && p.detail.fromKey && keys.has(p.detail.fromKey))) {
      push(p, p.detail);
      continue;
    }
    // A record this agent was joined to by name (syncBook's public leads) says so.
    if (byName.has(p.subject.key)) {
      push(p, { ...p.detail, matched: "name" });
      continue;
    }
    // By name: only in a state where we hold no license number for them, and only with a brokerage in common.
    const st = p.detail.state ?? "";
    if (!me || !p.detail.name || !myStates.has(st) || (a.licenseKey && a.licenseState === st)) continue;
    const pp = nameParts(p.detail.name);
    const firms = [p.detail.firm, p.detail.from, p.detail.to].map(firmKey).filter(Boolean);
    if (pp && nameMatch(me, pp) && firms.some((f) => myFirms.has(f))) push(p, { ...p.detail, matched: "name" });
  }
  return out;
}

export type Tier = "top" | "strong" | "rising";
/** From your own vendor feed's buyer-side deals (12 months), else your own closings never make a tier. */
export function producerTier(a: FinderAgent): Tier | null {
  const n = a.vendor?.buyerUnits;
  if (n === null || n === undefined) return null;
  if (n >= SIGNALS.producer.top) return "top";
  const before = a.vendorPrev?.buyerUnits;
  if (n >= SIGNALS.producer.rising && before !== null && before !== undefined && before > 0 && n >= before * SIGNALS.risingGrowth) return "rising";
  if (n >= SIGNALS.producer.strong) return "strong";
  return null;
}

/**
 * What a sync works out again each time (your own files and public files), newest first. Vendor
 * changes are worked out once, when the delivery arrives (`vendorEvents`), and kept as they are.
 */
export function deriveEvents(a: FinderAgent, platform: FinderEvent[], now: Date): FinderEvent[] {
  const all = [...ownEvents(a, now), ...joinedEvents(a, platform)];
  const byId = new Map(all.map((e) => [e.id, e]));
  return [...byId.values()].sort((x, y) => y.at.localeCompare(x.at) || x.kind.localeCompare(y.kind));
}
