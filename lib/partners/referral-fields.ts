/**
 * lib/partners/referral-fields.ts — the choices on Send a buyer (D109). PURE: the agent's form (a client component)
 * and the server read the same lists.
 */

/** How soon the buyer expects to buy, as the agent picked it (for the loan officer's notes only). */
export const TIMELINES = ["three_months", "six_months", "later", "looking"] as const;
export type Timeline = (typeof TIMELINES)[number];
/** A price range the agent may pick (optional; for the loan officer's notes only, never used for anything else). */
export const PRICE_RANGES = ["under_300", "300_500", "500_750", "750_1m", "over_1m"] as const;
export type PriceRange = (typeof PRICE_RANGES)[number];
/** The ways a buyer may say a loan officer can reach them. */
export const BUYER_CHANNELS = ["email", "text", "call"] as const;
export type BuyerChannel = (typeof BUYER_CHANNELS)[number];
