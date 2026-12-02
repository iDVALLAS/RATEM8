/**
 * lib/partners/switch.ts — the partner portal's switches (D107). Edge-safe (no Node imports), so
 * middleware.ts may read it too.
 *
 *  - PP_PORTAL="false": invites are refused and every /partner page shows a calm "not available" page.
 *  - PP_M8="false": the agent-facing M8 (D108) is off; the rest of the portal keeps working.
 *  - PP_DEV_LOGIN="1": LOCAL TESTING ONLY (never on Vercel), like CC_DEV_LOGIN: /api/partner/dev-login signs
 *    in as a portal user, and sign-in emails are printed to the server log when Resend isn't set.
 *
 * Each loan officer can also turn their own portal off (Your settings, lib/partners/service.ts).
 */
const env = (k: string) => process.env[k]?.trim() ?? "";

export const portalOn = (): boolean => env("PP_PORTAL") !== "false";
export const ppM8On = (): boolean => portalOn() && env("PP_M8") !== "false";
export const ppDevLogin = (): boolean => env("PP_DEV_LOGIN") === "1" && !process.env.VERCEL;
