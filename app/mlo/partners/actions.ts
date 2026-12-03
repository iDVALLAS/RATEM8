"use server";

/**
 * D107: the loan officer's partner-portal actions. Value-carrying buttons are bound (`action.bind(null, …)`),
 * never name/value. Sends and removes are tap-and-hold (D104): the `…NowAction`s return a result for the
 * "Sending in 5s… Undo" line and run only after the wait; the plain ones are the no-JavaScript fallback.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { sendPortalInvite, sendPortalInvites } from "@/lib/partners/invite";
import { decideRequest, setLoPortal, setPartnerStatus, type Manage } from "@/lib/partners/service";
import { BUYERS, INVITE, PARTNERS_PAGE as L, PP_LETTER } from "@/lib/content/partner-portal";
import type { WriteResult } from "@/lib/concierge/write";
import type { HoldResult } from "../hold/types";

const SIGN_IN: HoldResult = { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
const ID = /^[\w-]{1,80}$/;
const str = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").slice(0, max);
const back = (lines: string[], ok: boolean, path = "/mlo/partners") => redirect(`${path}?f=${encodeFlash({ ok, lines })}`);

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

/** One invite, after the hold. */
export async function inviteNowAction(contactId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(contactId)) return { ok: false, error: "No such agent." };
  const r = await sendPortalInvite(u, contactId, str(fd, "subject", 78), str(fd, "body", 4000), await origin());
  return r.ok ? { ok: true, message: r.resent ? INVITE.resent(r.first) : INVITE.sent(r.first), href: "/mlo/partners" } : { ok: false, error: r.error };
}

/** The same, without JavaScript. */
export async function inviteAction(contactId: string, fd: FormData): Promise<void> {
  const r = await inviteNowAction(contactId, fd);
  back([r.ok ? r.message : r.error], r.ok);
}

/** Several agents at once (ids bound in, comma-separated), after the hold. */
export async function inviteManyNowAction(ids: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const r = await sendPortalInvites(u, ids.split(","), str(fd, "subject", 78), str(fd, "body", 4000), await origin());
  if (!r.ok) return { ok: false, error: r.error };
  const skipped = r.lines.length - r.sent;
  return r.sent ? { ok: true, message: INVITE.sentMany(r.sent, skipped), href: "/mlo/partners" } : { ok: false, error: r.lines[0]?.note ?? "Nothing was sent." };
}

export async function inviteManyAction(ids: string, fd: FormData): Promise<void> {
  const r = await inviteManyNowAction(ids, fd);
  back([r.ok ? r.message : r.error], r.ok);
}

const WriteIn = z.object({ topic: z.string().max(40).nullable().optional(), ask: z.string().max(300).optional() });

/** Write it with M8 for the invite: the agent rules (D97), never the join link. */
export async function writeInviteAction(contactId: string, input: unknown): Promise<WriteResult> {
  const u = await currentUser();
  if (!u) return { kind: "skip", message: "Sign in again." };
  const p = WriteIn.safeParse(input);
  if (!p.success || !ID.test(contactId)) return { kind: "refused", message: "Pick a topic or type a few words first." };
  const ask = [p.data.topic === "invite" ? INVITE.writeAsk : "", p.data.ask ?? ""].filter((x) => x.trim()).join("; ").slice(0, 300);
  const { writeForContact } = await import("@/lib/concierge/write");
  return writeForContact(u, contactId, "email", { topic: null, ask }).catch(() => ({ kind: "skip" as const, message: "That didn't work. Try again." }));
}

/** Pause, Resume (one tap) and Remove's no-JavaScript fallback. */
export async function managePartnerAction(partnerId: string, what: Manage): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const r = await setPartnerStatus(u, partnerId, what);
  back([r.ok ? r.message : r.error], r.ok);
}

/** Remove, after the hold. */
export async function removePartnerNowAction(partnerId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const r = await setPartnerStatus(u, partnerId, "remove");
  return r.ok ? { ok: true, message: r.message, href: "/mlo/partners" } : { ok: false, error: r.error };
}

/** An agent's suggestion: Approve opens the invite for the new agent; Decline drops it. */
export async function decideRequestAction(requestId: string, approve: boolean): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const r = await decideRequest(u, requestId, approve);
  if (!r.ok) back([r.error], false);
  else if (approve && r.contactId) redirect(`/mlo/partners/invite?agent=${encodeURIComponent(r.contactId)}`);
  else back([r.message || L.declined], true);
}

/** Your settings: your own portal on or off. */
export async function setLoPortalAction(on: boolean): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const r = await setLoPortal(u, on);
  redirect(`/mlo/settings?f=${encodeFlash({ ok: r.ok, lines: [r.ok ? L.saved : r.error] })}#agent-m8`);
}

/** D108: a message to the agent in one thread (a shared deal's, or General), after the hold. */
export async function sendPortalMessageNowAction(partnerId: string, loanId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(partnerId) || !ID.test(loanId)) return { ok: false, error: "No such thread." };
  const { postLoMessage } = await import("@/lib/partners/messages");
  const r = await postLoMessage(u, partnerId, loanId, str(fd, "body", 2000), await origin());
  const href = `/mlo/partners/${encodeURIComponent(partnerId)}`;
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: r.emailed || !r.why ? L.messageSent(r.first) : L.messageSentNoEmail(r.first, r.why), href };
}

/** D109: "Send their link again" to a buyer an agent sent, after the hold (a new link; the old one stops working). */
export async function resendConnectNowAction(referralId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(referralId)) return { ok: false, error: "No such buyer." };
  const { resendConnect } = await import("@/lib/partners/referrals");
  const r = await resendConnect(u, referralId, await origin());
  return r.ok ? { ok: true, message: BUYERS.resent(r.first), href: `/mlo/partners/buyers/${encodeURIComponent(referralId)}` } : { ok: false, error: r.error };
}

/** The same, without JavaScript. */
export async function resendConnectAction(referralId: string): Promise<void> {
  const r = await resendConnectNowAction(referralId);
  back([r.ok ? r.message : r.error], r.ok, `/mlo/partners/buyers/${encodeURIComponent(referralId)}`);
}

// ---- D110: pre-approval letters ----

const letterPath = (id: string, hash = "") => `/mlo/partners/letters/${encodeURIComponent(id)}${hash}`;
const OnFileIn = z.object({ maxPrice: z.string().min(1).max(20), goodThrough: z.string().max(10), reviewed: z.enum(["yes"]).optional() });
const LetterIn = z.object({ amount: z.string().min(1).max(20), goodThrough: z.string().max(10), address: z.string().max(200) });

/** What the loan officer approved in their loan system (a settings-like save: one tap). */
export async function setOnFileAction(letterId: string, fd: FormData): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const p = OnFileIn.safeParse({ maxPrice: str(fd, "maxPrice", 21), goodThrough: str(fd, "goodThrough", 11), reviewed: str(fd, "reviewed", 4) || undefined });
  if (!ID.test(letterId) || !p.success) back([p.success ? PP_LETTER.lo.errors.none : p.error.issues[0]?.path[0] === "reviewed" ? PP_LETTER.lo.errors.reviewed : p.error.issues[0]?.path[0] === "goodThrough" ? PP_LETTER.lo.errors.date : PP_LETTER.lo.errors.maxPrice], false, letterPath(letterId));
  const { setOnFile } = await import("@/lib/partners/letters");
  const r = await setOnFile(u, letterId, p.data!);
  back([r.ok ? PP_LETTER.onFileSaved : r.error], r.ok, letterPath(letterId, "#letter"));
}

/** The letter, after the preview and the hold (the server checks the price and date against what's on file again). */
export async function sendLetterNowAction(letterId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const p = LetterIn.safeParse({ amount: str(fd, "amount", 21), goodThrough: str(fd, "goodThrough", 11), address: str(fd, "address", 201) });
  if (!ID.test(letterId) || !p.success) return { ok: false, error: PP_LETTER.lo.errors.amount };
  const { sendLetter } = await import("@/lib/partners/letters");
  const r = await sendLetter(u, letterId, p.data, await origin());
  return r.ok ? { ok: true, message: PP_LETTER.sent(r.agentName), href: letterPath(letterId) } : { ok: false, error: r.error };
}

/** The same, without JavaScript. */
export async function sendLetterAction(letterId: string, fd: FormData): Promise<void> {
  const r = await sendLetterNowAction(letterId, fd);
  back([r.ok ? r.message : r.error], r.ok, letterPath(letterId));
}

/** "Answer without a letter", after the hold. */
export async function closeLetterNowAction(letterId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(letterId)) return { ok: false, error: PP_LETTER.lo.errors.none };
  const { closeLetter } = await import("@/lib/partners/letters");
  const r = await closeLetter(u, letterId, await origin());
  return r.ok ? { ok: true, message: PP_LETTER.closedDone, href: letterPath(letterId) } : { ok: false, error: r.error };
}

/** The same, without JavaScript. */
export async function closeLetterAction(letterId: string): Promise<void> {
  const r = await closeLetterNowAction(letterId);
  back([r.ok ? r.message : r.error], r.ok, letterPath(letterId));
}

/** The same, without JavaScript. */
export async function sendPortalMessageAction(partnerId: string, loanId: string, fd: FormData): Promise<void> {
  const r = await sendPortalMessageNowAction(partnerId, loanId, fd);
  back([r.ok ? r.message : r.error], r.ok, `/mlo/partners/${encodeURIComponent(partnerId)}`);
}
