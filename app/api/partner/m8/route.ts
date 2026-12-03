import Anthropic from "@anthropic-ai/sdk";
import { cookies } from "next/headers";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace } from "@/lib/partners/service";
import { ppM8On } from "@/lib/partners/switch";
import { agentM8Turn } from "@/lib/partners/m8";
import { checkRateLimit, countTurn, hashIp, recordUsage, underDailyBudget } from "@/lib/m8/limits";
import { m8Model } from "@/lib/m8/server";
import type { M8Message } from "@/lib/m8/shared";
import { report } from "@/lib/monitoring";
import { PORTAL } from "@/lib/content/partner-portal";

/**
 * POST /api/partner/m8 — D108: "Ask M8 about financing in general", for a signed-in agent (their portal cookie
 * only; middleware drops Command Center cookies here). One question at a time, answered as JSON.
 *  - PP_M8="false" (or the portal off): 503 with the "turned off" line.
 *  - The public chat's limits: per-IP and per-agent rates, 40 questions a day, the shared daily token budget.
 *  - lib/partners/m8.ts: fixed answers for risky questions before any model call; the model with no tools and the
 *    output guard; the fixed general answers without a key or when the model fails.
 * Nothing is saved. Logs carry counts and reasons only.
 */
const MAX_MESSAGES = 20;
const MAX_CHARS = 1500;
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function valid(input: unknown): M8Message[] | null {
  if (!Array.isArray(input) || !input.length || input.length > MAX_MESSAGES) return null;
  const ok = input.every((m) => m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim().length > 0 && m.content.length <= MAX_CHARS);
  return ok && input[input.length - 1].role === "user" ? (input as M8Message[]).map((m) => ({ role: m.role, content: m.content })) : null;
}

export async function POST(req: Request) {
  if (!ppM8On()) return json(503, { ok: false, error: PORTAL.m8.off });
  const user = await currentPartnerUser();
  if (!user) return json(401, { ok: false, error: "Sign in again." });
  const { current } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!current) return json(403, { ok: false, error: PORTAL.notAvailable.body });
  let body: { messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, error: "Bad request" });
  }
  const messages = valid(body.messages);
  if (!messages) return json(400, { ok: false, error: "That question couldn't be read. Try a shorter one." });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const sid = `pp-${user.id}`;
  if (!(await checkRateLimit(await hashIp(ip), sid)).ok) return json(429, { ok: false, error: PORTAL.m8.busy });
  const turns = await countTurn(`${sid}-${new Date().toISOString().slice(0, 10)}`, messages.filter((m) => m.role === "user").length);
  if (!turns.ok) return json(429, { ok: false, error: PORTAL.m8.busy });
  const key = process.env.ANTHROPIC_API_KEY;
  const budget = key ? await underDailyBudget() : false;
  try {
    const r = await agentM8Turn({ messages, client: key && budget ? new Anthropic({ apiKey: key }) : null, model: m8Model(), maxTokens: 600, loFirst: current.loFirst });
    if (r.tokens) await recordUsage(r.tokens);
    console.log("[partner-m8]", { kind: r.kind, code: r.code ?? null, guard: r.guard ?? null, redacted: r.redacted });
    return json(200, { ok: true, reply: r.reply, kind: r.kind, redacted: r.redacted });
  } catch (e) {
    await report("error", e, { route: "partner-m8", stage: "model" });
    const r = await agentM8Turn({ messages, client: null, model: "", maxTokens: 0, loFirst: current.loFirst });
    return json(200, { ok: true, reply: r.reply, kind: r.kind, redacted: r.redacted });
  }
}
