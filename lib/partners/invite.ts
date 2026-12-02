/**
 * lib/partners/invite.ts — inviting an agent to the partner portal (D107; build prompt §4 D107). SERVER-ONLY.
 *
 * The loan officer (or their assistant, in that loan officer's book) previews the invite email, may change their
 * own words (Write it with M8 offers another version under the agent rules), and holds to send (D104). It goes
 * through `sendEmail`, the gate: the loan officer's words get every check a typed email gets; then the server
 * adds fixed lines nobody types (what Agent M8 is, that it's free and not tied to business, the privacy line and
 * the agent's own join link), their signature and the footer.
 *
 * The link is signed (like D61's pilot invites), for that workspace and email, 14 days. Resend makes a new one:
 * the workspace's `inviteVersion` goes up, so an older link no longer opens the join page.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { canSee } from "@/lib/contacts/service";
import { sendEmail, type ResendMsg } from "@/lib/messaging/email";
import { CONFIG } from "@/lib/config";
import { INVITE, PORTAL_ERRORS as E, inviteAppendix } from "@/lib/content/partner-portal";
import { partnerStore, type Partner } from "./store";
import { portalOn } from "./switch";

export const INVITE_TTL_MS = 14 * 86_400_000;
export const MAX_BATCH = 25;

function key(): Buffer | null {
  const s = process.env.CC_LINK_SECRET?.trim() || process.env.DATABASE_URL?.trim();
  return s ? createHash("sha256").update(`pp-invite:${s}`).digest() : null;
}
const sign = (k: Buffer, payload: string) => createHmac("sha256", k).update(payload).digest("base64url").slice(0, 32);

export type InviteClaim = { partnerId: string; version: number; email: string; exp: number };

export function inviteToken(c: InviteClaim): string | null {
  const k = key();
  if (!k) return null;
  const payload = Buffer.from(JSON.stringify({ p: c.partnerId, v: c.version, e: c.email, x: c.exp })).toString("base64url");
  return `${payload}.${sign(k, payload)}`;
}

/** The claim a link carries, if it's genuine and not expired (the workspace's version is checked by the join page). */
export function readInviteToken(token: string | null | undefined, now = Date.now()): InviteClaim | null {
  const k = key();
  if (!k || !token || token.length > 1200) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const want = Buffer.from(sign(k, payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const o = JSON.parse(Buffer.from(payload, "base64url").toString()) as { p?: string; v?: number; e?: string; x?: number };
    if (!o.p || typeof o.v !== "number" || !o.e || !o.x || o.x < now) return null;
    return { partnerId: o.p, version: o.v, email: o.e, exp: o.x };
  } catch {
    return null;
  }
}

/** Whose partners these are: the loan officer's own (an assistant's loan officer). Never the whole platform, even for the owner. */
export function partnerBook(actor: User): string | null {
  if (actor.status !== "active") return null;
  if (actor.role === "assistant") return actor.assistsUserId || null;
  return actor.id;
}

/** Each loan officer's own switch (Your settings). */
export async function loPortalOn(ownerUserId: string): Promise<boolean> {
  return !(await partnerStore().loPortal(ownerUserId).catch(() => null))?.off;
}

const firstWord = (s: string) => (s || "").trim().split(/\s+/)[0] ?? "";
const nameOf = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || "this agent";

export type InviteCheck = { ok: true; contact: Contact; partner: Partner | null; loName: string; loFirst: string } | { ok: false; error: string };

/** Whether this person can invite this agent now, and what's on file. */
export async function checkInvite(actor: User, contactId: string): Promise<InviteCheck> {
  if (!portalOn()) return { ok: false, error: E.off };
  const book = partnerBook(actor);
  const c = await contactStore().get(contactId);
  if (!book || !c || !canSee(actor, c) || c.ownerUserId !== book) return { ok: false, error: E.noSee };
  if (!(await loPortalOn(book))) return { ok: false, error: E.loOff };
  if (c.kind !== "agent") return { ok: false, error: E.notAgent };
  if (!c.email) return { ok: false, error: E.noEmail };
  const partner = await partnerStore().partnerForContact(book, c.id);
  if (partner?.status === "active") return { ok: false, error: E.active };
  if (partner?.status === "paused") return { ok: false, error: E.paused };
  const lo = book === actor.id ? actor : await accountStore().userById(book);
  const loName = lo?.name || "your loan officer";
  return { ok: true, contact: c, partner, loName, loFirst: firstWord(loName) };
}

/** The words the preview starts from. `{first}` in a batch is each agent's first name. */
export const defaultInvite = (agentFirst: string, loFirst: string) => ({ subject: INVITE.subject, body: INVITE.body(agentFirst, loFirst) });

const portalBase = () => (process.env.PORTAL_BASE_URL?.trim() || CONFIG.siteUrl).replace(/\/$/, "");

/** What the server adds under the loan officer's words; `link` is a placeholder in the preview. */
export const appendixFor = (loName: string, link: string) => inviteAppendix({ loName, link });

export type InviteOutcome = { ok: true; resent: boolean; first: string; partnerId: string } | { ok: false; error: string };

/**
 * Sends one invite. `origin` is the site the join link points at (the request's own origin; the configured site
 * otherwise). The workspace is created (or its link replaced) only when the email went out.
 */
export async function sendPortalInvite(actor: User, contactId: string, rawSubject: string, rawBody: string, origin: string | null, now = new Date(), send?: (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>): Promise<InviteOutcome> {
  const chk = await checkInvite(actor, contactId);
  if (!chk.ok) return chk;
  const { contact: c, loName } = chk;
  const first = c.firstName || nameOf(c);
  const prev = chk.partner;
  const email = (c.email ?? "").toLowerCase();
  const p: Partner = prev
    ? { ...prev, email, status: prev.status === "removed" ? "invited" : prev.status, inviteVersion: prev.inviteVersion + 1, invitedAt: now.toISOString(), invitedBy: actor.email }
    : {
        id: `pp_${randomBytes(9).toString("base64url")}`,
        ownerUserId: c.ownerUserId,
        agentContactId: c.id,
        partnerUserId: null,
        email,
        status: "invited",
        invitedAt: now.toISOString(),
        invitedBy: actor.email,
        joinedAt: null,
        lastSeenAt: null,
        inviteVersion: 1,
        settings: { textUpdates: false, icalVersion: 1 },
      };
  const t = inviteToken({ partnerId: p.id, version: p.inviteVersion, email, exp: now.getTime() + INVITE_TTL_MS });
  if (!t) return { ok: false, error: "Invites need the site's link secret (CC_LINK_SECRET) or the database." };
  const link = `${(origin || portalBase()).replace(/\/$/, "")}/partner/join?t=${encodeURIComponent(t)}`;
  const body = rawBody.replace(/\{first\}/g, c.firstName || "there");
  const r = await sendEmail(actor, c.id, rawSubject, body, "marketing", now, send, { origin: "human", after: { text: appendixFor(loName, link), note: INVITE.logNote } });
  if (!r.ok) return { ok: false, error: r.error };
  await partnerStore().putPartner(p);
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "partner.invite", detail: { partnerId: p.id, contactId: c.id, resend: !!prev && prev.status !== "removed", ...(c.ownerUserId !== actor.id ? { book: c.ownerUserId } : {}) } });
  return { ok: true, resent: !!prev && prev.status !== "removed", first, partnerId: p.id };
}

export type BatchLine = { contactId: string; name: string; ok: boolean; note: string };

/** Several agents at once (Lists for your team, or picked on Contacts): one preview, each through the same send. */
export async function sendPortalInvites(actor: User, ids: string[], subject: string, body: string, origin: string | null, now = new Date(), send?: (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>): Promise<{ ok: true; sent: number; lines: BatchLine[] } | { ok: false; error: string }> {
  const unique = [...new Set(ids.filter((x) => /^[\w-]{1,80}$/.test(x)))];
  if (!unique.length) return { ok: false, error: "Pick at least one agent." };
  if (unique.length > MAX_BATCH) return { ok: false, error: E.tooMany };
  const lines: BatchLine[] = [];
  for (const id of unique) {
    const c = await contactStore().get(id);
    const name = c ? nameOf(c) : "Unknown";
    const r = await sendPortalInvite(actor, id, subject, body, origin, now, send);
    lines.push({ contactId: id, name, ok: r.ok, note: r.ok ? (r.resent ? INVITE.resent(name) : INVITE.sent(name)) : r.error });
  }
  return { ok: true, sent: lines.filter((l) => l.ok).length, lines };
}
