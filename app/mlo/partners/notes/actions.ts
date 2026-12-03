"use server";

/**
 * D112: the loan officer's market note and check-in actions. Save, Draft it with M8 and "Remind me in 2 weeks" are
 * one tap (they reach nobody); Share (it reaches every active agent) and Take it down are tap-and-hold (D104): the
 * `…NowAction`s return a result for the "Sending in 5s… Undo" line, the plain ones are the no-JavaScript fallback.
 * The partner id on a check-in is bound in (`action.bind(null, id)`).
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { PP_CHECKIN, PP_NOTES as N } from "@/lib/content/partner-learn";
import type { HoldResult } from "../../hold/types";

const SIGN_IN: HoldResult = { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
const ID = /^[\w-]{1,80}$/;
const PAGE = "/mlo/partners/notes";
const back = (lines: string[], ok: boolean, to: string) => redirect(`${to.replace(/#.*$/, "")}${to.includes("?") ? "&" : "?"}f=${encodeFlash({ ok, lines })}${to.match(/#.*$/)?.[0] ?? ""}`);
const str = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").slice(0, max);

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

/** Save this month's note (one tap; agents don't see it). */
export async function saveNoteAction(fd: FormData): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const { saveNote } = await import("@/lib/partners/notes");
  const r = await saveNote(u, { area: str(fd, "area", 200), title: str(fd, "title", 300), body: str(fd, "body", 4000) });
  back([r.ok ? N.saved : r.error], r.ok, `${PAGE}#note`);
}

/** M8 drafts it from the loan officer's notes (one tap; saved as a draft, never shared). */
export async function draftNoteAction(fd: FormData): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const { draftMarketNote } = await import("@/lib/partners/notes");
  const r = await draftMarketNote(u, { area: str(fd, "area", 200), notes: str(fd, "notes", 4000) });
  back([r.ok ? (r.by === "m8" ? N.drafted : N.templated) : r.error], r.ok, `${PAGE}${r.ok ? "#note" : "#draft"}`);
}

/** Share with every active agent, after the preview and the hold. */
export async function shareNoteNowAction(): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { shareNote } = await import("@/lib/partners/notes");
  const r = await shareNote(u, await origin());
  if (!r.ok) return { ok: false, error: r.error, fix: { href: `${PAGE}#note`, label: "Fix it" } };
  return { ok: true, message: r.again ? N.shareAgain : N.shared(r.emailed, r.held), href: `${PAGE}#note` };
}

export async function shareNoteAction(): Promise<void> {
  const r = await shareNoteNowAction();
  back([r.ok ? r.message : r.error], r.ok, `${PAGE}#note`);
}

/** Take it down, after the hold. */
export async function withdrawNoteNowAction(): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { withdrawNote } = await import("@/lib/partners/notes");
  const r = await withdrawNote(u);
  return r.ok ? { ok: true, message: N.withdrawn, href: `${PAGE}#note` } : { ok: false, error: r.error };
}

export async function withdrawNoteAction(): Promise<void> {
  const r = await withdrawNoteNowAction();
  back([r.ok ? r.message : r.error], r.ok, `${PAGE}#note`);
}

/** "Remind me in 2 weeks" on one agent's check-in (one tap). */
export async function snoozeCheckInAction(partnerId: string, to: string): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const dest = to === "home" ? "/mlo" : "/mlo/partners#check-in";
  if (!ID.test(partnerId)) back(["No such partner in your book."], false, dest);
  const { snoozeCheckIn } = await import("@/lib/partners/checkins");
  const r = await snoozeCheckIn(u, partnerId);
  const day = r.ok ? new Date(r.until).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" }) : "";
  back([r.ok ? PP_CHECKIN.snoozed(day) : r.error], r.ok, dest);
}
