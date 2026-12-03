"use server";

/**
 * D108: the agent's own actions (their portal session only). Value-carrying buttons are bound
 * (`action.bind(null, value)`), never name/value.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace } from "@/lib/partners/service";
import { GENERAL, postAgentMessage } from "@/lib/partners/messages";
import { renewIcal } from "@/lib/partners/ical";
import { accountStore } from "@/lib/accounts/store";
import { answerConnect, sendBuyer } from "@/lib/partners/referrals";
import { PP_LETTER, REFERRAL } from "@/lib/content/partner-portal";
import type { HoldResult } from "@/lib/hold/pending";

const LOAN = /^[\w-]{1,80}$/;

async function workspace() {
  const user = await currentPartnerUser();
  if (!user) redirect("/partner/sign-in");
  const { current } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!current) redirect("/partner");
  return { user, ws: current };
}

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

/** A message in one thread (a shared deal's, or General). */
export async function postMessageAction(loanId: string, fd: FormData): Promise<void> {
  const { user, ws } = await workspace();
  const thread = loanId === GENERAL || LOAN.test(loanId) ? loanId : GENERAL;
  const r = await postAgentMessage(user, ws, thread, String(fd.get("body") ?? "").slice(0, 2000), await origin());
  const d = encodeURIComponent(thread);
  redirect(r.ok ? `/partner/messages?d=${d}&ok=1#thread` : `/partner/messages?d=${d}&err=${encodeURIComponent(r.error)}#thread`);
}

const field = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").slice(0, max);
const buyerInput = (fd: FormData) => ({ first: field(fd, "first", 80), last: field(fd, "last", 80), email: field(fd, "email", 300), phone: field(fd, "phone", 40), state: field(fd, "state", 4), timeline: field(fd, "timeline", 30), price: field(fd, "price", 30), notes: field(fd, "notes", 2000), asked: field(fd, "asked", 5) });

/** D109: Send a buyer, after the hold. */
export async function sendBuyerNowAction(fd: FormData): Promise<HoldResult> {
  const user = await currentPartnerUser();
  if (!user) return { ok: false, error: "Sign in again, then try once more.", fix: { href: "/partner/sign-in", label: "Sign in" } };
  const { current } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!current) return { ok: false, error: REFERRAL.errors.off };
  const r = await sendBuyer(user, current, buyerInput(fd), await origin());
  if (!r.ok) return { ok: false, error: Object.values(r.errors)[0] ?? REFERRAL.errors.off };
  return { ok: true, message: r.referral.emailed ? REFERRAL.sent(r.first, current.loFirst) : REFERRAL.sentNoEmail(r.first, current.loFirst), href: "/partner/send?sent=1#mine" };
}

/** The same, without JavaScript. */
export async function sendBuyerAction(fd: FormData): Promise<void> {
  const r = await sendBuyerNowAction(fd);
  redirect(r.ok ? `/partner/send?ok=${encodeURIComponent(r.message)}#mine` : `/partner/send?err=${encodeURIComponent(r.error)}`);
}

/** D109: the buyer's own answer on their link (no sign-in: the signed link is theirs). `yes` is bound. */
export async function answerConnectAction(token: string, yes: boolean, fd: FormData): Promise<void> {
  const t = token.slice(0, 600);
  const r = await answerConnect(t, { yes, channels: fd.getAll("ways").map(String), phone: field(fd, "phone", 40), share: field(fd, "share", 5) });
  // The page reads the stored answer for its thanks (nothing from the address bar is shown as fact).
  redirect(r.ok ? `/partner/connect?t=${encodeURIComponent(t)}&done=1` : `/partner/connect?t=${encodeURIComponent(t)}&err=${encodeURIComponent(r.error)}#answer`);
}

const AskIn = z.object({ loanId: z.string().regex(LOAN), amount: z.string().min(1).max(20), address: z.string().max(200) });

/** D110: ask for a pre-approval letter, after the hold. */
export async function askLetterNowAction(fd: FormData): Promise<HoldResult> {
  const user = await currentPartnerUser();
  if (!user) return { ok: false, error: "Sign in again, then try once more.", fix: { href: "/partner/sign-in", label: "Sign in" } };
  const { current } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!current) return { ok: false, error: PP_LETTER.errors.off };
  const p = AskIn.safeParse({ loanId: field(fd, "loanId", 81), amount: field(fd, "amount", 21), address: field(fd, "address", 201) });
  if (!p.success) return { ok: false, error: p.error.issues[0]?.path[0] === "loanId" ? PP_LETTER.errors.deal : p.error.issues[0]?.path[0] === "amount" ? PP_LETTER.errors.amount : PP_LETTER.errors.address };
  const { askLetter } = await import("@/lib/partners/letters");
  const r = await askLetter(user, current, p.data, await origin());
  return r.ok ? { ok: true, message: PP_LETTER.asked(current.loFirst), href: "/partner/letter#mine" } : { ok: false, error: r.error };
}

/** The same, without JavaScript. */
export async function askLetterAction(fd: FormData): Promise<void> {
  const r = await askLetterNowAction(fd);
  redirect(r.ok ? `/partner/letter?ok=${encodeURIComponent(r.message)}#mine` : `/partner/letter?err=${encodeURIComponent(r.error)}`);
}

/** "Make a new link" for the closings calendar: the old one stops working. */
export async function renewIcalAction(): Promise<void> {
  const { user, ws } = await workspace();
  await renewIcal(ws.partner);
  await accountStore().audit({ at: new Date().toISOString(), actor: `partner:${user.id}`, action: "partner.calendar", detail: { partnerId: ws.partner.id, renewed: true } });
  redirect("/partner/closings?renewed=1#feed");
}
