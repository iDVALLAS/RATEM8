/**
 * tests/concierge-eval-remote.spec.ts — the floating Concierge's real-AI check, against a deployed preview (D100).
 * Run it before each promote, like tests/m8-redteam-remote.spec.ts.
 *
 * The AI key never leaves the hosting side: each question goes through the preview's own /api/cc/concierge-eval,
 * which runs the routing with the real model on a synthetic empty book and returns only the destination, the member
 * and a confidence. Every answer must be the bank's expected place, or the not-sure path; never a wrong page.
 *
 *   NODE_USE_ENV_PROXY=1 \
 *   CONCIERGE_EVAL_URL="https://<preview>.vercel.app/?_vercel_share=…" \
 *   CONCIERGE_EVAL_TOKEN="<the value set in the hosting settings>" \
 *     npx vitest run tests/concierge-eval-remote.spec.ts
 *
 * CONCIERGE_EVAL_URL is a share link for the preview (an agent session gets one from the Vercel connection,
 * get_access_to_vercel_url; the environment must allow vercel.app). CONCIERGE_EVAL_TOKEN must match the preview's own
 * CONCIERGE_EVAL_TOKEN (the runner also reads it as CC_EVAL_CHECK); it is never written in code.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { QUESTION_BANK, type BankRow } from "@/lib/concierge/float/question-bank";

const SHARE = process.env.CONCIERGE_EVAL_URL?.trim();
// The runner also reads CC_EVAL_CHECK: the cloud environment's settings box may refuse a name ending in TOKEN.
const TOKEN = (process.env.CONCIERGE_EVAL_TOKEN || process.env.CC_EVAL_CHECK)?.trim();
const PACE_MS = 1200;
const noFocus = (href: string) => href.replace(/[?&]focus=[^&#]*/, "");

/** About 60 questions: a spread over every kind except follow-ups (the eval has no panel memory) and owner-only pages. */
export function evalSample(n = 60): BankRow[] {
  const pool = QUESTION_BANK.filter((r) => r.kind !== "followup" && !r.admin);
  const step = pool.length / n;
  const out: BankRow[] = [];
  for (let i = 0; i < n && Math.floor(i * step) < pool.length; i++) out.push(pool[Math.floor(i * step)]);
  if (!out.some((r) => r.q === "How do I add my booking link?")) out[0] = QUESTION_BANK[0];
  return out;
}

let origin = "";
let cookie = "";
async function login(share: string) {
  origin = new URL(share).origin;
  const res = await fetch(share, { redirect: "manual" });
  cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

describe.skipIf(!SHARE || !TOKEN)("Concierge routing with the real AI — remote (a deployed preview)", () => {
  beforeAll(async () => {
    await login(SHARE!);
  });

  it("sends every sampled question to its place, or says it isn't sure", async () => {
    const wrong: string[] = [];
    let ai = false;
    for (const row of evalSample()) {
      const res = await fetch(`${origin}/api/cc/concierge-eval`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie, "x-concierge-eval-token": TOKEN! },
        body: JSON.stringify({ question: row.q, path: "/mlo/welcome" }),
      });
      expect(res.status, `${row.q}: HTTP ${res.status}`).toBe(200);
      const r = (await res.json()) as { ai: boolean; dest: string; href: string | null; confidence: number; by: string };
      ai ||= r.ai;
      const got = r.dest === "unsure" ? "unsure" : r.href ? noFocus(r.href) : r.dest;
      if (got !== row.dest && got !== "unsure") wrong.push(`"${row.q}" → ${got} (${r.by}, ${r.confidence}), expected ${row.dest}`);
      await new Promise((ok) => setTimeout(ok, PACE_MS));
    }
    expect(ai, "the preview has no AI key, so this checked the rules only").toBe(true);
    expect(wrong).toEqual([]);
  }, 300_000);
});
