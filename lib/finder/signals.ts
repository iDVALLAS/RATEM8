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
import type { FinderAgent, FinderEvent, FinderEventKind, SourceId } from "./types";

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

/** Public-file events that reach this agent: their usual loan officer's, or their own license's. */
export function joinedEvents(a: FinderAgent, platform: FinderEvent[]): FinderEvent[] {
  const los = new Map(usualLos(a).map((lo) => [lo.nmls!, lo]));
  const lic = a.licenseKey;
  const out: FinderEvent[] = [];
  for (const p of platform) {
    if (!p.subject) continue;
    if (p.subject.kind === "lo" && los.has(p.subject.key) && (p.kind === "lo_company_change" || p.kind === "lo_inactive")) {
      const lo = los.get(p.subject.key)!;
      out.push({ ...ev(a, p.kind, p.at, p.source, { ...p.detail, loName: lo.name, count: lo.loans }), origin: "platform" });
    } else if (p.subject.kind === "agent" && lic && p.subject.key === lic && p.kind !== "lo_company_change" && p.kind !== "lo_inactive") {
      out.push({ ...ev(a, p.kind, p.at, p.source, p.detail), origin: "platform" });
    }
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
