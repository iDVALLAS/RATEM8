"use server";

/**
 * D111: the agent's co-marketing actions (their portal session only). Agree and "Not this one" are tap-and-hold
 * (D104); the plan's id and the terms' fingerprint they were shown are bound in, so a plan that changed while they
 * read it is refused. "Suggest it" posts a fixed line in Messages (one tap).
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace } from "@/lib/partners/service";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import type { HoldResult } from "@/lib/hold/pending";

const ID = /^[\w-]{1,80}$/;
const TERMS = /^[0-9a-f]{16}$/;
const SIGN_IN: HoldResult = { ok: false, error: "Sign in again, then try once more.", fix: { href: "/partner/sign-in", label: "Sign in" } };
const path = (id: string) => `/partner/marketing/${encodeURIComponent(id)}`;

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

async function current() {
  const user = await currentPartnerUser();
  if (!user) return null;
  const { current: ws } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  return ws ? { user, ws } : null;
}

/** Agree to exactly these terms, after the hold. */
export async function agreePieceNowAction(id: string, terms: string): Promise<HoldResult> {
  const c = await current();
  if (!c) return SIGN_IN;
  if (!ID.test(id) || !TERMS.test(terms)) return { ok: false, error: M.errors.none };
  const { agreePiece } = await import("@/lib/partners/comarketing");
  const r = await agreePiece(c.user, c.ws, id, terms, await origin());
  return r.ok ? { ok: true, message: M.agreed, href: path(id) } : { ok: false, error: r.error };
}

export async function agreePieceAction(id: string, terms: string): Promise<void> {
  const r = await agreePieceNowAction(id, terms);
  redirect(r.ok ? `${path(id)}?ok=${encodeURIComponent(r.message)}` : `${path(id)}?err=${encodeURIComponent(r.error)}`);
}

/** "Not this one", after the hold. */
export async function declinePieceNowAction(id: string): Promise<HoldResult> {
  const c = await current();
  if (!c) return SIGN_IN;
  if (!ID.test(id)) return { ok: false, error: M.errors.none };
  const { declinePiece } = await import("@/lib/partners/comarketing");
  const r = await declinePiece(c.user, c.ws, id, await origin());
  return r.ok ? { ok: true, message: M.declined, href: path(id) } : { ok: false, error: r.error };
}

export async function declinePieceAction(id: string): Promise<void> {
  const r = await declinePieceNowAction(id);
  redirect(r.ok ? `${path(id)}?ok=${encodeURIComponent(r.message)}` : `${path(id)}?err=${encodeURIComponent(r.error)}`);
}

/** "Suggest it": a fixed line in the General thread. */
export async function suggestPieceAction(kind: string): Promise<void> {
  const c = await current();
  if (!c) redirect("/partner/sign-in");
  const { suggestPiece } = await import("@/lib/partners/comarketing");
  const r = await suggestPiece(c.user, c.ws, kind, await origin());
  redirect(r.ok ? `/partner/marketing?ok=${encodeURIComponent(M.suggested)}` : `/partner/marketing?err=${encodeURIComponent(r.error)}`);
}
