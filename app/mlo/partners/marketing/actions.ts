"use server";

/**
 * D111: the loan officer's co-marketing actions. Bound values only (`action.bind(null, …)`). Start, Save, Done and
 * "paid back" are one tap (they reach nobody); sending a plan to the agent and cancelling one are tap-and-hold
 * (D104): the `…NowAction`s return a result for the "Sending in 5s… Undo" line, the plain ones are the
 * no-JavaScript fallback.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import type { HoldResult } from "../../hold/types";

const SIGN_IN: HoldResult = { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
const ID = /^[\w-]{1,80}$/;
const path = (id: string, hash = "") => `/mlo/partners/marketing/${encodeURIComponent(id)}${hash}`;
const back = (lines: string[], ok: boolean, to: string) => redirect(`${to.replace(/#.*$/, "")}${to.includes("?") ? "&" : "?"}f=${encodeFlash({ ok, lines })}${to.match(/#.*$/)?.[0] ?? ""}`);

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

/** "Plan it" from an idea: a draft with the kind's lines and words, then its page. */
export async function startPieceAction(partnerId: string, kind: string): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const back2 = `/mlo/partners/${encodeURIComponent(partnerId)}#marketing`;
  if (!ID.test(partnerId)) back([M.errors.none], false, "/mlo/partners");
  const { startPiece } = await import("@/lib/partners/comarketing");
  const r = await startPiece(u, partnerId, kind);
  if (!r.ok) back([r.error], false, back2);
  else redirect(path(r.id, "#details"));
}

/** Save (one tap): nothing reaches the agent. A plan already sent goes back to a draft. */
export async function savePieceAction(id: string, fd: FormData): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  if (!ID.test(id)) back([M.errors.none], false, "/mlo/partners");
  const input: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && /^(title|date|time|place|audience|loPct|basis|paidBy|words|label\d{1,2}|amount\d{1,2}|whose\d{1,2})$/.test(k)) input[k] = v.slice(0, 2000);
  const { savePiece } = await import("@/lib/partners/comarketing");
  const r = await savePiece(u, id, input);
  back([r.ok ? (r.reset ? M.savedReset : M.saved) : r.error], r.ok, path(id, "#details"));
}

/** Send to the agent to agree, after the preview and the hold. */
export async function proposePieceNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(id)) return { ok: false, error: M.errors.none };
  const { proposePiece } = await import("@/lib/partners/comarketing");
  const r = await proposePiece(u, id, await origin());
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: r.emailed || !r.why ? M.proposed : M.proposedNoEmail(r.why), href: path(id) };
}

export async function proposePieceAction(id: string): Promise<void> {
  const r = await proposePieceNowAction(id);
  back([r.ok ? r.message : r.error], r.ok, path(id));
}

/** Cancel, after the hold. */
export async function cancelPieceNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(id)) return { ok: false, error: M.errors.none };
  const { cancelPiece } = await import("@/lib/partners/comarketing");
  const r = await cancelPiece(u, id);
  return r.ok ? { ok: true, message: M.cancelled, href: path(id) } : { ok: false, error: r.error };
}

export async function cancelPieceAction(id: string): Promise<void> {
  const r = await cancelPieceNowAction(id);
  back([r.ok ? r.message : r.error], r.ok, path(id));
}

/** Mark it done (one tap). */
export async function finishPieceAction(id: string): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const { finishPiece } = await import("@/lib/partners/comarketing");
  const r = ID.test(id) ? await finishPiece(u, id) : { ok: false as const, error: M.errors.none };
  back([r.ok ? M.doneSaved : r.error], r.ok, path(id));
}

/** Whoever paid the vendor first was paid back (one tap; a record only). */
export async function settlePieceAction(id: string): Promise<void> {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const { settlePiece } = await import("@/lib/partners/comarketing");
  const r = ID.test(id) ? await settlePiece(u, id) : { ok: false as const, error: M.errors.none };
  back([r.ok ? M.settledSaved : r.error], r.ok, path(id));
}
