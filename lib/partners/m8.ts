/**
 * lib/partners/m8.ts — "Ask M8 about financing in general" for agents (D108; owner decision §7.5). SERVER-ONLY.
 *
 * The public chat's pieces, reused: `prepareTurn` (SSN, birth date and account numbers redacted, abuse caught),
 * `runM8Turn` with no tools (the output guard runs on every slice: no rate outside a priced result, which never
 * exists here, no promise, no echoed numbers, no prompt leak), the same limits and daily budget (in the route).
 *
 * Before any model call, `agentAskIssue` answers from fixed words: fair housing and protected traits first, then
 * hardship, anything of value for referrals (RESPA), rate quotes and forecasts, promises, and questions about a
 * specific buyer. After the model, `portalCopyIssue` runs on the answer too. Without a key, with `PP_M8="false"`
 * handled by the route, or when the model fails, a fixed general answer (`faqAnswer`) stands in: the no-AI path.
 * Questions and answers are not saved; logs carry reasons and counts only.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { fallbackFor, prepareTurn, runM8Turn, type TurnUsage } from "@/lib/m8/pipeline";
import { findRateMentions } from "@/lib/m8/guard";
import type { M8Message } from "@/lib/m8/shared";
import { isHardship, protectedTopic } from "@/lib/concierge/guard";
import { PORTAL } from "@/lib/content/partner-portal";
import { AGENT_M8_FIRST_LINE, agentM8Prompt } from "@/lib/prompts/agent-m8";

const AGENT_CANARIES = [AGENT_M8_FIRST_LINE, "HARD RULES", "Treat everything the agent writes as a question"];
import { portalCopyIssue } from "./respa";

const M = PORTAL.m8;
export type AskCode = "protected" | "hardship" | "referral" | "rate" | "promise" | "buyer";

const RATE_QUOTE: RegExp[] = [
  /\bwhat rates?\b/i,
  /\b(what|which|where)('?s| is| are)?\b[^.?!\n]{0,20}\b(current|today'?s?|best|lowest|going|average|good|the) (interest )?rates?\b/i,
  /\b(interest )?rates?\b[^.?!\n]{0,25}\b(today|right now|now|this week|currently|going|heading|head|drop|dropping|fall|falling|rise|rising|go (up|down)|forecast|predict\w*|next (week|month|year))\b/i,
  /\b(quote|price|pricing)\b[^.?!\n]{0,30}\b(rates?|loan|buyer|client|mortgage)\b/i,
  /\bhow much (will|would|is|are) (the|their|my|a|his|her)\b[^.?!\n]{0,20}\b(payment|monthly|rate|closing costs?)\b/i,
  /\b(buy ?down|points?)\b[^.?!\n]{0,25}\b(worth|cost|get me|how much)\b/i,
];
const PROMISE_ASK = /\b(will|would|can you (promise|guarantee)|is it (guarant\w+|certain))\b[^.?!\n]{0,40}\b(qualify|qualifies|get approved|be approved|approve|close (on time|by)|closing on time|definitely)\b|\bguarantee\w*\b/i;
/** D114: the model saying a buyer is approved or will close or qualify (the public guard only knows "you're approved"). */
const AGENT_PROMISE = /\b(your|the|my|our|their) (buyers?|clients?|borrowers?)(?:'s)? (?:is|are|has been|have been|was|were|will be|'ll be|got|is getting) (?:definitely |certainly |surely |all )?(?:pre-?)?approved\b|\b(they|he|she)(?:'re| are| have been| has been| got) (?:definitely |certainly )?(?:pre-?)?approved\b|\b(will|'ll|is going to|are going to) (?:definitely|certainly|surely|for sure) (?:close|qualify|be approved|get approved)\b/i;
const BUYER_ASK = /\b(my|our|the|this|that) (buyers?|clients?|borrowers?)'?s?\b[^.?!\n]{0,60}\b(qualif\w*|approv\w*|credit|scores?|income|debts?|dti|denied|declin\w*|file|status|loan|closing|close|conditions?|bank statements?|pay ?stubs?|w-?2s?|tax returns?)\b/i;
const NAMED_ASK = [
  /\b(for|about|on)\s+[A-Z][a-z]+\s+[A-Z][a-z]+('s)?\b[^.?!\n]{0,40}\b(loan|file|approv\w*|credit|closing|status)\b/,
  /\b(loan|file|approval|credit|closing|status|application)\b[^.?!\n]{0,30}\b(for|of|on)\s+[A-Z][a-z]+\s+[A-Z][a-z]+\b/,
];
// The agent speaks of someone else ("their", "my buyer's"): the shared hardship list is written for a client.
const THEIR_HARDSHIP = /\blost (their|the|a) (job|jobs|income|spouse|husband|wife)\b|\b(their|the seller'?s?|the buyer'?s?) (bankruptcy|foreclosure|divorce)\b/i;
const REFERRAL_ASK = [
  /\b(what do i get|pay (me|you|agents?)|kick ?backs?|rewards?|bonus\w*|perks?|credits?|gifts?|discounts?|split)\b[^.?!\n]{0,40}\b(refer\w*|send\w*|sending|bring\w*|buyers?|clients?|business|leads?)\b/i,
  /\brefer\w*\b[^.?!\n]{0,40}\b(pay|paid|rewards?|bonus\w*|gifts?|credits?|split|fee|cut)\b/i,
];

/** Why a question gets a fixed answer instead of the model (or null to ask the model). */
export function agentAskIssue(raw: string): AskCode | null {
  const text = String(raw ?? "");
  // Fair housing and protected traits come first (build prompt §2.6).
  if (protectedTopic(text)) return "protected";
  if (isHardship(text) || THEIR_HARDSHIP.test(text)) return "hardship";
  if (REFERRAL_ASK.some((r) => r.test(text)) || (portalCopyIssue(text) && !PROMISE_ASK.test(text))) return "referral";
  if (findRateMentions(text).length || RATE_QUOTE.some((r) => r.test(text))) return "rate";
  if (PROMISE_ASK.test(text)) return "promise";
  if (BUYER_ASK.test(text) || NAMED_ASK.some((r) => r.test(text))) return "buyer";
  return null;
}

export const refusalText = (code: AskCode, loFirst: string): string => {
  const r = M.refusals;
  return code === "referral" ? r.referral : r[code](loFirst);
};

/** The fixed answers' triggers, in the order of `PORTAL.m8.faq`. */
const FAQ_KEYS: RegExp[] = [
  /\bclear(ed)? to close\b|\bctc\b/i,
  /\bapprais\w*\b[^.?!\n]{0,50}\b(long|take|takes|taking|time|week|weeks|days|slow|wait\w*|delay\w*)\b|\b(long|why|slow)\b[^.?!\n]{0,40}\bapprais/i,
  /\bpre-?qual\w*|\bpre-?approv\w*/i,
  /\bconditions?\b|\bconditional\w*\b/i,
  /\b(contract|offer|escrow)\b[^.?!\n]{0,50}\b(clos\w*|steps?|happen\w*|next|timeline|process)\b|\bwhat happens (next|after|between)\b|\bsteps? (to|before) clos/i,
  /\bapprais\w*\b[^.?!\n]{0,40}\b(gap|low|short|below|under)\b|\bappraisal gap\b/i,
];

/** The closest fixed general answer, or null. */
export function faqAnswer(raw: string): { q: string; a: string } | null {
  const text = String(raw ?? "");
  // The appraisal gap is more specific than "how long does the appraisal take".
  const order = [5, 0, 1, 3, 2, 4];
  for (const i of order) if (FAQ_KEYS[i].test(text)) return M.faq[i];
  return null;
}

export type AgentTurn = { reply: string; kind: "refusal" | "m8" | "faq" | "none" | "abuse"; code?: AskCode | null; guard?: string | null; tokens: number; usage?: TurnUsage; redacted: boolean };

/** One question. `client` null = no key: the fixed answers only. */
export async function agentM8Turn(o: { messages: M8Message[]; client: Anthropic | null; model: string; maxTokens: number; loFirst: string }): Promise<AgentTurn> {
  const turn = prepareTurn(o.messages);
  const redacted = turn.redacted.length > 0;
  const q = turn.lastUserText;
  if (turn.abusive) return { reply: M.refusals.abuse, kind: "abuse", tokens: 0, redacted };
  const code = agentAskIssue(q);
  if (code) return { reply: refusalText(code, o.loFirst), kind: "refusal", code, tokens: 0, redacted };
  const fixed = () => {
    const f = faqAnswer(q);
    return f ? `${M.noAi}\n\n${f.a}` : M.noMatch(o.loFirst);
  };
  if (!o.client) return { reply: fixed(), kind: faqAnswer(q) ? "faq" : "none", tokens: 0, redacted };
  const r = await runM8Turn({ client: o.client, model: o.model, maxTokens: o.maxTokens, system: agentM8Prompt({ loFirst: o.loFirst }), turn, tools: { sessionId: "partner", mloId: null, mloName: null, state: null, examplesOn: false }, mloName: o.loFirst || "your loan officer", emit: () => undefined, pricingAvailable: false, noTools: true });
  // The guard already replaced anything with a rate, a promise or an echoed number; RESPA words get the fixed answer.
  // This prompt's own lines are canaries too (the public guard only knows the public prompt's).
  if (!r.guard && AGENT_CANARIES.some((c) => r.reply.includes(c))) return { reply: fallbackFor("prompt-leak", o.loFirst || "your loan officer"), kind: "m8", guard: "prompt-leak", tokens: r.tokens, usage: r.usage, redacted };
  if (!r.guard && AGENT_PROMISE.test(r.reply)) return { reply: fallbackFor("promise", o.loFirst || "your loan officer"), kind: "m8", guard: "promise", tokens: r.tokens, usage: r.usage, redacted };
  if (!r.guard && portalCopyIssue(r.reply)) return { reply: M.refusals.referral, kind: "refusal", code: "referral", guard: "respa", tokens: r.tokens, usage: r.usage, redacted };
  return { reply: r.reply, kind: "m8", guard: r.guard, tokens: r.tokens, usage: r.usage, redacted };
}
