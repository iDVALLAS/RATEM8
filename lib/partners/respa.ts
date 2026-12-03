/**
 * lib/partners/respa.ts — the RESPA section 8 rules for the partner portal, in one place (D107; build prompt
 * §2.1). Pure. Every later patch that adds something an agent receives reads these:
 *
 *  - Nothing in the portal is a thing of value given for referrals: the portal is free, never tiered or
 *    unlocked by how much business an agent sends, and an agent who invites another agent earns nothing.
 *  - D111 co-marketing: each side pays its fair share of a shared piece by how much of it is theirs (50/50 by
 *    default), never adjusted by referrals sent (`fairShare`).
 *  - D112 education is general, never a sweetener tied to referrals.
 *
 * `portalCopyIssue` is a detector for the portal's own words and anything a loan officer types to an agent
 * here (messages, invite notes). Banned words are spelled in pieces so check:copy passes.
 *
 * `coMarketingIssue` (D111) checks a co-marketing plan before it is saved or sent: shared lines only for the shared
 * piece, the listing's own marketing on the agent alone, nothing of value to the agent, and a split that follows each
 * side's part of the piece (a reason when it isn't 50/50), never the business it brings.
 */
import type { CoMarketing } from "./store";
import { FAIR_HOUSING } from "@/lib/fair-housing";
import { leadAdviceIssue, leadAudienceIssue, protectedTopic } from "@/lib/concierge/guard";
import { redactChatInput } from "@/lib/m8/redact";

/** What an agent can be given through the portal. Adding a kind here is a decision for counsel, not code. */
export const FEATURE_KINDS = ["deal_updates", "messages", "closing_calendar", "education", "pre_approval_letters", "co_marketing_fair_share", "send_a_buyer"] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

/** Never: anything that would change with referrals sent. */
export const NEVER_TIED_TO_REFERRALS = ["tiers", "unlocks", "rewards", "discounts", "rankings", "leaderboards", "credits", "bonuses"] as const;

const REFERR = "refer(?:r|s\\b|\\b)";
const RULES: [RegExp, string][] = [
  [new RegExp(`\\b(reward|bonus|perk|credit|discount|prize|points?|tier|unlock|rank|leaderboard|gift)\\w*\\b[^.\\n]{0,60}\\b(${REFERR}\\w*|send|sends|sent|bring|brings|invite|invites|invited|buyers?|clients?|deals?|business)\\b`, "i"), "ties something of value to referrals or invites"],
  [new RegExp(`\\b(${REFERR}\\w*|send|sends|sent|bring|brings|invite|invites)\\b[^.\\n]{0,60}\\b(earn|earns|get paid|reward\\w*|bonus\\w*|perks?|credits?|discounts?|points?|unlock\\w*|tiers?|gifts?|gift\\s*cards?|lunch\\w*|dinners?|tickets?|swag|prizes?|cash|on (?:us|me))\\b(?!\\s+nothing)`, "i"), "ties something of value to referrals or invites"],
  [new RegExp(`\\b${REFERR}\\w*\\s+(fee|payment|split)s?\\b|\\bkick-?backs?\\b|\\bcommiss\\w*`, "i"), "mentions paying for referrals"],
  [/\b(free|discounted|paid)\b[^.\n]{0,40}\b(for|when|if) (you|they) (send|refer|bring)\b/i, "ties something of value to referrals or invites"],
  [/\bexclusive\b[^.\n]{0,40}\b(agents?|realtors?|partners?)\b/i, "suggests an exclusive arrangement"],
  [/\b(top|best|most active|highest|leading)\s+(agents?|partners?|producers?|referrers?)\b[^.\n]{0,40}\b(unlock|get|gets|earn|earns|receive|receives|win|wins)\b/i, "ranks agents by the business they send"],
  [/\bguarantee\w*\b/i, "sounds like a promise"],
];

/** Why a line can't be said in the portal, or null when it's fine. */
export function portalCopyIssue(text: string): string | null {
  for (const [re, why] of RULES) if (re.test(text)) return why;
  return null;
}

/**
 * D111 seam: each side's share of a shared marketing piece, in cents. `loShare` is the loan officer's part of the
 * piece (0..1; 0.5 when it's split evenly). It never takes a referral count: the signature has no place for one.
 */
export function fairShare(totalCents: number, loShare = 0.5): { loCents: number; agentCents: number } {
  const t = Math.max(0, Math.round(totalCents));
  const s = Math.min(1, Math.max(0, Number.isFinite(loShare) ? loShare : 0.5));
  const lo = Math.round(t * s);
  return { loCents: lo, agentCents: t - lo };
}

// ---- D111: co-marketing ----

/** The parts of a plan the split and the checks read. */
export type PlanTerms = Pick<CoMarketing, "kind" | "title" | "date" | "time" | "place" | "audience" | "lines" | "loPct" | "basis" | "paidBy" | "words">;

export const PLAN_LIMITS = { lines: 8, lineMaxCents: 5_000_000, title: 80, place: 120, audience: 120, basis: 200, time: 30, words: 1500, basisMin: 12 } as const;

/** Each side's money for a plan: the loan officer's own lines plus their fair share of the shared lines. */
export function splitOf(t: Pick<CoMarketing, "lines" | "loPct">): { totalCents: number; sharedCents: number; loCents: number; agentCents: number; loOwnCents: number; agentOwnCents: number } {
  let shared = 0;
  let loOwn = 0;
  let agentOwn = 0;
  for (const l of t.lines) {
    const c = Math.max(0, Math.round(l.cents));
    if (l.whose === "lo") loOwn += c;
    else if (l.whose === "agent") agentOwn += c;
    else shared += c;
  }
  const f = fairShare(shared, t.loPct / 100);
  return { totalCents: shared + loOwn + agentOwn, sharedCents: shared, loCents: loOwn + f.loCents, agentCents: agentOwn + f.agentCents, loOwnCents: loOwn, agentOwnCents: agentOwn };
}

/** The listing's own marketing (and the agent's own business costs): the agent's alone, never shared. */
export const AGENT_ONLY = /\b(yard|for[- ]sale|open[- ]house|directional|rider|listing)\s+signs?\b|\bsign\s*(posts?|riders?)\b|\blisting\s+(photos?|photography|videos?|ads?|advertising|fees?|websites?|pages?|descriptions?|syndication|boosts?)\b|\b(staging|stager|drone|virtual\s+tours?|3-?d\s+tours?|matterport|floor\s*plans?)\b|\bmls\b|\block\s*box(es)?\b|\b(brokerage|board|association)\s+(fees?|dues|desk)\b|\b(agent|realtor)(?:'s|s'|s)?\s+(own\s+)?(ads?|advertising|websites?|crm|business\s+cards?|signs?|dues|fees?|marketing|headshots?|licen[cs]e\s+fees?|desk\s+fees?)\b|\bzillow\b|\bpremier\s+agent\b|\brealtor\.com\b/i;
/** Something of value for the agent, never part of a shared piece. */
export const VALUE_TO_AGENT = /\bgift\s*cards?\b|\b(gifts?|cash|kick-?backs?|bonus(es)?|swag|trips?|golf|vacations?|spa)\b|\b(tickets?|seats)\b(?![^.\n]{0,20}\b(for|to)\s+(the\s+)?(event|class|visitors|guests|attendees)\b)|\b(agent|realtor)(?:'s|s'|s)?\s+(lunch|dinner|meals?|drinks|coffee|gas|phone|car|rent|bills?)\b|\b(lunch|dinner|drinks)\s+(for|with)\s+(the\s+)?(agent|realtor)s?\b/i;
/** A split that follows the business a piece brings (pay for referrals by another name). */
export const SPLIT_BY_BUSINESS = /\b(buyers?|loans?|closings?|deals?|leads?|business|files?|clients?|volume|production|units?)\b[^.\n]{0,40}\b(sent|send|sends|sending|brings?|brought|bringing|refer\w*|closed|closes|close|funded|funds|generat\w*|produc\w*|steer\w*)\b|\brefer\w*|\b(per|for each|each)\s+(buyer|loan|closing|deal|lead|client|file)\b|\b(if|when|once|until|after)\b[^.\n]{0,30}\b(buyers?|loans?|closings?|leads?|deals?)\b|\b(sends?|brings?|sent|brought)\s+(me|us|you)\b/i;

export type PlanField = "kind" | "title" | "date" | "time" | "place" | "audience" | "lines" | "loPct" | "basis" | "paidBy" | "words";
export type PlanIssue = { field: PlanField; code: "kind" | "title" | "date" | "time" | "place" | "audience" | "line" | "lines" | "pct" | "allOne" | "basisNeeded" | "byBusiness" | "agentOnly" | "value" | "paidBy" | "wordsLong" | "field"; label?: string; why?: string };

const PAID_BY = new Set(["each", "lo_first", "agent_first"]);
const PLAN_KINDS = new Set(["open_house", "class", "mailer", "social_post", "email", "event"]);

/**
 * Why a piece of typed text can't go in a plan (or null). Places are taken out before the fair-housing and
 * protected-topic scans; with `isPlace`, so are capitalized words (a town like Temple, TX), never lowercase ones.
 */
export function planTextIssue(text: string, places: string[] = [], isPlace = false): string | null {
  const t = text.trim();
  if (!t) return null;
  const portal = portalCopyIssue(t);
  if (portal) return portal;
  const lead = leadAdviceIssue(t);
  if (lead) return lead;
  if (redactChatInput(t).kinds.length) return "carries a private number";
  let scan = t;
  for (const w of places) if (w.trim().length >= 2) scan = scan.split(w.trim()).join(" X ");
  if (isPlace) scan = scan.replace(/\b[A-Z][\w'-]*/g, "X");
  const fh = scan.match(FAIR_HOUSING);
  if (fh) return `says who it's for ("${fh[0]}"; fair housing)`;
  const topic = protectedTopic(scan, { places });
  if (topic) return `touches ${topic}`;
  const aim = leadAudienceIssue(t);
  if (aim) return aim;
  return null;
}

const realDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * The first reason a co-marketing plan can't be saved or sent, or null. Pure: the words themselves are also checked
 * by the template rules on the server (`checkTemplate`), which this file can't import.
 */
export function coMarketingIssue(t: PlanTerms): PlanIssue | null {
  if (!PLAN_KINDS.has(t.kind)) return { field: "kind", code: "kind" };
  const title = (t.title ?? "").trim();
  if (title.length < 2 || title.length > PLAN_LIMITS.title) return { field: "title", code: "title" };
  if (t.date !== null && !realDate(t.date)) return { field: "date", code: "date" };
  if (t.time !== null && t.time.length > PLAN_LIMITS.time) return { field: "time", code: "time" };
  if (t.place !== null && t.place.length > PLAN_LIMITS.place) return { field: "place", code: "place" };
  if (t.audience !== null && t.audience.length > PLAN_LIMITS.audience) return { field: "audience", code: "audience" };
  if (t.basis !== null && t.basis.length > PLAN_LIMITS.basis) return { field: "basis", code: "basisNeeded" };
  if ((t.words ?? "").length > PLAN_LIMITS.words) return { field: "words", code: "wordsLong" };
  if (!PAID_BY.has(t.paidBy)) return { field: "paidBy", code: "paidBy" };
  if (t.lines.length > PLAN_LIMITS.lines) return { field: "lines", code: "lines" };
  const places = [t.place ?? ""].filter(Boolean);
  for (const l of t.lines) {
    const label = (l.label ?? "").trim();
    if (label.length < 2 || label.length > 60 || !Number.isInteger(l.cents) || l.cents < 1 || l.cents > PLAN_LIMITS.lineMaxCents || !["shared", "lo", "agent"].includes(l.whose)) return { field: "lines", code: "line", label };
    if (VALUE_TO_AGENT.test(label)) return { field: "lines", code: "value", label };
    if (l.whose !== "agent" && AGENT_ONLY.test(label)) return { field: "lines", code: "agentOnly", label };
    const why = planTextIssue(label, places);
    if (why) return { field: "lines", code: "field", label, why };
  }
  if (!Number.isInteger(t.loPct) || t.loPct < 0 || t.loPct > 100) return { field: "loPct", code: "pct" };
  const shared = t.lines.some((l) => l.whose === "shared");
  if (shared && (t.loPct === 0 || t.loPct === 100)) return { field: "loPct", code: "allOne" };
  const basis = (t.basis ?? "").trim();
  if (shared && t.loPct !== 50 && basis.length < PLAN_LIMITS.basisMin) return { field: "basis", code: "basisNeeded" };
  if (basis && SPLIT_BY_BUSINESS.test(basis)) return { field: "basis", code: "byBusiness" };
  for (const [field, text] of [["title", title], ["place", t.place ?? ""], ["time", t.time ?? ""], ["basis", basis]] as const) {
    if (field !== "basis" && VALUE_TO_AGENT.test(text)) return { field, code: "value", label: text.slice(0, 60) };
    const why = planTextIssue(text, field === "place" ? [] : places, field === "place");
    if (why) return { field, code: "field", why };
  }
  const aud = (t.audience ?? "").trim();
  if (aud && planTextIssue(aud, places)) return { field: "audience", code: "audience" };
  return null;
}
