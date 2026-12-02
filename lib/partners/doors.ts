/**
 * lib/partners/doors.ts — the two doors (D107). Edge-safe and pure: middleware.ts uses it on every request.
 *
 * Command Center (loan officers) and the partner portal (agents) are separate front doors with separate
 * cookies. A Command Center cookie never reaches a /partner page or /api/partner route, and a portal cookie
 * never reaches /mlo, the Command Center sign-in pages or /api/cc: middleware drops the other door's cookies
 * from the request before the app sees it, so neither side can read the other's session even by mistake.
 */

/** The agent's session (httpOnly, path /, hashed in pp_sessions). */
export const PP_SESSION = "lm8_pp";
/** The browser that asked for a portal sign-in code (httpOnly, path /partner, 15 minutes). */
export const PP_PENDING = "lm8_pp_pending";
/** Which of the agent's workspaces (one per loan officer) is open (path /partner, not secret). */
export const PP_WORKSPACE = "lm8_pp_w";

const CC_PREFIX = "lm8_cc_";
const PP_PREFIX = "lm8_pp";

const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

/** /partner pages and /api/partner routes: the agent's door. */
export const isPortalPath = (p: string): boolean => under(p, "/partner") || under(p, "/api/partner");

/** /mlo, the Command Center sign-in and sign-up pages and /api/cc: the loan officer's door. */
export const isCommandPath = (p: string): boolean => under(p, "/mlo") || under(p, "/sign-in") || under(p, "/sign-up") || under(p, "/api/cc");

/**
 * The Cookie header with the other door's cookies taken out. Unchanged (same string) for every other path.
 * Cookie pairs are kept byte for byte; only whole pairs are dropped.
 */
export function doorCookies(pathname: string, header: string | null): string | null {
  if (!header) return header;
  const drop = isPortalPath(pathname) ? CC_PREFIX : isCommandPath(pathname) ? PP_PREFIX : null;
  if (!drop) return header;
  const kept = header.split(";").filter((pair) => !pair.trim().startsWith(drop));
  return kept.map((x) => x.trim()).filter(Boolean).join("; ");
}
