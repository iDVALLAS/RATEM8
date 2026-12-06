/**
 * lib/concierge/float/focus.ts — where "Take me there" lands (D100). Client-safe.
 *
 * A link with `?focus=<key>` (the Concierge's button, a Fix it here) opens the right section and puts the cursor in
 * the right box: app/mlo/FixIt.tsx HashOpen, mounted on every Command Center page, looks for the first of these that
 * exists (an element with `data-focus="<key>"` always wins), opens any fold around it, and focuses it. A
 * `<details>` (an inline Edit) is opened and its first box focused. app/mlo/status-fixes.test.ts checks each page's
 * source has what its selectors need.
 */
export const FOCUS_TARGETS: Record<string, { page: string; selectors: string[] }> = {
  "booking-link": { page: "/mlo/welcome", selectors: ['details[data-open-on="booking-link"]'] },
  "application-link": { page: "/mlo/welcome", selectors: ['details[data-open-on="application-link"]'] },
  phone: { page: "/mlo/welcome", selectors: ['details[data-open-on="phone"]'] },
  /** After a save on Getting started: back to Your details, where the message and the new value are. */
  saved: { page: "/mlo/welcome", selectors: ["#details .mlo-flash", "#details"] },
  signature: { page: "/mlo/signature", selectors: ['.sig-paste[role="textbox"]', ".sig-typed__box"] },
  email: { page: "/mlo/email", selectors: ['a.cc-mailpick__opt[href^="/api/cc/mail/start"]', 'details.cc-mailpick', ".cc-noton .mlo-btn", ".cc-noton"] },
  texting: { page: "/mlo/text-setup", selectors: ['input[name="legalName"]', "#status .mlo-btn"] },
  timezone: { page: "/mlo/settings", selectors: ['select[name="timeZone"]'] },
  alerts: { page: "/mlo/settings", selectors: ['#alerts input[name="leadAlert"]:checked', '#alerts input[name="leadAlert"]'] },
  "face-id": { page: "/mlo/security", selectors: ["#face-id .mlo-btn:not(.mlo-btn--ghost)", "#face-id button", "#face-id"] },
  "phone-code": { page: "/mlo/security", selectors: ["#setup .mlo-btn", "#setup input"] },
  /** D103: Brainstorm with M8 on Set up your team. */
  "pb-brainstorm": { page: "/mlo/agents/setup", selectors: ["#pb-brainstorm-input", "#pb-brainstorm"] },
};
/** D103: one playbook's card, opened in a mode (pb-edit-<id>, pb-write-<id>, pb-preview-<id>): its own button carries data-focus. */
export const PLAYBOOK_FOCUS = /^pb-(edit|write|preview)-[a-z0-9-]{2,40}$/;
export const isFocusKey = (k: string) => Object.prototype.hasOwnProperty.call(FOCUS_TARGETS, k) || PLAYBOOK_FOCUS.test(k);
