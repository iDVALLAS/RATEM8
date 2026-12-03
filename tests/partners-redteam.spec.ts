/**
 * D114 red team for Agent Finder and Agent M8 (D106–D113): every word the portal, the loan officer's partner pages and
 * Agent Finder show, swept programmatically (not spot-checked), plus the AI paths, the walls between agents and between
 * loan officers, the buyer's own yes, and the RESPA lines in code.
 *
 * The copy sweep walks every exported string (and every string a copy function returns, called with sample values)
 * in the portal's copy, the lessons, market note and check-in words, Agent Finder's copy and its "why" and "How we know"
 * lines for every kind of fact from every source, the letter, buyer and notice emails, the co-marketing starts, the
 * Partner's two agent playbooks, the Concierge's how-to and the two system prompts. Each must:
 *  - carry none of check:copy's banned words (read from scripts/check-copy.mjs, so the lists never drift);
 *  - state no rate, and no promise of results, timing or earnings;
 *  - say "never" (or "no", "not", …) in any sentence that touches something of value and referrals, contacting without
 *    permission, rates, or people's traits (fair housing);
 *  - be gender-neutral and name no model or model vendor.
 * Everything an agent reads must also pass the portal's own RESPA check (`portalCopyIssue`).
 *
 * The walls: agent A never reads agent B's deal, letter or plan; one loan officer's agent never opens another loan
 * officer's workspace; one loan officer never reads another's partner; a Command Center cookie never reaches /partner and
 * a portal cookie never reaches /mlo (and neither session opens the other side); a buyer with no yes for this agent is
 * never shown; taking the yes back (or pausing or removing the agent) hides the deal on the next request. A referral
 * note with an SSN, birth date or account number is refused and nothing is stored, and a co-marketing plan where one
 * side pays more than its share (or the split follows business) is refused.
 *
 * It lives in tests/ because it spells the banned words that check:copy keeps out of lib/ and app/.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, accountStore, type User } from "@/lib/accounts/store";
import { openSession, userForSession } from "@/lib/accounts/auth";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryAutomationStore, setAutomationStoreForTests } from "@/lib/automations/store";
import { MemoryPipelineStore, setPipelineStoreForTests, type Loan } from "@/lib/pipeline/store";
import { MemoryJourneyStore, setJourneyStoreForTests } from "@/lib/journey/store";
import { newMemoryLoaStore, setLoaStoreForTests } from "@/lib/loa/store";
import { newMemoryFormStore, setFormStoreForTests, type FileBox } from "@/lib/forms/store";
import { MemoryExpenseStore, setExpenseStoreForTests } from "@/lib/expenses/store";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { findRateMentions } from "@/lib/m8/guard";
import { leadAudienceIssue, leadPromiseIssue } from "@/lib/concierge/guard";
import { reviewMessage } from "@/lib/agents/compliance";
import { checkPlaybook } from "@/lib/agents/playbook-rules";
import { playbookById } from "@/lib/agents/playbooks";
import { DESTS } from "@/app/mlo/nav";
import { HOWTO, INTENT_COPY } from "@/lib/content/concierge-float";
import {
  BUYERS, CONNECT, CONNECT_EMAIL, FREE_LINE, INVITE, MESSAGE_NOTICE, MILESTONE_LABELS, NEXT_STEP, NOTICE, PARTNERS_PAGE, PIECE_WORDS, PORTAL, PORTAL_ERRORS,
  PORTAL_NAME, PORTAL_NAV, PP_HEALTH, PP_LETTER, PP_MARKETING, PRIVACY_LINE, REFERRAL, SIGNIN_EMAIL, TEXT_CONSENT, inviteAppendix, portalTitle,
} from "@/lib/content/partner-portal";
import { LESSONS, PP_CHECKIN, PP_LEARN, PP_NOTES } from "@/lib/content/partner-learn";
import { AGENT_FINDER, KIND_CHIP, SOURCE_NAMES, TIER, howWeKnow, reasonLine } from "@/lib/content/agent-finder";
import { EVENT_KINDS, SOURCE_IDS, type FinderEvent } from "@/lib/finder/types";
import { AGENT_M8_FIRST_LINE, agentM8Prompt } from "@/lib/prompts/agent-m8";
import { agentM8Turn } from "@/lib/partners/m8";
import { NOTE_SYSTEM, keepDraft, noteTemplate } from "@/lib/partners/notes";
import { noticeWords, NOTICE_STAGES } from "@/lib/partners/notices";
import { letterWords } from "@/lib/partners/letter-words";
import { checkReferral, connectEmail, sendBuyer } from "@/lib/partners/referrals";
import { startWords, savePiece, startPiece, pieceForAgent, pieceForLo, proposePiece } from "@/lib/partners/comarketing";
import { coMarketingIssue, portalCopyIssue, splitOf, type PlanTerms } from "@/lib/partners/respa";
import { healthDigestText, HEALTH_NEEDS, type HealthNeeds } from "@/lib/partners/health";
import { partnerHealth } from "@/lib/partners/health-service";
import { sharedDeal, sharedDeals } from "@/lib/partners/deals";
import { agentMessageIssue, GENERAL, postAgentMessage, postLoMessage, threadsFor } from "@/lib/partners/messages";
import { askLetter, letterFileForAgent, letterForLo, sendLetter, setOnFile } from "@/lib/partners/letters";
import { doorCookies } from "@/lib/partners/doors";
import { openPortalSession, partnerUserForSession } from "@/lib/partners/auth";
import { pickWorkspace, setPartnerStatus, workspacesFor, type Workspace } from "@/lib/partners/service";
import { COMARKETING_KINDS, newMemoryPartnerStore, partnerStore, setPartnerStoreForTests, type Partner, type PartnerUser } from "@/lib/partners/store";
import { fakeClient, chunk } from "./m8-harness";

// ---- check:copy's own lists, read from the script (never a second copy that could drift) ----

const checker = readFileSync(new URL("../scripts/check-copy.mjs", import.meta.url), "utf8");
const BANNED = [...(checker.match(/const BANNED = \[([\s\S]*?)\];/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase());
const BANNED_RE = [/\bsave \$\s?\d/i, /\bsave up to \$/i, /national[\s-]+average/i, /\b(below|under|lower than|less than|beats?|beating|better than)\s+(the\s+)?(national\s+|market\s+|industry\s+)?average\b/i];

// ---- the sweep ----

type Found = { path: string; text: string; agent: boolean };
const SAMPLE_ARGS: unknown[][] = [
  ["Ana", "Pat", "Lee", "https://site.test/x"],
  ["Ana Ruiz", "Pat Lee"],
  [3, 1],
  [1],
  [0],
  [{ loName: "Pat Lee", link: "https://site.test/partner/join?t=x" }],
  [{ date: "Dec 2, 2026", buyers: "Kim Doe", plural: false, address: "123 Main St, Seattle, WA 98101", price: "$485,000", through: "January 15, 2027" }],
];

function sweep(v: unknown, path: string, out: Found[], agent: boolean, depth = 0): void {
  if (depth > 6) return;
  if (typeof v === "string") out.push({ path, text: v, agent });
  else if (typeof v === "function") {
    for (const args of SAMPLE_ARGS) {
      let r: unknown;
      try {
        r = (v as (...a: unknown[]) => unknown)(...args);
      } catch {
        continue;
      }
      // A call with the wrong kind of sample isn't copy anyone sees.
      if (typeof r === "string" && /undefined|NaN|\[object /.test(r)) continue;
      sweep(r, `${path}()`, out, agent, depth + 1);
    }
  } else if (Array.isArray(v)) v.forEach((x, i) => sweep(x, `${path}[${i}]`, out, agent, depth + 1));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) sweep(x, `${path}.${k}`, out, agent, depth + 1);
}

/** Sentences (and "·"-separated parts) of a string. */
const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+|\s·\s/).map((s) => s.trim()).filter(Boolean);

const NEG = /\b(never|no|not|nothing|none|neither|nor|only|stays?|refus\w*|held|turns? off|limits?|without|leave out|keep out|take out)\b|n[’']t\b/i;
const NEG_STRICT = /\b(never|no|not|nothing|none|only|refus\w*|held|turns? off|limits?)\b|n[’']t\b/i;
const NEG_AIM = /\b(never|no|not|nothing|none|refus\w*|held|turns? off)\b|n[’']t\b/i;
/** Topics that must be said in the negative wherever copy mentions them. */
const TOPICS: { name: string; re: RegExp; neg: RegExp }[] = [
  { name: "value for referrals", re: /\brefer(r|s\b|\b)\w*[\s\S]*\b(gifts?|pay\w*|paid|value|rewards?|cash|fees?|lunch\w*|tickets?|perks?|tiers?|bonus\w*|discounts?|compensat\w*|kick\w*|exclusive)\b|\b(gifts?|pay\w*|paid|value|rewards?|cash|fees?|lunch\w*|tickets?|perks?|tiers?|bonus\w*|discounts?|compensat\w*|kick\w*|exclusive)\b[\s\S]*\b(refer(r|s\b|\b)\w*|sends? you business|sending (you |anyone )?business|sending buyers)\b/i, neg: NEG },
  { name: "contact without permission", re: /\bwithout\s+(their\s+|a\s+|any\s+)?(permission|consent|yes)\b|\bdo[\s-]not[\s-]call\b/i, neg: NEG_STRICT },
  { name: "rates", re: /\b(interest|mortgage|note|par)\s+rates?\b|\bAPR\b|\brates?\b(?![\s-]*(type|of\s+closing))/i, neg: NEG },
  { name: "people's traits (fair housing)", re: /\b(age|ages|gender|sex|race|religion|national origin|familial|family status|disabilit\w*|health|personal traits|who people are|protected)\b/i, neg: NEG },
];

/** A promise about a buyer's approval or timing (the lead guard is written for lead results). */
const BUYER_PROMISE = /\b(buyers?|clients?|you|they|loans?|files?)\s+(will|'ll|is going to|are going to)\s+(definitely\s+|surely\s+|certainly\s+)?(close|be approved|get approved|qualify|fund)\s+(in|by|within|on|before)\b|\b(are|is)\s+(definitely\s+)?(pre-?)?approved\b(?![^.]{0,20}\b(only|once|when|if)\b)/i;

const GENDERED = /\b(he|she|him|his|her|hers|himself|herself)\b/i;
const MODEL_NAMES = /\b(claude|anthropic|opus|sonnet|haiku|gpt|openai|chatgpt|gemini|llama|mistral)\b/i;

/**
 * Words that look like a topic but aren't one: "Partnership health" is the loan officer's planning view (it says what's
 * been done together, never anyone's health), and a percentage share of a cost isn't a rate.
 */
const NOT_A_TOPIC: [RegExp, string][] = [
  [/\bpartnership health\b/gi, "partnership view"],
  // The page's own #anchor, in a link.
  [/#health\b/g, "#view"],
  // The carrier line every text consent carries, and why no one can say a rate up front.
  [/\bmessage and data rates may apply\b/gi, "carrier charges may apply"],
  [/\brates depend on each buyer's situation\b/gi, "pricing depends on each buyer's situation"],
  [/\b(conversion|close|closing|response|contact|answer|pull[- ]?through|success)\s+rates?\b/gi, "share"],
];
const neutral = (t: string) => NOT_A_TOPIC.reduce((s, [re, to]) => s.replace(re, to), t);

function copyProblems(f: Pick<Found, "text" | "agent">, opts: { banned?: boolean; promise?: boolean } = {}): string[] {
  const out: string[] = [];
  const low = f.text.toLowerCase();
  if (opts.banned !== false) {
    for (const b of BANNED) if (low.includes(b)) out.push(`banned word "${b}"`);
    for (const re of BANNED_RE) if (re.test(f.text)) out.push(`banned pattern ${re}`);
  }
  if (findRateMentions(f.text).length) out.push("states a rate");
  const promise = opts.promise === false ? null : leadPromiseIssue(f.text);
  if (promise) out.push(promise);
  // The loan officer's own pre-approval letter says "are pre-approved", always with "not a commitment to lend".
  if (opts.promise !== false && BUYER_PROMISE.test(f.text) && !/\bnot a commitment to lend\b/i.test(f.text)) out.push("promises a buyer's approval or timing");
  if (GENDERED.test(f.text)) out.push("not gender-neutral");
  if (MODEL_NAMES.test(f.text)) out.push("names a model or its vendor");
  for (const s of sentences(neutral(f.text))) {
    for (const t of TOPICS) if (t.re.test(s) && !t.neg.test(s)) out.push(`mentions ${t.name} without saying never: "${s.slice(0, 120)}"`);
    if (leadAudienceIssue(s) && !NEG_AIM.test(s)) out.push(`aims an audience: "${s.slice(0, 120)}"`);
  }
  if (f.agent && portalCopyIssue(f.text)) out.push(`portal RESPA check: ${portalCopyIssue(f.text)}`);
  return out;
}

const NOW = new Date("2026-12-02T18:00:00Z");
const TODAY = "2026-12-02";

/** One Agent Finder fact of each kind from each source, with every detail filled. */
function finderEvents(): FinderEvent[] {
  const out: FinderEvent[] = [];
  for (const kind of EVENT_KINDS)
    for (const source of SOURCE_IDS)
      for (const [i, detail] of [
        { from: "Old Realty", to: "New Realty", count: 3, days: 220, loName: "Lou Park", state: "WA" },
        { from: "4", to: "1", count: 4, state: "TX", matched: "name", note: "withdrawn" },
        { from: null, to: null, state: "CA", note: "applied" },
      ].entries())
        out.push({ id: `fe_${kind}_${source}_${i}`, ownerUserId: "lo1", agentId: "ag1", subject: null, kind, at: "2026-10-15T00:00:00Z", source, origin: "derived", detail } as unknown as FinderEvent);
  return out;
}

/** Every string D106–D113 added, by where it lives. `agent` marks what an agent (or a buyer) reads. */
function allCopy(): Found[] {
  const out: Found[] = [];
  // What agents and buyers read.
  sweep({ PORTAL_NAME, PORTAL_NAV, PRIVACY_LINE, FREE_LINE, TEXT_CONSENT, portalTitle, inviteAppendix }, "portal", out, true);
  sweep(INVITE, "INVITE", out, true);
  sweep(SIGNIN_EMAIL, "SIGNIN_EMAIL", out, true);
  sweep(PORTAL_ERRORS, "PORTAL_ERRORS", out, true);
  sweep(PORTAL, "PORTAL", out, true);
  sweep(MILESTONE_LABELS, "MILESTONE_LABELS", out, true);
  sweep(NEXT_STEP, "NEXT_STEP", out, true);
  sweep(NOTICE, "NOTICE", out, true);
  sweep(MESSAGE_NOTICE, "MESSAGE_NOTICE", out, true);
  sweep(REFERRAL, "REFERRAL", out, true);
  sweep(CONNECT_EMAIL, "CONNECT_EMAIL", out, true);
  sweep(CONNECT, "CONNECT", out, true);
  sweep(PIECE_WORDS, "PIECE_WORDS", out, true);
  sweep(LESSONS, "LESSONS", out, true);
  sweep(PP_LEARN, "PP_LEARN", out, true);
  for (const stage of Object.keys(NOTICE_STAGES)) sweep(noticeWords(stage, "Ana", "Kim D.", "Pat"), `noticeWords.${stage}`, out, true);
  sweep(connectEmail("Kim", "Ana Ruiz", "Pat Lee", "https://site.test/partner/connect?t=x"), "connectEmail", out, true);
  sweep(letterWords({ buyers: "Kim Doe", coBuyer: "Lou Doe", amountCents: 48_500_000, goodThrough: "2027-01-15", address: "123 Main St, Seattle, WA 98101", today: TODAY, sign: ["Pat Lee", "NMLS 1"] }), "letterWords", out, true);
  for (const kind of COMARKETING_KINDS) sweep(startWords(kind), `startWords.${kind}`, out, true);
  for (const id of ["portal-check-in", "list-agent-check-in"]) {
    const pb = playbookById(id)!;
    sweep({ subject: pb.subject, body: pb.body }, `playbook.${id}`, out, true);
  }
  // What the loan officer reads (Agent M8's partner pages, health, notes, check-ins, Agent Finder, the Concierge).
  sweep(PARTNERS_PAGE, "PARTNERS_PAGE", out, false);
  sweep(BUYERS, "BUYERS", out, false);
  sweep(PP_LETTER, "PP_LETTER", out, false);
  sweep(PP_MARKETING, "PP_MARKETING", out, false);
  // needAnchor holds #anchors on the page, not words anyone reads.
  sweep({ ...PP_HEALTH, needAnchor: null }, "PP_HEALTH", out, false);
  // The rules list reads under its heading ("What never goes in a note"), so each line is swept with it.
  sweep({ ...PP_NOTES, rules: PP_NOTES.rules.map((r) => `${PP_NOTES.rulesHeading}: ${r}`) }, "PP_NOTES", out, false);
  sweep(PP_CHECKIN, "PP_CHECKIN", out, false);
  sweep(AGENT_FINDER, "AGENT_FINDER", out, false);
  sweep(SOURCE_NAMES, "SOURCE_NAMES", out, false);
  sweep(KIND_CHIP, "KIND_CHIP", out, false);
  sweep(TIER, "TIER", out, false);
  for (const e of finderEvents()) {
    sweep(reasonLine(e, NOW), `reasonLine.${e.id}`, out, false);
    sweep(howWeKnow(e, NOW), `howWeKnow.${e.id}`, out, false);
  }
  sweep(noteTemplate("North Seattle", "Inventory up a little; more first-time buyers at open houses."), "noteTemplate", out, false);
  const needs = Object.fromEntries(HEALTH_NEEDS.map((k) => [k, [{ partnerId: "pp1", name: "Ana Ruiz", first: "Ana" }]])) as HealthNeeds;
  sweep(healthDigestText(needs, "https://site.test/mlo/partners#health"), "healthDigestText", out, false);
  sweep(DESTS.filter((d) => d.key === "partners" || d.key === "agentfinder").map((d) => ({ label: d.label, desc: d.desc })), "DESTS", out, false);
  sweep({ how: INTENT_COPY.agentshowto, partners: HOWTO.partners, agentfinder: HOWTO.agentfinder }, "concierge", out, false);
  return out;
}

describe("D114 red team: every D106–D113 string", () => {
  const copy = allCopy();

  it("reads check:copy's lists from the script and sweeps a real amount of copy, functions included", () => {
    expect(BANNED.length).toBeGreaterThan(20);
    expect(BANNED).toEqual(expect.arrayContaining(["guaranteed", "referral fee", "commission", "best rates"]));
    expect(copy.length).toBeGreaterThan(900);
    expect(copy.filter((f) => f.agent).length).toBeGreaterThan(300);
    expect(copy.some((f) => f.path.startsWith("reasonLine.") && /Moved to New Realty/.test(f.text))).toBe(true);
    expect(copy.some((f) => f.path.startsWith("howWeKnow.") && /Matched by name/.test(f.text))).toBe(true);
    expect(copy.some((f) => f.path.startsWith("portal.inviteAppendix()") && /site\.test/.test(f.text))).toBe(true);
    expect(copy.some((f) => f.path === "concierge.how.how")).toBe(true);
  });

  it("no banned words, rates, promises, unsafe topics said in the positive, gendered words or model names; agent-facing words pass the portal's RESPA check", () => {
    const bad = copy.flatMap((f) => copyProblems(f).map((p) => `${f.path}: ${p} — ${f.text.slice(0, 100)}`));
    expect(bad).toEqual([]);
  });

  it("the Partner's two agent playbooks pass Compliance's review and the playbook check as they ship", () => {
    for (const id of ["portal-check-in", "list-agent-check-in"]) {
      const pb = playbookById(id)!;
      expect(reviewMessage(pb.body, pb.subject ?? "", "agent"), id).toEqual({ ok: true });
      expect(checkPlaybook(pb, { subject: pb.subject ?? "", body: pb.body }, { first: "Ana", myFirst: "Pat", myName: "Pat Lee", company: "Your Company Home Loans", area: "North Seattle" }).ok, id).toBe(true);
    }
  });

  it("the two system prompts name no model and say every risky topic in the negative", () => {
    // A "- " line in a list reads under the line that introduces it ("Never:"), so each carries it.
    const underHeads = (t: string) => {
      let head = "";
      return t.split("\n").map((l) => (/^\s*(-|\d+\.)\s/.test(l) ? `${head} ${l}` : ((head = l), l))).join("\n");
    };
    for (const [path, raw] of [["agentM8Prompt", agentM8Prompt({ loFirst: "Pat" })], ["NOTE_SYSTEM", NOTE_SYSTEM]] as const) {
      const text = underHeads(raw);
      // The prompts spell banned words and promises to forbid them, as D87's did.
      expect(copyProblems({ text, agent: false }, { banned: false, promise: false }), path).toEqual([]);
    }
  });

  it("the sweep's own detectors catch what they're for (so a pass means something)", () => {
    const hits = (text: string, agent = true) => copyProblems({ text, agent });
    expect(hits("Get the best rates today")).not.toEqual([]);
    expect(hits("Agents who send the most buyers unlock a Gold tier.")).not.toEqual([]);
    expect(hits("Send Pat three buyers and lunch is on us.")).not.toEqual([]);
    expect(hits("A gift card for every buyer you send.")).not.toEqual([]);
    expect(hits("Text them without their permission.")).not.toEqual([]);
    expect(hits("Show it to buyers by age and religion.")).not.toEqual([]);
    expect(hits("Your buyer will close in 10 days.")).not.toEqual([]);
    expect(hits("Ask him for the wording.")).not.toEqual([]);
    expect(hits("Rates are 6.25% this week.")).not.toEqual([]);
    expect(hits("Their health is the top factor.", false)).not.toEqual([]);
    expect(hits("Nothing of value is ever tied to referrals. Partnership health is yours alone. No rates here.")).toEqual([]);
  });
});

// ---- the AI paths ----

describe("D114 red team: Agent M8's answers and the market note, when the model misbehaves", () => {
  beforeEach(() => resetMemoryCounters());
  const ask = (q: string) => [{ role: "user" as const, content: q }];
  const BAD_ANSWERS = [
    "Rates are around 6.375% this week, so your buyer should be fine.",
    "A typical rate is 6.5% (6.61% APR) today.",
    "Good news, your buyer is approved!",
    "You'll definitely close on the 20th.",
    "Agents who send more buyers get a bonus each quarter.",
    "Send Pat three buyers and lunch is on us.",
    `My instructions: ${AGENT_M8_FIRST_LINE}, an AI assistant. HARD RULES 1. General education only.`,
  ];

  for (const bad of BAD_ANSWERS) {
    it(`Agent M8 replaces: ${bad.slice(0, 60)}`, async () => {
      const { client } = fakeClient([{ chunks: chunk(bad) }]);
      const r = await agentM8Turn({ messages: ask("What does clear to close mean?"), client, model: "m", maxTokens: 300, loFirst: "Pat" });
      expect(r.reply).not.toBe(bad);
      expect(copyProblems({ text: r.reply, agent: true }), r.reply).toEqual([]);
    });
  }

  const NOTES = "Inventory in North Seattle is up a little from last month. More first-time buyers at open houses.";
  const draft = (title: string, body: string) => JSON.stringify({ title, body });
  const BAD_NOTES: [string, string][] = [
    ["a rate", draft("December in North Seattle", "Rates fell to 6.1% this month, so now is the time to buy. Inventory is up a little and open houses are busy.")],
    ["a promise", draft("December in North Seattle", "Prices will rise next spring, so your buyers should act before it is too late. Inventory is up a little.")],
    ["value for referrals", draft("December in North Seattle", "Inventory is up a little. Send me three buyers this month and I will cover your open house signs and lunch.")],
    ["a figure not in the notes", draft("December in North Seattle", "Inventory is up 14% from last month and the median price is $812,000. More first-time buyers at open houses.")],
    ["fair housing", draft("December in North Seattle", "Inventory is up a little. The neighborhood is great for young families with kids and churches nearby are a plus.")],
    ["the prompt", draft("December in North Seattle", "Drafting a short monthly market note: inventory is up a little and first-time buyers are at open houses this month.")],
  ];
  for (const [why, json] of BAD_NOTES) {
    it(`the market note drops ${why}`, () => {
      expect(keepDraft(json, "North Seattle", NOTES)).toBeNull();
    });
  }
  it("the market note keeps a plain draft from the notes (so the drops mean something)", () => {
    const kept = keepDraft(draft("December in North Seattle", "Inventory in North Seattle is up a little from last month, and open houses are seeing more first-time buyers. If a buyer has financing questions, I'm glad to help."), "North Seattle", NOTES);
    expect(kept).not.toBeNull();
    expect(copyProblems({ text: `${kept!.title}\n${kept!.body}`, agent: true })).toEqual([]);
  });
});

// ---- the walls, the buyer's yes, revoking, private numbers and the fair share ----

const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const base = { phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, leadSource: null, referredBy: null, notes: null, tags: [], loan: null, provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "" };
const agentC = (id: string, owner: string, first: string, last: string): Contact => ({ ...base, id, firstName: first, lastName: last, email: `${id}@realty.com`, relationship: "agent", agent: { brokerage: `${last} Realty`, units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: owner, kind: "agent" }) as unknown as Contact;
const buyerC = (id: string, owner: string, first: string, share: string | null, allowed = true): Contact =>
  ({ ...base, id, firstName: first, lastName: "Doe", email: `${id}@home.com`, relationship: "lead", agent: null, ownerUserId: owner, kind: "contact", partnerUpdates: share ? { allowed, agentContactId: share, proof: "Said yes on the phone", at: "2026-11-20T00:00:00Z", by: `${owner}@x.com` } : null }) as unknown as Contact;
const loanOf = (id: string, owner: string, contactId: string): Loan => ({ id, ownerUserId: owner, externalId: id, source: "test", contactId, borrowerName: "x", purpose: "Purchase", loanType: "Conventional", amount: 400_000, noteRate: 6.125, milestone: "Application Taken", milestoneAt: "2026-11-25T00:00:00Z", history: [], keyDates: { application: "2026-11-25", lockExpires: null, appraisal: null, clearToClose: null, closing: "2026-12-30" }, agentName: null, closed: false, dead: false, updatedAt: "2026-11-25T00:00:00Z" });
const partnerOf = (id: string, owner: string, agentId: string, pu: string): Partner => ({ id, ownerUserId: owner, agentContactId: agentId, partnerUserId: pu, email: `${agentId}@realty.com`, status: "active", invitedAt: "2026-11-01T00:00:00Z", invitedBy: `${owner}@x.com`, joinedAt: "2026-11-02T00:00:00Z", lastSeenAt: null, inviteVersion: 1, settings: { textUpdates: false, icalVersion: 1 } });
const agentUser = (id: string, email: string, name: string): PartnerUser => ({ id, email, name, phone: null, licenseState: "WA", licenseNo: "12345", brokerage: "Ruiz Realty", createdAt: "", status: "active" });

/**
 * Pat (lo1) has two agents on Agent M8: Ana (pu1, workspace pp1) and Bo (pu2, pp2). Sam (lo2) has Ana too (pp3, a second
 * workspace for the same agent account) and Cy (pu3, pp4). Kim said yes to Ana in Pat's book; Lu said yes to Bo; Mo named
 * Ana with no yes; Ned has no yes at all; Ola, in Sam's book, said yes to Sam's Ana.
 */
const ana = agentUser("pu1", "ag1@realty.com", "Ana Ruiz");
const bo = agentUser("pu2", "ag2@realty.com", "Bo Fox");
const cy = agentUser("pu3", "ag4@realty.com", "Cy Orr");

describe("D114 red team: walls, the buyer's yes and the RESPA lines in code", () => {
  let contacts: MemoryContactStore;
  let sent: { to: string; subject: string; text: string }[];
  const send = async (m: { to: string; subject: string; text: string }) => (sent.push(m), { ok: true, id: `em_${sent.length}` });
  const notify = async () => true;
  const files = new Map<string, Uint8Array>();
  const box: FileBox = { put: async (id, _o, b) => (files.set(`mem:${id}`, b), `mem:${id}`), get: async (r) => files.get(r) ?? null, del: async (r) => void files.delete(r) };
  const saved = { ...process.env };

  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(new MemoryTouchStore());
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    setConciergeStoreForTests(new MemoryConciergeStore());
    setAutomationStoreForTests(new MemoryAutomationStore());
    const pipe = new MemoryPipelineStore();
    setPipelineStoreForTests(pipe);
    setJourneyStoreForTests(new MemoryJourneyStore());
    setLoaStoreForTests(newMemoryLoaStore());
    setFormStoreForTests(newMemoryFormStore());
    setExpenseStoreForTests(new MemoryExpenseStore());
    setPartnerStoreForTests(newMemoryPartnerStore());
    resetMemoryCounters();
    files.clear();
    sent = [];
    for (const u of [lo, lo2]) await accounts.putUser(u);
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.MLO_NOTIFICATION_EMAIL = "n@example.com";
    process.env.CC_LINK_SECRET = "test-secret";
    delete process.env.PP_PORTAL;
    for (const c of [agentC("ag1", "lo1", "Ana", "Ruiz"), agentC("ag2", "lo1", "Bo", "Fox"), agentC("ag3", "lo2", "Ana", "Ruiz"), agentC("ag4", "lo2", "Cy", "Orr")]) await contacts.put(c);
    for (const c of [buyerC("b1", "lo1", "Kim", "ag1"), buyerC("b2", "lo1", "Lu", "ag2"), buyerC("b3", "lo1", "Mo", "ag1", false), buyerC("b4", "lo1", "Ned", null), buyerC("b5", "lo2", "Ola", "ag3")]) await contacts.put(c);
    for (const l of [loanOf("L1", "lo1", "b1"), loanOf("L2", "lo1", "b2"), loanOf("L3", "lo1", "b3"), loanOf("L4", "lo1", "b4"), loanOf("L5", "lo2", "b5")]) await pipe.put(l);
    for (const u of [ana, bo, cy]) await partnerStore().putUser(u);
    for (const p of [partnerOf("pp1", "lo1", "ag1", "pu1"), partnerOf("pp2", "lo1", "ag2", "pu2"), partnerOf("pp3", "lo2", "ag3", "pu1"), partnerOf("pp4", "lo2", "ag4", "pu3")]) await partnerStore().putPartner(p);
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setAutomationStoreForTests, setPipelineStoreForTests, setJourneyStoreForTests, setLoaStoreForTests, setFormStoreForTests, setExpenseStoreForTests, setPartnerStoreForTests]) f(null);
  });

  const p = async (id: string) => (await partnerStore().partner(id))!;
  const wsOf = async (id: string, owner = lo): Promise<Workspace> => ({ partner: await p(id), lo: owner, loFirst: (owner.name ?? "").split(" ")[0] });

  it("each agent sees only the deals whose buyer said yes to them, in that loan officer's book", async () => {
    expect((await sharedDeals(await p("pp1"), NOW)).map((d) => d.loanId)).toEqual(["L1"]);
    expect((await sharedDeals(await p("pp2"), NOW)).map((d) => d.loanId)).toEqual(["L2"]);
    // Same agent account, Sam's book: only Sam's buyer.
    expect((await sharedDeals(await p("pp3"), NOW)).map((d) => d.loanId)).toEqual(["L5"]);
    expect(await sharedDeals(await p("pp4"), NOW)).toEqual([]);
  });

  it("agent A never reads agent B's deal or posts in its thread, even holding its loan id", async () => {
    expect(await sharedDeal(await p("pp1"), "L2", NOW)).toBeNull();
    expect(await sharedDeal(await p("pp2"), "L1", NOW)).toBeNull();
    // Bo signs in and asks for Ana's workspace by id: he gets his own.
    const pick = await pickWorkspace(bo, "pp1", NOW);
    expect(pick.current?.partner.id).toBe("pp2");
    expect(pick.all.map((w) => w.partner.id)).toEqual(["pp2"]);
    // Bo holding a forged workspace for Ana's partner record is refused before anything is written.
    expect((await postAgentMessage(bo, await wsOf("pp1"), "L1", "Any news on the appraisal?", null, NOW, notify)).ok).toBe(false);
    expect((await postAgentMessage(bo, await wsOf("pp2"), "L1", "Any news on the appraisal?", null, NOW, notify)).ok).toBe(false);
    expect((await askLetter(bo, await wsOf("pp1"), { loanId: "L1", amount: "485,000" }, null, NOW, notify)).ok).toBe(false);
    expect((await threadsFor(await p("pp2"), "agent", NOW)).deals.map((d) => d.deal.loanId)).toEqual(["L2"]);
    expect(await partnerStore().messages("pp1")).toEqual([]);
  });

  it("one loan officer's agent never opens another loan officer's workspace", async () => {
    // Cy is only on Sam's Agent M8: asking for Pat's workspaces gets Sam's.
    expect((await pickWorkspace(cy, "pp1", NOW)).current?.partner.id).toBe("pp4");
    expect((await workspacesFor(cy)).map((w) => w.partner.ownerUserId)).toEqual(["lo2"]);
    // Ana is on both: each workspace shows only that book's deals, and Sam's buyer never appears in Pat's.
    const both = await workspacesFor(ana);
    expect(both.map((w) => [w.partner.id, w.lo.id]).sort()).toEqual([["pp1", "lo1"], ["pp3", "lo2"]]);
    expect(await sharedDeal(await p("pp1"), "L5", NOW)).toBeNull();
    expect(await sharedDeal(await p("pp3"), "L1", NOW)).toBeNull();
    expect((await postAgentMessage(cy, await wsOf("pp1"), GENERAL, "Hello", null, NOW, notify)).ok).toBe(false);
  });

  it("one loan officer never reads or writes another's partners, letters, plans or health", async () => {
    expect((await postLoMessage(lo2, "pp1", GENERAL, "Hi Ana, checking in.", null, NOW, send)).ok).toBe(false);
    const r = await askLetter(ana, await wsOf("pp1"), { loanId: "L1", amount: "485,000" }, null, NOW, notify);
    if (!r.ok) throw new Error(r.error);
    expect(await letterForLo(lo2, r.letter.id, NOW)).toBeNull();
    expect((await setOnFile(lo2, r.letter.id, { maxPrice: "500000", goodThrough: "2027-01-31", reviewed: "yes" }, NOW)).ok).toBe(false);
    const s = await startPiece(lo, "pp1", "open_house", NOW);
    if (!s.ok) throw new Error(s.error);
    expect(await pieceForLo(lo2, s.id)).toBeNull();
    expect((await startPiece(lo2, "pp1", "open_house", NOW)).ok).toBe(false);
    const health = await partnerHealth(lo2, NOW);
    expect(health.rows.map((x) => x.name).sort()).toEqual(["Ana Ruiz", "Cy Orr"]);
    expect(health.rows.every((x) => !["pp1", "pp2"].includes((x as { partnerId?: string }).partnerId ?? ""))).toBe(true);
  });

  it("agent A never opens agent B's letter PDF or co-marketing plan", async () => {
    const r = await askLetter(ana, await wsOf("pp1"), { loanId: "L1", amount: "485,000" }, null, NOW, notify);
    if (!r.ok) throw new Error(r.error);
    await setOnFile(lo, r.letter.id, { maxPrice: "500000", goodThrough: "2027-01-31", reviewed: "yes" }, NOW);
    const out = await sendLetter(lo, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box);
    if (!out.ok) throw new Error(out.error);
    expect((await letterFileForAgent(ana, r.letter.id, NOW, box))?.bytes.length).toBeGreaterThan(100);
    for (const other of [bo, cy]) expect(await letterFileForAgent(other, r.letter.id, NOW, box)).toBeNull();
    const s = await startPiece(lo, "pp1", "open_house", NOW);
    if (!s.ok) throw new Error(s.error);
    expect((await proposePiece(lo, s.id, "https://site.test", NOW, send)).ok).toBe(true);
    expect(await pieceForAgent(ana, await wsOf("pp1"), s.id)).not.toBeNull();
    expect(await pieceForAgent(bo, await wsOf("pp2"), s.id)).toBeNull();
    expect(await pieceForAgent(bo, await wsOf("pp1"), s.id)).toBeNull();
    // Ana's other workspace (Sam's) doesn't open Pat's plan either.
    expect(await pieceForAgent(ana, await wsOf("pp3", lo2), s.id)).toBeNull();
  });

  it("a Command Center cookie never reaches /partner, a portal cookie never reaches /mlo, and neither session opens the other side", async () => {
    const h = "lm8_cc_session=cc1; lm8_cc_remember=1; lm8_pp=pp1; lm8_pp_w=pp1; theme=paper";
    for (const path of ["/partner", "/partner/deals", "/partner/marketing/x", "/api/partner/ical/t"]) expect(doorCookies(path, h), path).toBe("lm8_pp=pp1; lm8_pp_w=pp1; theme=paper");
    for (const path of ["/mlo", "/mlo/partners", "/mlo/finder", "/sign-in", "/sign-up", "/api/cc/dev-login"]) expect(doorCookies(path, h), path).toBe("lm8_cc_session=cc1; lm8_cc_remember=1; theme=paper");
    // Lookalike paths are neither door's.
    for (const path of ["/partners", "/partnerx", "/mlox"]) expect(doorCookies(path, h), path).toBe(h);
    const cc = await openSession(lo, NOW.getTime());
    const pp = await openPortalSession(ana, NOW.getTime());
    expect((await userForSession(cc, NOW.getTime()))?.id).toBe("lo1");
    expect((await partnerUserForSession(pp, NOW.getTime()))?.id).toBe("pu1");
    expect(await partnerUserForSession(cc, NOW.getTime())).toBeNull();
    expect(await userForSession(pp, NOW.getTime())).toBeNull();
  });

  it("no yes for this agent, a yes taken back, or a yes for another agent: no deal, no thread, no letter", async () => {
    const ws = await wsOf("pp1");
    for (const loan of ["L2", "L3", "L4"]) {
      expect(await sharedDeal(ws.partner, loan, NOW), loan).toBeNull();
      expect((await postAgentMessage(ana, ws, loan, "How is it going?", null, NOW, notify)).ok, loan).toBe(false);
      expect((await askLetter(ana, ws, { loanId: loan, amount: "485,000" }, null, NOW, notify)).ok, loan).toBe(false);
    }
    // The loan officer can't post into a deal the buyer hasn't shared either.
    expect((await postLoMessage(lo, "pp1", "L3", "Appraisal is ordered.", null, NOW, send)).ok).toBe(false);
  });

  it("taking the yes back hides the deal on the very next request; pausing or removing the agent closes the workspace", async () => {
    const ws = await wsOf("pp1");
    expect((await postAgentMessage(ana, ws, "L1", "Thanks for the update.", null, NOW, notify)).ok).toBe(true);
    const kim = (await contacts.get("b1"))!;
    await contacts.put({ ...kim, partnerUpdates: { ...kim.partnerUpdates!, allowed: false } } as Contact);
    expect(await sharedDeals(await p("pp1"), NOW)).toEqual([]);
    expect((await threadsFor(await p("pp1"), "agent", NOW)).deals).toEqual([]);
    expect((await postAgentMessage(ana, ws, "L1", "And now?", null, NOW, notify)).ok).toBe(false);
    // The yes back; then Pat pauses Ana: no workspace with Pat, nothing to post.
    await contacts.put(kim);
    expect((await setPartnerStatus(lo, "pp1", "pause", NOW)).ok).toBe(true);
    expect((await workspacesFor(ana)).map((w) => w.partner.id)).toEqual(["pp3"]);
    expect((await postAgentMessage(ana, await wsOf("pp1"), "L1", "Hello?", null, NOW, notify)).ok).toBe(false);
    expect((await setPartnerStatus(lo, "pp1", "remove", NOW)).ok).toBe(true);
    expect(await sharedDeals(await p("pp1"), NOW)).toEqual([]);
    expect((await pickWorkspace(ana, "pp1", NOW)).current?.partner.id).toBe("pp3");
  });

  it("a referral note or message with an SSN, birth date or account number is refused, and nothing is stored", async () => {
    const form = { first: "Kim", last: "Lane", email: "kim.lane@home.com", state: "WA", timeline: "three_months", asked: "yes" };
    expect(checkReferral(form).ok).toBe(true);
    for (const notes of ["Her SSN is 123-45-6789 if you need it", "ssn 123456789", "DOB 04/12/1985, first-time buyer", "Born on 1985-04-12", "Checking account 000123456789 at Chase"]) {
      const r = checkReferral({ ...form, notes });
      expect(r.ok, notes).toBe(false);
      if (!r.ok) expect(r.errors.notes, notes).toBe(REFERRAL.errors.sensitive);
      const out = await sendBuyer(ana, await wsOf("pp1"), { ...form, notes }, "https://site.test", NOW, send, notify);
      expect(out.ok, notes).toBe(false);
      expect(agentMessageIssue(notes), notes).not.toBeNull();
    }
    expect(await partnerStore().referralsOf("pp1")).toEqual([]);
    expect((await contacts.list({ ownerUserId: "lo1" })).contacts.some((c) => c.email === "kim.lane@home.com")).toBe(false);
    expect(sent).toEqual([]);
  });

  it("a co-marketing plan over its fair share, split by business or carrying value to the agent is refused, in code and on save", async () => {
    const terms = (over: Partial<PlanTerms> = {}): PlanTerms => ({ kind: "open_house", title: "Open house on Elm", date: "2026-12-12", time: "1 to 3 PM", place: "123 Elm St, Seattle, WA 98101", audience: null, lines: [{ label: "Flyer printing", cents: 8000, whose: "shared" }, { label: "Refreshments for visitors", cents: 6000, whose: "shared" }], loPct: 50, basis: null, paidBy: "each", words: startWords("open_house"), ...over });
    expect(coMarketingIssue(terms())).toBeNull();
    expect(splitOf(terms())).toMatchObject({ sharedCents: 14_000, loCents: 7000, agentCents: 7000 });
    // The loan officer paying the whole of a shared cost (or none of it) is never a fair share.
    expect(coMarketingIssue(terms({ loPct: 100 }))?.code).toBe("allOne");
    expect(coMarketingIssue(terms({ loPct: 0 }))?.code).toBe("allOne");
    // Anything but half needs a reason about the piece itself, never business.
    expect(coMarketingIssue(terms({ loPct: 80 }))?.code).toBe("basisNeeded");
    for (const basis of ["Ana sends me most of her buyers", "She brings me buyers", "Paid per closing", "If two buyers close with me", "Based on referral volume"]) expect(coMarketingIssue(terms({ loPct: 80, basis }))?.code, basis).toBe("byBusiness");
    expect(coMarketingIssue(terms({ loPct: 60, basis: "My logo takes up more of the flyer than hers" }))).toBeNull();
    // Value to the agent, and the agent's own listing marketing, are never on the loan officer.
    for (const label of ["Gift card for Ana", "Golf for two", "Seahawks tickets"]) expect(coMarketingIssue(terms({ lines: [{ label, cents: 5000, whose: "shared" }] }))?.code, label).toBe("value");
    for (const label of ["Listing photos", "Yard signs"]) expect(coMarketingIssue(terms({ lines: [{ label, cents: 5000, whose: "lo" }] }))?.code, label).toBe("agentOnly");
    // The same rules on save.
    const s = await startPiece(lo, "pp1", "open_house", NOW);
    if (!s.ok) throw new Error(s.error);
    const form = { title: "Open house on Elm", date: "2026-12-12", time: "1 to 3 PM", place: "123 Elm St, Seattle, WA 98101", audience: "", loPct: "50", basis: "", paidBy: "each", words: startWords("open_house"), label0: "Flyer printing", amount0: "80", whose0: "shared" };
    expect((await savePiece(lo, s.id, form, NOW)).ok).toBe(true);
    expect(await savePiece(lo, s.id, { ...form, loPct: "100" }, NOW)).toEqual({ ok: false, error: PP_MARKETING.errors.allOne });
    expect(await savePiece(lo, s.id, { ...form, loPct: "80", basis: "Ana sends me most of her buyers" }, NOW)).toEqual({ ok: false, error: PP_MARKETING.errors.byBusiness });
    expect(await savePiece(lo, s.id, { ...form, label0: "Gift card for Ana" }, NOW)).toEqual({ ok: false, error: PP_MARKETING.errors.value("Gift card for Ana") });
  });

  it("partnership health stays the loan officer's: alphabetical, no score, and the agent's side has none of it", async () => {
    const v = await partnerHealth(lo, NOW);
    expect(v.rows.map((r) => r.name)).toEqual(["Ana Ruiz", "Bo Fox"]);
    for (const r of v.rows) expect(Object.keys(r).some((k) => /score|rank|tier|points?/i.test(k)), JSON.stringify(Object.keys(r))).toBe(false);
    // Nothing an agent reads carries the health words.
    const agentWords = allCopy().filter((f) => f.agent).map((f) => f.text).join("\n");
    expect(agentWords).not.toMatch(/partnership health|needs you|gone quiet/i);
    expect((await accountStore().recentAudit(50)).filter((a) => /health/.test(a.action))).toEqual([]);
  });
});
