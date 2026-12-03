/**
 * lib/partners/future.ts — the seams for the next partner-portal patches (D107). Types and switches only:
 * nothing here runs yet, and every page that mentions these says "coming soon" honestly.
 *
 *  D109 Send a buyer       (shipped: lib/partners/referrals.ts) an agent sends a buyer WITH that buyer's own say-so (their consent is recorded on the
 *                          loan officer's new contact, through the gate). Nothing is paid or owed for it.
 *  D110 Pre-approval letters  (shipped: lib/partners/letters.ts) letters the loan officer approves, shown to the agent only with the buyer's yes.
 *  D111 Co-marketing       (shipped: lib/partners/comarketing.ts) shared pieces, each side paying its fair share (respa.ts `fairShare`, `splitOf`).
 *  D112 Learn             (shipped: lib/partners/{notes,checkins,learn}.ts) lessons, the monthly market note, check-in reminders.
 *  D113 Partnership health (shipped: lib/partners/{health,health-service}.ts) the loan officer's own planning view, read from
 *                          lastSeenAt, messages, referrals, letters, co-marketing, the book and Agent Finder. `PortalEvent`
 *                          (pp_events) stays a seam for a later activity log; nothing writes it yet.
 *  Face ID for agents      a platform passkey like D94, on the agent's side only (own table, own challenge cookie).
 */

/** D109 shipped: `Referral` lives in lib/partners/store.ts (pp_referrals) and the flow in lib/partners/referrals.ts. */
export type { Referral } from "./store";

/** D111 shipped: `CoMarketing` lives in lib/partners/store.ts (pp_comarketing) and the flow in lib/partners/comarketing.ts. */
export type { CoMarketing } from "./store";

/** D113: one thing that happened in a workspace. Never a message body, never a buyer's details. */
export type PortalEvent = { id: string; partnerId: string; kind: "signin" | "deal_viewed" | "message" | "notice_sent" | "notice_held" | "invite_sent" | "paused" | "removed"; at: string };

/** Which later features are on. All off until their patch ships; a page shows "coming soon" for each. */
export const COMING = { sendBuyer: true, letters: true, coMarketing: true, education: true, health: true, faceId: false } as const;
