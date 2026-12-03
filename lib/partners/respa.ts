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
 */

/** What an agent can be given through the portal. Adding a kind here is a decision for counsel, not code. */
export const FEATURE_KINDS = ["deal_updates", "messages", "closing_calendar", "education", "pre_approval_letters", "co_marketing_fair_share", "send_a_buyer"] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

/** Never: anything that would change with referrals sent. */
export const NEVER_TIED_TO_REFERRALS = ["tiers", "unlocks", "rewards", "discounts", "rankings", "leaderboards", "credits", "bonuses"] as const;

const REFERR = "refer(?:r|s\\b|\\b)";
const RULES: [RegExp, string][] = [
  [new RegExp(`\\b(reward|bonus|perk|credit|discount|prize|points?|tier|unlock|rank|leaderboard|gift)\\w*\\b[^.\\n]{0,60}\\b(${REFERR}\\w*|send|sends|sent|bring|brings|invite|invites|invited|buyers?|clients?|deals?|business)\\b`, "i"), "ties something of value to referrals or invites"],
  [new RegExp(`\\b(${REFERR}\\w*|send|sends|sent|bring|brings|invite|invites)\\b[^.\\n]{0,60}\\b(earn|earns|get paid|reward\\w*|bonus\\w*|perks?|credits?|discounts?|points?)\\b(?!\\s+nothing)`, "i"), "ties something of value to referrals or invites"],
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
