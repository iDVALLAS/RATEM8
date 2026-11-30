/**
 * lib/concierge/float/switch.ts — the floating Concierge's kill switch (D98).
 * CC_CONCIERGE_FLOAT="false" hides the button on every page, puts the phones' center tab back to a plain link to the
 * Concierge desk, and makes every one of its server actions refuse.
 */
export const floatOn = (): boolean => process.env.CC_CONCIERGE_FLOAT?.trim() !== "false";
