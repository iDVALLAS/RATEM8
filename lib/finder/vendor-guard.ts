/**
 * lib/finder/vendor-guard.ts — D106: data from a loan officer's RETR, MMI or Modex account never goes to an
 * AI model (RETR's rule, applied to all three). An agent contact added from Agent Finder with any vendor
 * fact carries the source "finder:vendor:<vendor>"; every AI path that could read a contact checks this.
 * Pure, client-safe.
 */
export const isVendorSourced = (c: { source?: string | null }) => /^finder:vendor\b/i.test(String(c.source ?? ""));
