import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { evalAsk, evalCall } from "@/lib/concierge/float/service";

/**
 * POST /api/cc/concierge-eval — the floating Concierge's real-AI check before a promote (D100), like the chat's red
 * team. Body { question, path? }; header `x-concierge-eval-token` must match CONCIERGE_EVAL_TOKEN (set in the hosting
 * settings; never in code). Refused (404) when the variable isn't set or the header doesn't match.
 *
 * It runs one question through the Concierge's routing with the real model on a synthetic empty book (no account,
 * no contacts, no facts) and returns only where it would send them: the destination key, its link, the member and a
 * confidence. Nothing is stored or sent. tests/concierge-eval-remote.spec.ts is the runner.
 */
export const dynamic = "force-dynamic";
const json = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const digest = (s: string) => createHash("sha256").update(s).digest();

export async function POST(req: Request) {
  const want = process.env.CONCIERGE_EVAL_TOKEN?.trim();
  const got = req.headers.get("x-concierge-eval-token")?.trim() ?? "";
  if (!want || !got || !timingSafeEqual(digest(want), digest(got))) return new NextResponse("Not found", { status: 404 });
  let body: { question?: unknown; path?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, error: "Send JSON: { question, path? }" });
  }
  const question = String(body.question ?? "").slice(0, 500);
  if (question.trim().length < 2) return json(400, { ok: false, error: "No question." });
  const path = /^\/mlo(\/[\w\-/]*)?$/.test(String(body.path ?? "")) ? String(body.path) : "/mlo";
  const call = await evalCall();
  const r = await evalAsk(question, path, call);
  return json(200, { ok: true, ai: !!call, ...r });
}
