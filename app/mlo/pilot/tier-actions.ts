"use server";

/**
 * D105: Pilot and Paid on the Pilot page (the owner only). "Move to paid" and "Put on pilot" are tap-and-hold
 * (D104): each returns a result for the 5-second line; the `…Action` twins redirect, for a page without JavaScript.
 * Every one calls the same service function (lib/membership/tiers.ts), which checks the owner and every id again.
 * Values arrive bound (`action.bind(null, ids)`), never as button name/value; the fields are checked with zod there.
 */
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentUser, isOwner } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { BATCH_MAX, moveToPaid, putOnPilot, setPilotEnd, type TierResult } from "@/lib/membership/tiers";
import { TIERS } from "@/lib/content/membership-tiers";
import type { HoldResult } from "@/lib/hold/pending";

const SIGN_IN: HoldResult = { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
const Ids = z.string().max(BATCH_MAX * 82).transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean));
const str = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").slice(0, max);
const paidInput = (fd: FormData) => ({ plan: str(fd, "plan", 20), fee: str(fd, "fee", 20), from: str(fd, "from", 20) });
const pilotInput = (fd: FormData) => ({ plan: str(fd, "plan", 20), ends: str(fd, "ends", 20) });
const back = (ok: boolean, line: string): never => redirect(`/mlo/pilot?f=${encodeURIComponent(encodeFlash({ ok, lines: [line] }))}#pilot-paid`);

async function owner() {
  const u = await currentUser();
  return u && isOwner(u) ? u : null;
}

const movedLine = (r: Extract<TierResult, { ok: true }>) => (r.count === 1 ? TIERS.movedOne(r.names[0]) : TIERS.movedN(r.count));

/** Hold → 5 seconds → this: one loan officer or a batch (ids bound, comma-joined) to paid. */
export async function moveToPaidNowAction(ids: string, fd: FormData): Promise<HoldResult> {
  const u = await owner();
  if (!u) return (await currentUser()) ? { ok: false, error: "Only the owner can change pilot and paid memberships." } : SIGN_IN;
  const list = Ids.safeParse(ids);
  if (!list.success) return { ok: false, error: "Pick at least one loan officer." };
  const r = await moveToPaid(u, list.data, paidInput(fd));
  return r.ok ? { ok: true, message: movedLine(r) } : { ok: false, error: r.error };
}

export async function moveToPaidAction(ids: string, fd: FormData): Promise<void> {
  const u = (await owner()) ?? redirect("/mlo");
  const list = Ids.safeParse(ids);
  if (!list.success) return back(false, "Pick at least one loan officer.");
  const r = await moveToPaid(u, list.data, paidInput(fd));
  back(r.ok, r.ok ? movedLine(r) : r.error);
}

/** Hold → 5 seconds → this: put one paid loan officer on pilot. */
export async function putOnPilotNowAction(userId: string, fd: FormData): Promise<HoldResult> {
  const u = await owner();
  if (!u) return (await currentUser()) ? { ok: false, error: "Only the owner can change pilot and paid memberships." } : SIGN_IN;
  const r = await putOnPilot(u, [String(userId)], pilotInput(fd));
  return r.ok ? { ok: true, message: TIERS.pilotedOne(r.names[0]) } : { ok: false, error: r.error };
}

export async function putOnPilotAction(userId: string, fd: FormData): Promise<void> {
  const u = (await owner()) ?? redirect("/mlo");
  const r = await putOnPilot(u, [String(userId)], pilotInput(fd));
  back(r.ok, r.ok ? TIERS.pilotedOne(r.names[0]) : r.error);
}

/** A pilot's end date (a settings save: one tap). Blank clears it. */
export async function setPilotEndAction(userId: string, fd: FormData): Promise<void> {
  const u = (await owner()) ?? redirect("/mlo");
  const ends = str(fd, "ends", 20).trim();
  const r = await setPilotEnd(u, String(userId), ends);
  back(r.ok, r.ok ? (ends ? TIERS.endSaved(r.names[0]) : TIERS.endCleared(r.names[0])) : r.error);
}
