/**
 * lib/partners/auth.ts — the agent's own sign-in (D107; build prompt §2.6). SERVER-ONLY.
 *
 * The same shape as Command Center's (D47) and entirely separate from it: an emailed 6-digit code bound to the
 * browser that asked (its `lm8_pp_pending` cookie), plus a link for the device reading the email (it lands on
 * /partner/sign-in/link, where a button signs in, so mail scanners can't spend it). A session is 12 hours, or
 * 30 days with "Remember this device". Tokens and sessions are stored only as hashes, in pp_* tables. Rate
 * limited per IP and per email; the form says the same thing whether or not the email has an account.
 * Face ID for agents is a seam only (lib/partners/future.ts): not built in D107.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { incr } from "@/lib/m8/kv";
import { emailConfig } from "@/lib/m8/server";
import { PORTAL as P, SIGNIN_EMAIL } from "@/lib/content/partner-portal";
import { accountStore } from "@/lib/accounts/store";
import { partnerStore, type Partner, type PartnerUser } from "./store";
import { PP_SESSION } from "./doors";
import { ppDevLogin } from "./switch";

export const LINK_TTL_MS = 15 * 60 * 1000;
export const CODE_TRIES = 5;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const sessionTtl = (remember: boolean) => (remember ? REMEMBER_TTL_MS : SESSION_TTL_MS);

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const iso = (ms: number) => new Date(ms).toISOString();
const codeHash = (pending: string, code: string) => sha256(`pp-code:${pending}:${code}`);
const linkHash = (t: string) => sha256(`pp-link:${t}`);
const sessionHash = (s: string) => sha256(`pp-session:${s}`);
export const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[A-Za-z]{2,}$/;

export type PortalMail = { to: string; subject: string; text: string };
export type PortalMailer = (m: PortalMail) => Promise<boolean>;

/** Resend, from the platform address. LOCAL TESTING ONLY: with PP_DEV_LOGIN and no Resend, the email is printed. */
export const portalMail: PortalMailer = async (m) => {
  const cfg = emailConfig();
  if (!cfg) {
    if (ppDevLogin()) console.log(`[dev-mail] ${JSON.stringify(m)}`);
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${SIGNIN_EMAIL.from} <${cfg.from}>`, to: [m.to], subject: m.subject, text: m.text }),
    });
    if (!res.ok) console.error(`[pp-email] Resend refused a portal email: ${res.status}`);
    return res.ok;
  } catch {
    console.error("[pp-email] Couldn't reach Resend for a portal email");
    return false;
  }
};

/** The workspaces an agent may open: joined and not paused or removed. */
export const openWorkspaces = (all: Partner[]) => all.filter((p) => p.status === "active");

/**
 * The sign-in form. Always a fresh `pending` value on success, whether or not the email has an account, so the
 * page never reveals who's signed up. A code is sent only to an active agent with at least one active workspace.
 */
export async function requestPortalSignIn(emailRaw: string, origin: string, ipHash: string, now = Date.now(), send: PortalMailer = portalMail): Promise<{ ok: true; pending: string } | { ok: false; error: string }> {
  const email = emailRaw.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, error: "Enter a valid email address." };
  const hour = Math.floor(now / 3_600_000);
  const [byIp, byEmail] = await Promise.all([incr(`pp:signin:ip:${ipHash}:${hour}`, 4000), incr(`pp:signin:em:${sha256(email).slice(0, 24)}:${hour}`, 4000)]);
  if (byIp > 10 || byEmail > 5) return { ok: false, error: "Too many sign-in requests. Try again in an hour." };
  if (!emailConfig() && !ppDevLogin()) return { ok: false, error: P.signIn.mailOff };
  const store = partnerStore();
  const user = await store.userByEmail(email);
  const pending = token();
  if (user && user.status === "active" && openWorkspaces(await store.partnersFor(user.id)).length) {
    const t = token();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await store.putToken(linkHash(t), user.id, iso(now + LINK_TTL_MS));
    await store.putToken(codeHash(pending, code), user.id, iso(now + LINK_TTL_MS));
    await send({
      to: email,
      subject: SIGNIN_EMAIL.subject(code),
      text: SIGNIN_EMAIL.text(code, `${origin}/api/partner/verify?t=${encodeURIComponent(t)}`),
    });
  }
  return { ok: true, pending };
}

/** Starts a sign-in for an agent who just joined (their join link proved the email; the code still has to be typed). */
export async function startJoinSignIn(user: PartnerUser, origin: string, now = Date.now(), send: PortalMailer = portalMail): Promise<string> {
  const store = partnerStore();
  const pending = token();
  const t = token();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await store.putToken(linkHash(t), user.id, iso(now + LINK_TTL_MS));
  await store.putToken(codeHash(pending, code), user.id, iso(now + LINK_TTL_MS));
  await send({
    to: user.email,
    subject: SIGNIN_EMAIL.subject(code),
    text: SIGNIN_EMAIL.welcome(code, `${origin}/api/partner/verify?t=${encodeURIComponent(t)}`),
  });
  return pending;
}

async function finish(userId: string | null, now: number, remember: boolean): Promise<{ session: string; user: PartnerUser } | null> {
  if (!userId) return null;
  const store = partnerStore();
  const user = await store.user(userId);
  if (!user || user.status !== "active" || !openWorkspaces(await store.partnersFor(user.id)).length) return null;
  return { session: await openPortalSession(user, now, remember), user };
}

/** The emailed link (after the button on /partner/sign-in/link). */
export async function verifyPortalLink(t: string, now = Date.now(), remember = false) {
  if (!t || t.length > 100) return null;
  return finish(await partnerStore().consumeToken(linkHash(t), iso(now)), now, remember);
}

/** The 6-digit code, typed in the browser that asked. */
export async function verifyPortalCode(pending: string | undefined, rawCode: string, now = Date.now(), remember = false): Promise<{ session: string; user: PartnerUser } | { error: string; spent?: boolean }> {
  if (!pending || pending.length > 100) return { error: P.signIn.expired, spent: true };
  const code = String(rawCode ?? "").replace(/\D/g, "");
  if (code.length !== 6) return { error: "Enter the 6-digit code from the email." };
  if ((await incr(`pp:signin:code:${sha256(pending).slice(0, 24)}`, 1000)) > CODE_TRIES) return { error: P.signIn.tooMany, spent: true };
  const done = await finish(await partnerStore().consumeToken(codeHash(pending, code), iso(now)), now, remember);
  return done ?? { error: P.signIn.badCode };
}

export async function openPortalSession(user: PartnerUser, now = Date.now(), remember = false): Promise<string> {
  const s = token();
  await partnerStore().putSession(sessionHash(s), user.id, iso(now + sessionTtl(remember)));
  await accountStore().audit({ at: iso(now), actor: `partner:${user.id}`, action: "partner.signin", detail: { remember } });
  return s;
}

export async function partnerUserForSession(session: string | undefined, now = Date.now()): Promise<PartnerUser | null> {
  if (!session || session.length > 100) return null;
  const store = partnerStore();
  const id = await store.sessionUser(sessionHash(session), iso(now));
  if (!id) return null;
  const u = await store.user(id);
  return u && u.status === "active" ? u : null;
}

/** The signed-in agent for this request (their own cookie only: middleware drops Command Center cookies here). */
export async function currentPartnerUser(): Promise<PartnerUser | null> {
  return partnerUserForSession((await cookies()).get(PP_SESSION)?.value).catch(() => null);
}

export async function signOutPortal(): Promise<void> {
  const jar = await cookies();
  const s = jar.get(PP_SESSION)?.value;
  if (s) await partnerStore().deleteSession(sessionHash(s));
  jar.delete(PP_SESSION);
}
