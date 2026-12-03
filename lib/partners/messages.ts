/**
 * lib/partners/messages.ts — messages between a loan officer and an agent about a shared deal (D108). SERVER-ONLY
 * except the two checks, which are pure.
 *
 * One thread per shared deal plus a General one, per workspace (D112 grows General into the partner thread). A
 * deal's thread opens only while that deal is shared with the agent. Bodies are stored, never logged; the audit
 * keeps ids. They're in the loan officer's Download everything.
 *
 * The loan officer's words pass `loMessageIssue`: no SSN, birth date or account number, no rate, no dollar amount,
 * no promise, nothing of value tied to referrals (RESPA), no protected trait. The agent is told by an email that
 * goes through `sendEmail` (the gate), with none of the message's words. The agent's words are untrusted text:
 * stored as typed (never shown to a model), refused when they carry an SSN, birth date or account number.
 */
import { randomBytes } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { redactChatInput } from "@/lib/m8/redact";
import { guardReply } from "@/lib/m8/guard";
import { incr } from "@/lib/m8/kv";
import { protectedTopic } from "@/lib/concierge/guard";
import { sendEmail, type ResendMsg } from "@/lib/messaging/email";
import { sendText } from "@/lib/messaging/service";
import { MESSAGE_NOTICE, NOTICE, PORTAL } from "@/lib/content/partner-portal";
import { CONFIG } from "@/lib/config";
import { partnerStore, type Partner, type PortalMessage } from "./store";
import { partnerBook } from "./invite";
import { portalMail, type PortalMailer } from "./auth";
import { sharedDeal, sharedDeals } from "./deals";
import type { Workspace } from "./service";
import type { PartnerUser } from "./store";
import { portalCopyIssue } from "./respa";

export const GENERAL = "general";
export const MAX_MESSAGE = 1000;
const PER_DAY = 60;
const E = PORTAL.messages.errors;

const clean = (s: string) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const AMOUNT = /\$\s?\d|\b\d{1,3}(,\d{3})+\b|\b\d+(\.\d+)?\s?k\b/i;

/** Pure: why a loan officer's message to an agent can't go, or null. */
export function loMessageIssue(raw: string, names: (string | null | undefined)[] = []): string | null {
  const text = clean(raw);
  if (!text) return E.empty;
  if (text.length > MAX_MESSAGE) return E.long;
  if (redactChatInput(text).kinds.length) return "It carries a Social Security number, birth date or account number. Leave those out.";
  const g = guardReply(text, new Set(), new Set(), false, false);
  if (!g.ok) return g.reason === "unquoted-rate" || g.reason === "rate-without-apr" || g.reason === "pricing-promise" ? "It mentions a rate. Rates go to the buyer, in writing, not to the agent." : g.reason === "promise" ? "It sounds like a promise. Say where things stand instead." : "It can't be sent as written.";
  if (AMOUNT.test(text)) return "It carries a dollar amount. Loan amounts and costs stay between you and the buyer.";
  const respa = portalCopyIssue(text);
  if (respa) return `It ${respa} (RESPA). Take that part out.`;
  const topic = protectedTopic(text, { names });
  if (topic) return `It touches ${topic}. Keep messages to the deal's progress.`;
  return null;
}

/** Pure: why an agent's message can't be saved, or null. */
export function agentMessageIssue(raw: string): string | null {
  const text = clean(raw);
  if (!text) return E.empty;
  if (text.length > MAX_MESSAGE) return E.long;
  if (redactChatInput(text).kinds.length) return E.sensitive;
  return null;
}

const id = () => `ppm_${randomBytes(9).toString("base64url")}`;
const firstOf = (s: string | null | undefined) => (s || "").trim().split(/\s+/)[0] ?? "";

/** The threads in a workspace: General first, then each shared deal (with what's unread for `reader`). */
export async function threadsFor(p: Partner, reader: PortalMessage["from"], now = new Date()) {
  const [deals, msgs] = await Promise.all([sharedDeals(p, now), partnerStore().messages(p.id)]);
  const other = reader === "lo" ? "agent" : "lo";
  const shared = new Set(deals.map((d) => d.loanId));
  const of = (loanId: string) => msgs.filter((m) => m.loanId === loanId).sort((a, b) => a.at.localeCompare(b.at));
  const last = (loanId: string) => of(loanId).at(-1) ?? null;
  return {
    general: { loanId: GENERAL, messages: of(GENERAL), unread: of(GENERAL).filter((m) => m.from === other && !m.readAt).length, last: last(GENERAL) },
    deals: deals.map((d) => ({ deal: d, messages: of(d.loanId), unread: of(d.loanId).filter((m) => m.from === other && !m.readAt).length, last: last(d.loanId) })),
    // Messages on a deal no longer shared stay stored (and in the export) but don't show.
    hidden: msgs.filter((m) => m.loanId !== GENERAL && !shared.has(m.loanId)).length,
  };
}

/** Marks the other side's messages in one thread as read. */
export async function markRead(p: Partner, reader: PortalMessage["from"], loanId: string, now = new Date()): Promise<void> {
  const other = reader === "lo" ? "agent" : "lo";
  for (const m of await partnerStore().messages(p.id)) if (m.loanId === loanId && m.from === other && !m.readAt) await partnerStore().putMessage({ ...m, readAt: now.toISOString() });
}

async function threadOpen(p: Partner, loanId: string, now: Date): Promise<boolean> {
  return loanId === GENERAL || !!(await sharedDeal(p, loanId, now));
}

const base = (origin: string | null) => (origin || process.env.PORTAL_BASE_URL?.trim() || CONFIG.siteUrl).replace(/\/$/, "");

/** The agent writes. The loan officer gets a short email (no words) at most every 30 minutes per agent. */
export async function postAgentMessage(user: PartnerUser, ws: Workspace, loanId: string, raw: string, origin: string | null, now = new Date(), send: PortalMailer = portalMail): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = await partnerStore().partner(ws.partner.id);
  if (!p || p.partnerUserId !== user.id || p.status !== "active") return { ok: false, error: E.deal };
  const issue = agentMessageIssue(raw);
  if (issue) return { ok: false, error: issue };
  if (!(await threadOpen(p, loanId, now))) return { ok: false, error: E.deal };
  if ((await incr(`pp:msg:${p.id}:agent:${now.toISOString().slice(0, 10)}`, 90_000)) > PER_DAY) return { ok: false, error: E.many };
  const m: PortalMessage = { id: id(), partnerId: p.id, loanId, from: "agent", by: `partner:${user.id}`, body: clean(raw), at: now.toISOString(), readAt: null };
  await partnerStore().putMessage(m);
  await accountStore().audit({ at: m.at, actor: `partner:${user.id}`, action: "partner.message", detail: { partnerId: p.id, thread: loanId === GENERAL ? "general" : "deal", from: "agent" } });
  if ((await incr(`pp:msg:lonote:${p.id}:${Math.floor(now.getTime() / 1_800_000)}`, 2000)) === 1) {
    await send({ to: ws.lo.email, subject: MESSAGE_NOTICE.toLo.subject(user.name || "An agent"), text: MESSAGE_NOTICE.toLo.text(user.name || "An agent", `${base(origin)}/mlo/partners/${encodeURIComponent(p.id)}#${loanId === GENERAL ? "general" : `deal-${loanId}`}`) }).catch(() => false);
  }
  return { ok: true };
}

export type LoPostOutcome = { ok: true; emailed: boolean; why: string | null; first: string; texted?: boolean } | { ok: false; error: string };

/** The loan officer (or their assistant) writes. The agent sees it in the portal; an email says one is waiting. */
export async function postLoMessage(actor: User, partnerId: string, loanId: string, raw: string, origin: string | null, now = new Date(), send?: (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>): Promise<LoPostOutcome> {
  const p = await partnerStore().partner(partnerId);
  const book = partnerBook(actor);
  if (!p || !book || p.ownerUserId !== book) return { ok: false, error: "No such partner in your book." };
  if (p.status !== "active") return { ok: false, error: "They haven't joined, or their portal is paused." };
  const deal = loanId === GENERAL ? null : await sharedDeal(p, loanId, now);
  if (loanId !== GENERAL && !deal) return { ok: false, error: "That buyer no longer shares updates with this agent." };
  const lo = book === actor.id ? actor : await accountStore().userById(book);
  const agentUser = p.partnerUserId ? await partnerStore().user(p.partnerUserId) : null;
  const issue = loMessageIssue(raw, [firstOf(agentUser?.name), deal?.name, firstOf(lo?.name)]);
  if (issue) return { ok: false, error: issue };
  const m: PortalMessage = { id: id(), partnerId: p.id, loanId, from: "lo", by: actor.email, body: clean(raw), at: now.toISOString(), readAt: null };
  await partnerStore().putMessage(m);
  await accountStore().audit({ at: m.at, actor: actor.email, action: "partner.message", detail: { partnerId: p.id, thread: loanId === GENERAL ? "general" : "deal", from: "lo" } });
  return { ok: true, ...(await tellAgent(actor, p, loanId, deal?.name ?? null, firstOf(lo?.name), origin, now, send)) };
}

/**
 * The email that says a message is waiting (none of its words): at most one every 30 minutes per agent, and only
 * through the gate. D110's letter replies use it too. D112: when the agent ticked "Text me deal updates" (recorded on
 * the agent contact as a service text yes), a short fixed text goes too, through the gate, with no words and no link.
 */
export type TextFn = typeof sendText;
export async function tellAgent(actor: User, p: Partner, loanId: string, dealName: string | null, loFirst: string, origin: string | null, now = new Date(), send?: (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>, text: TextFn = sendText): Promise<{ emailed: boolean; why: string | null; first: string; texted: boolean }> {
  const agentUser = p.partnerUserId ? await partnerStore().user(p.partnerUserId) : null;
  const first = firstOf(agentUser?.name) || "They";
  if ((await incr(`pp:msg:agentnote:${p.id}:${Math.floor(now.getTime() / 1_800_000)}`, 2000)) > 1) return { emailed: false, why: null, first, texted: false };
  const link = `${base(origin)}/partner/messages${loanId === GENERAL ? "" : `?d=${encodeURIComponent(loanId)}`}`;
  const r = await sendEmail(actor, p.agentContactId, MESSAGE_NOTICE.subject(loFirst), MESSAGE_NOTICE.body(first === "They" ? "" : first, loFirst, dealName), "service", now, send, { origin: "human", after: { text: NOTICE.after(link), note: NOTICE.logNote } }).catch(() => ({ ok: false as const, error: "the email couldn't go" }));
  // The gate decides (consent, quiet hours, a stop); a text that can't go changes nothing else.
  const t = p.settings?.textUpdates ? await text(actor, p.agentContactId, MESSAGE_NOTICE.text(loFirst), "service", null, now, { origin: "human" }).catch(() => null) : null;
  return { emailed: r.ok, why: r.ok ? null : "error" in r ? r.error : null, first, texted: !!t?.ok };
}
