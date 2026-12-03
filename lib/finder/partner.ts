/**
 * lib/finder/partner.ts — Agent Finder's side of the Agent M8 partner portal (D106 → D107). Pure links plus the
 * sign-up hook. The portal itself (lib/partners, /partner, /mlo/partners) is built separately; "Invite to
 * Agent M8" shows only when its invite page is in the menu, else it says the portal is coming.
 */
export { finderAgentFromPartner } from "./service";

/** The portal's invite page for one agent, by their Command Center contact id (the invite page reads contacts only). */
export const partnerInviteHref = (contactId: string) => `/mlo/partners/invite?agent=${encodeURIComponent(contactId)}`;

/** Whether the portal's pages exist yet (a destination under /mlo/partners in the menu list). */
export const partnerPortalReady = (dests: readonly { href: string }[]) => dests.some((d) => d.href.startsWith("/mlo/partners"));
