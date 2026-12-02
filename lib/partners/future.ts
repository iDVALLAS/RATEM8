/**
 * lib/partners/future.ts — the seams for the next partner-portal patches (D107). Types and switches only:
 * nothing here runs yet, and every page that mentions these says "coming soon" honestly.
 *
 *  D109 Send a buyer       an agent sends a buyer WITH that buyer's own say-so (their consent is recorded on the
 *                          loan officer's new contact, through the gate). Nothing is paid or owed for it.
 *  D110 Pre-approval letters  letters the loan officer approves, shown to the agent only with the buyer's yes.
 *  D111 Co-marketing       shared pieces, each side paying its fair share (lib/partners/respa.ts `fairShare`).
 *  D112 Messages/education general education, never tied to referrals.
 *  D113 Partnership health pp_events (what happened, never message bodies), for the loan officer only.
 *  Face ID for agents      a platform passkey like D94, on the agent's side only (own table, own challenge cookie).
 */

/** D109: a buyer an agent sends. `consent` is the buyer's own yes, in the words they agreed to. */
export type Referral = {
  id: string;
  partnerId: string;
  ownerUserId: string;
  buyerFirst: string;
  buyerLast: string;
  buyerPhone: string | null;
  buyerEmail: string | null;
  consent: { text: string; at: string; channel: "text" | "email" | "call" } | null;
  contactId: string | null;
  at: string;
  status: "sent" | "reached" | "declined";
};

/** D111: a shared marketing piece. */
export type CoMarketing = { id: string; partnerId: string; ownerUserId: string; title: string; totalCents: number; loShare: number; status: "draft" | "agreed" | "done"; at: string };

/** D113: one thing that happened in a workspace. Never a message body, never a buyer's details. */
export type PortalEvent = { id: string; partnerId: string; kind: "signin" | "deal_viewed" | "message" | "notice_sent" | "notice_held" | "invite_sent" | "paused" | "removed"; at: string };

/** Which later features are on. All off until their patch ships; a page shows "coming soon" for each. */
export const COMING = { sendBuyer: false, letters: false, coMarketing: false, education: false, health: false, faceId: false } as const;
