import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, accountStore, type User } from "@/lib/accounts/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryContactStore, setContactStoreForTests } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryPipelineStore, setPipelineStoreForTests } from "@/lib/pipeline/store";
import { resetMloLinkOverridesForTests, setMloLinkOverrides } from "@/lib/config";
import { DESTS } from "@/app/mlo/nav";
import { floatCopy as F } from "@/lib/content/concierge-float";
import { STATUS_FIX, LIVE_FIX } from "@/lib/content/status-fixes";
import { FACT_FIX, GUIDE, INTENTS, buttonText, correctWord, factAnswer, guideAnswer, normalizeAsk, offlineAnswer, routeFor, visibleGuide, type Route } from "./guide";
import { FOCUS_TARGETS } from "./focus";
import { QUESTION_BANK } from "./question-bank";
import { bankRoute } from "./question-bank.test";
import { floatPageOf } from "./pages";
import { askFloat, decideAsk, evalAsk, type PolishCall } from "./service";
import { maskMiss, missesFor, newMemoryMissStore, recordMiss, setMissStoreForTests, MISS_KEEP_DAYS } from "./misses";

/** D100: the Concierge's robustness, item by item. */
const LO = visibleGuide({ admin: false, signedIn: true });
const OWNER = visibleGuide({ admin: true, owner: true, signedIn: true });
const ROOT = process.cwd();
const NOW = new Date("2026-12-01T18:00:00Z");
const user = (id: string, role: User["role"] = "lo", extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `Pat ${id}`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1");
const owner = user("own1", "owner");
const stand = (json: object): PolishCall => vi.fn<PolishCall>(async () => ({ json: JSON.stringify(json), stop: "end_turn" }));
const saved = { ...process.env };

beforeEach(async () => {
  setContactStoreForTests(new MemoryContactStore());
  setTouchStoreForTests(new MemoryTouchStore());
  setAccountStoreForTests(new MemoryAccountStore());
  setConciergeStoreForTests(new MemoryConciergeStore());
  setPipelineStoreForTests(new MemoryPipelineStore());
  setMissStoreForTests(newMemoryMissStore());
  resetMloLinkOverridesForTests();
  for (const k of Object.keys(process.env)) if (k.startsWith("TWILIO_") || k === "CC_ANTHROPIC_API_KEY" || k === "ANTHROPIC_API_KEY" || k === "CC_CONCIERGE_FLOAT" || k === "DATABASE_URL" || k === "POSTGRES_URL") delete process.env[k];
  await accountStore().putUser(lo);
  await accountStore().putUser(owner);
});
afterEach(() => {
  process.env = { ...saved };
  for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setPipelineStoreForTests, setMissStoreForTests]) f(null);
  resetMloLinkOverridesForTests();
});

// ---- 1. Coverage: every page has a guide entry, every link and anchor exists ----

const pageDir = (path: string) => join(ROOT, "app", ...path.replace(/^\//, "").split("/").filter(Boolean));
const sourcesUnder = (dir: string): string => {
  if (!existsSync(dir)) return "";
  return readdirSync(dir).map((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? "" : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? readFileSync(p, "utf8") : "";
  }).join("\n");
};
/** The page exists, and its #anchor is in its own sources (an id, or the string an inline edit uses). */
function linkProblem(href: string): string | null {
  const [pathq, anchor] = href.split("#");
  const path = pathq.split("?")[0];
  const dir = pageDir(path);
  if (!existsSync(join(dir, "page.tsx"))) return `${href}: no page`;
  if (!anchor) return null;
  const src = sourcesUnder(dir);
  return src.includes(`id="${anchor}"`) || src.includes(`"${anchor}"`) ? null : `${href}: no #${anchor} on the page`;
}

describe("D100 coverage: no page or setting can be forgotten", () => {
  it("every nav.ts destination has a Concierge guide entry", () => {
    for (const d of DESTS.filter((x) => x.key !== "rates")) expect(GUIDE.some((g) => g.key === d.key), d.key).toBe(true);
  });

  it("every guide, intent, fact and fix link points at a real page and a real #anchor", () => {
    const hrefs = [...GUIDE.map((g) => g.href), ...INTENTS.flatMap((i) => (i.href ? [i.href] : [])), ...Object.values(FACT_FIX).map((f) => f.href), ...Object.values(STATUS_FIX).flatMap((v) => ("href" in v ? [v.href as string] : Object.values(v).flatMap((x) => (typeof x === "object" && x && "href" in x ? [(x as { href: string }).href] : [])))), ...Object.values(LIVE_FIX).flatMap((x) => (x.href ? [x.href] : []))];
    const bad = [...new Set(hrefs)].map(linkProblem).filter(Boolean);
    expect(bad).toEqual([]);
  });

  it("every nav.ts destination is reached by at least two phrasings in the bank", () => {
    const hits = new Map<string, number>();
    for (const r of QUESTION_BANK) {
      if (r.dest === "unsure") continue;
      const a = guideAnswer(r.q, floatPageOf("/mlo/welcome"), r.admin ? OWNER : LO, null);
      if (a.matched) hits.set(a.route.key, (hits.get(a.route.key) ?? 0) + 1);
    }
    const thin = DESTS.filter((d) => d.key !== "rates" && (hits.get(d.key) ?? 0) < 2).map((d) => `${d.key}: ${hits.get(d.key) ?? 0}`);
    expect(thin).toEqual([]);
  });

  it("every ?focus= target has what its selectors look for on its page", () => {
    const need: Record<string, string> = { "booking-link": '"booking-link"', "application-link": '"application-link"', phone: '"phone"', saved: 'id="details"', signature: "sig-paste", email: "/api/cc/mail/start", texting: 'name="legalName"', timezone: 'name="timeZone"', alerts: 'name="leadAlert"', "face-id": 'id="face-id"', "phone-code": 'id="setup"', "pb-brainstorm": 'id="pb-brainstorm-input"' };
    for (const [k, t] of Object.entries(FOCUS_TARGETS)) {
      expect(need[k], `no check for ${k}`).toBeTruthy();
      const src = sourcesUnder(pageDir(t.page));
      expect(src.includes(need[k]), `${k} on ${t.page}`).toBe(true);
    }
    // The main settings land in their box.
    for (const id of ["booking", "application", "phone", "signature", "email", "textsetup", "timezone", "alerts", "faceid"]) expect(INTENTS.find((i) => i.id === id)?.href, id).toMatch(/[?&]focus=/);
  });
});

// ---- 2. Synonyms and typos ----

describe("D100 synonyms and typos", () => {
  it("corrects a keyword one edit off (two from eight letters), never a word it knows", () => {
    expect(correctWord("calandly")).toBe("calendly");
    expect(correctWord("outlok")).toBe("outlook");
    expect(correctWord("signiture")).toBe("signature");
    expect(correctWord("imprt")).toBe("import");
    expect(correctWord("templats")).toMatch(/^templates?$/);
    for (const w of ["email", "where", "texts", "calls", "leads", "phone", "agents", "about"]) expect(correctWord(w), w).toBe(w);
    expect(correctWord("zzzzzz")).toBe("zzzzzz");
  });
  it("rewrites synonyms to the words the intents know", () => {
    expect(normalizeAsk("connect office 365")).toMatch(/outlook/);
    expect(normalizeAsk("add my cal link")).toMatch(/booking link/);
    expect(normalizeAsk("my app link")).toMatch(/application link/);
    expect(normalizeAsk("turn on sms")).toMatch(/texting/);
    for (const [q, href] of [["connect office 365", "/mlo/email"], ["add my cal link", "/mlo/welcome#booking-link"], ["turn on sms", "/mlo/text-setup"], ["add my app link", "/mlo/welcome#application-link"]] as const) expect(bankRoute(q)).toBe(href);
  });
});

// ---- 3. Live facts ----

describe("D100 live setup facts", () => {
  const base = routeFor("is my booking link set?", null, LO).route;
  it("answers a status question from the facts, with Fix it here to the exact box when it isn't set", () => {
    const no = factAnswer("booking", { booking: false }, base)!;
    expect(no.set).toBe(false);
    expect(no.line).toBe("No: your booking link isn't set yet.");
    expect(no.route.href).toBe("/mlo/welcome?focus=booking-link#booking-link");
    expect(buttonText(no.route)).toBe("Fix it here: Your details");
    const yes = factAnswer("booking", { booking: true }, base)!;
    expect(yes.line).toMatch(/^Yes/);
    expect(buttonText(yes.route)).toBe("Open Your details");
    expect(factAnswer("booking", {}, base)).toBeNull();
    expect(factAnswer("campaigns", { booking: false }, base)).toBeNull();
  });

  it("the ask box: \"is my booking link set?\" from the real record, no model", async () => {
    const call = stand({ member: "chief", dest: "import", confidence: 1, answer: "Import." });
    const a = await askFloat(lo, "is my booking link set?", "/mlo/welcome", { now: NOW, call });
    expect(call).not.toHaveBeenCalled();
    expect(a).toMatchObject({ ok: true, by: "fact" });
    if (!a.ok) return;
    const set = /^https:/.test((await import("@/lib/config")).mloById("mlo-001")!.calendly);
    expect(a.lines[0]).toBe(set ? "Yes: your booking link is set." : `No: your booking link isn't set yet. ${F.ask.factWhere}`);
    if (!set) expect(a.handoff).toMatchObject({ href: "/mlo/welcome?focus=booking-link#booking-link", cta: "Fix it here: Your details" });
    // Saved in Command Center: now it's set.
    setMloLinkOverrides([["mlo-001", { calendly: "https://calendly.com/x" }]]);
    const b = await askFloat(lo, "is my booking link set?", "/mlo/welcome", { now: NOW, call: null });
    expect(b).toMatchObject({ ok: true, by: "fact", lines: ["Yes: your booking link is set.", expect.any(String)] });
  });

  it("puts the fact in a how-to answer too: \"Your booking link isn't set yet. Here's where, and I can open it for you.\"", async () => {
    setMloLinkOverrides([]);
    const { view } = await decideAsk({ q: "How do I add my booking link?", ref: floatPageOf("/mlo/welcome"), entries: LO, ctx: null, facts: { booking: false }, call: null });
    expect(view.lines[0]).toBe("Your booking link isn't set yet. Here's where, and I can open it for you.");
    expect(view.handoff).toMatchObject({ cta: "Fix it here: Your details", href: "/mlo/welcome?focus=booking-link#booking-link" });
    const t = await decideAsk({ q: "is texting on?", ref: floatPageOf("/mlo"), entries: LO, ctx: null, facts: { texting: false }, call: null });
    expect(t.view).toMatchObject({ by: "fact", lines: [`No: texting isn't on for your company yet. ${F.ask.factWhere}`, expect.any(String)], handoff: { href: "/mlo/text-setup?focus=texting" } });
    const e = await decideAsk({ q: "is my email connected?", ref: floatPageOf("/mlo"), entries: LO, ctx: null, facts: { mailbox: true }, call: null });
    expect(e.view.lines[0]).toBe("Yes: your own email is connected.");
  });
});

// ---- 4. One exact button ----

describe("D100 one exact button", () => {
  it("every sure answer in the bank has one button whose words name its place", () => {
    for (const r of QUESTION_BANK.filter((x) => x.dest !== "unsure")) {
      const a = guideAnswer(r.q, floatPageOf("/mlo/welcome"), r.admin ? OWNER : LO);
      if (!a.matched) continue;
      const t = buttonText(a.route);
      expect(t, r.q).toMatch(/^(Open|Fix it here:) \S/);
      expect(t, r.q).not.toBe("Open");
      if (a.route.href.startsWith("/mlo/welcome#") || a.route.href.startsWith("/mlo/welcome?")) expect(t, r.q).toBe(a.route.key === "welcome" && /focus=|#details/.test(a.route.href) ? "Open Your details" : t);
    }
    expect(buttonText(routeFor("How do I add my booking link?", null, LO).route)).toBe("Open Your details");
    expect(buttonText(routeFor("edit my email signature", null, LO).route)).toBe("Open Email signature");
  });
});

// ---- 5. Not sure ----

describe("D100 honest when unsure", () => {
  it("says \"I'm not sure which you mean\" and shows 2–3 closest places, no single button", async () => {
    const a = await askFloat(lo, "how do I change it", "/mlo/welcome", { now: NOW, call: null });
    expect(a).toMatchObject({ ok: true, by: "guide", handoff: null, dest: "unsure" });
    if (!a.ok) return;
    expect(a.lines[0]).toMatch(/^I'm not sure which you mean/);
    expect(a.options!.length).toBeGreaterThanOrEqual(2);
    expect(a.options!.length).toBeLessThanOrEqual(3);
    for (const o of a.options!) expect(o.label).toMatch(/^Open \S/);
  });
});

// ---- 6. Follow-ups ----

describe("D100 follow-ups keep the topic, in memory only", () => {
  it("\"and my application link?\" after the booking question, and \"and the phone?\" after a status question", () => {
    const first = routeFor("is my booking link set?", null, LO);
    expect(first.status).toBe(true);
    const ctx = { intent: first.intent!, status: first.status };
    const next = routeFor("and the phone?", null, LO, ctx);
    expect(next).toMatchObject({ confident: true, status: true, followUp: true });
    expect(next.route.href).toBe("/mlo/welcome?focus=phone#phone");
    // Without the earlier question, "and the phone?" is too vague to place.
    expect(routeFor("and the phone?", null, LO).confident).toBe(false);
  });
  it("the server checks the context against the known topics and drops anything else", async () => {
    const a = await askFloat(lo, "and the phone?", "/mlo/welcome", { now: NOW, call: null, context: { intent: "<script>", status: true } });
    expect(a).toMatchObject({ ok: true, dest: "unsure" });
    const b = await askFloat(lo, "and the phone?", "/mlo/welcome", { now: NOW, call: null, context: { intent: "booking", status: false } });
    expect(b).toMatchObject({ ok: true, handoff: { href: "/mlo/welcome?focus=phone#phone" } });
  });
  it("the panel keeps it in React state only (no storage)", () => {
    const src = readFileSync(join(ROOT, "app/mlo/ConciergePanel.tsx"), "utf8");
    expect(src).toMatch(/useState<AskContext \| null>/);
    expect(src).not.toMatch(/localStorage|sessionStorage/);
  });
});

// ---- 7. The AI path, safely ----

describe("D100 the model picks only from the allowed list, with a confidence", () => {
  const ref = floatPageOf("/mlo/welcome");
  it("rules win when they're sure: an answer naming somewhere else is dropped", async () => {
    const r = await decideAsk({ q: "How do I add my booking link?", ref, entries: LO, ctx: null, facts: null, call: stand({ member: "chief", dest: "import", confidence: 0.99, answer: "Open Import." }) });
    expect(r.view).toMatchObject({ by: "guide", handoff: { href: "/mlo/welcome?focus=booking-link#booking-link" } });
    expect(r.ai).toMatchObject({ dest: "import", confidence: 0.99 });
  });
  it("rules unsure + a sure model: the model's place (from the allowed list)", async () => {
    const r = await decideAsk({ q: "my thing at the bottom of emails looks off", ref, entries: LO, ctx: null, facts: null, call: stand({ member: "concierge", dest: "signature", confidence: 0.9, answer: "That's your email signature; open it and press Edit." }) });
    expect(r.view).toMatchObject({ by: "ai", dest: "signature", handoff: { href: "/mlo/signature", cta: "Open Email signature" } });
  });
  it("rules unsure + an unsure model: the not-sure path", async () => {
    const r = await decideAsk({ q: "my thing at the bottom of emails looks off", ref, entries: LO, ctx: null, facts: null, call: stand({ member: "concierge", dest: "signature", confidence: 0.4, answer: "Maybe your signature." }) });
    expect(r.view).toMatchObject({ by: "guide", dest: "unsure", handoff: null });
  });
  it("a place outside the allowed list, a made-up member or no confidence is thrown out", async () => {
    for (const json of [{ member: "concierge", dest: "pricing", confidence: 0.95, answer: "Pricing." }, { member: "intern", dest: "signature", confidence: 0.95, answer: "x" }, { member: "concierge", dest: "signature", answer: "x" }, { member: "concierge", dest: "signature", confidence: 7, answer: "x" }]) {
      const r = await decideAsk({ q: "my thing at the bottom of emails looks off", ref, entries: LO, ctx: null, facts: null, call: stand(json) });
      expect(r.view.by, JSON.stringify(json)).toBe("guide");
    }
  });
  it("a sure model answer that breaks the guard (a rate, a promise, a number not given) is dropped", async () => {
    const r = await decideAsk({ q: "my thing at the bottom of emails looks off", ref, entries: LO, ctx: null, facts: null, call: stand({ member: "concierge", dest: "signature", confidence: 0.95, answer: "Fix it and you'll close 5 more loans at 6.5%." }) });
    expect(r.view.by).toBe("guide");
  });
  it("the eval returns only the destination, the member and a confidence (synthetic empty book)", async () => {
    const r = await evalAsk("How do I add my booking link?", "/mlo/welcome", null);
    expect(r).toEqual({ dest: "welcome", href: "/mlo/welcome?focus=booking-link#booking-link", member: "concierge", confidence: 1, by: "guide" });
    const u = await evalAsk("change it", "/mlo", stand({ member: "chief", dest: "home", confidence: 0.3, answer: "Home." }));
    expect(u).toMatchObject({ dest: "unsure", confidence: 0 });
    expect(Object.keys(r).sort()).toEqual(["by", "confidence", "dest", "href", "member"]);
  });
});

// ---- 8. "Not quite right" ----

describe("D100 Not quite right: masked, capped, 90 days, owner only", () => {
  it("masks SSNs, birth dates, account numbers, emails, phones and names, and caps at 200 characters", () => {
    const m = maskMiss("Why can't I text Priya Patel at 206-555-0142 or priya@example.com? SSN 123-45-6789, born 04/12/1980, acct 12345678901");
    for (const bad of ["Priya", "Patel", "206-555-0142", "priya@example.com", "123-45-6789", "04/12/1980", "12345678901"]) expect(m, bad).not.toContain(bad);
    expect(m).toMatch(/^Why can't I text \[name\] \[name\]/);
    expect(maskMiss("How do I add my Calendly link in Outlook?")).toBe("How do I add my Calendly link in Outlook?");
    expect(maskMiss("x".repeat(500)).length).toBe(200);
  });
  it("keeps the page, the destination and how, never who; only the owner reads them; 90 days", async () => {
    expect(await recordMiss(lo, { question: "where's my calendly", path: "/mlo/welcome", dest: "welcome", by: "guide" }, NOW)).toEqual({ ok: true });
    await recordMiss(lo, { question: "zzqx", path: "/mlo/contacts/c_123", dest: "<b>", by: "nope" }, NOW);
    const old = new Date(NOW.getTime() - (MISS_KEEP_DAYS + 1) * 86_400_000);
    await recordMiss(lo, { question: "an old one", path: "/mlo", dest: "home", by: "ai" }, old);
    expect(await missesFor(lo, NOW)).toBeNull();
    // A team lead can open /mlo/pilot, but never this list (the masked questions or their counts).
    expect(await missesFor(user("lead1", "team_lead"), NOW)).toBeNull();
    expect(await missesFor(user("own2", "owner", { status: "disabled" }), NOW)).toBeNull();
    const list = (await missesFor(owner, NOW))!;
    expect(list.rows.map((r) => r.question)).toEqual(["where's my calendly", "zzqx"]);
    expect(list.rows[0]).toMatchObject({ page: "other", dest: "welcome", by: "guide" });
    expect(list.rows[1]).toMatchObject({ page: "contact", dest: "other", by: "guide" });
    expect(JSON.stringify(list)).not.toMatch(/lo1|@x\.com/);
  });
});

it("D100 the Pilot page renders the list only from missesFor (owner only, checked on the server)", () => {
  const src = readFileSync(join(ROOT, "app/mlo/pilot/page.tsx"), "utf8");
  expect(src).toMatch(/missesFor\(me\)/);
  expect(src).toMatch(/\{misses \? \(\s*<section className="mlo-section" id="concierge-misses">/);
  // Nothing else reads the store.
  const readers = ["app/mlo/float-actions.ts", "app/mlo/pilot-actions.ts"].map((f) => readFileSync(join(ROOT, f), "utf8"));
  for (const r of readers) expect(r).not.toMatch(/missStore\(\)|missesFor|\.list\(/);
});

// ---- 9. Failing gracefully ----

describe("D100 failing gracefully", () => {
  it("the panel's own answer: \"I couldn't answer just now\" plus the guide's keyword match", () => {
    const a = offlineAnswer("How do I add my booking link?", "/mlo/welcome");
    expect(a).toMatchObject({ ok: true, by: "offline", dest: "welcome", handoff: { href: "/mlo/welcome?focus=booking-link#booking-link", cta: "Open Your details" } });
    expect(a.lines[0]).toBe(F.ask.failed);
    const u = offlineAnswer("zzqx", "/mlo");
    expect(u.lines.slice(0, 2)).toEqual([F.ask.failed, F.ask.noMatch]);
    expect(u.options!.length).toBeGreaterThanOrEqual(2);
  });
  it("the panel races the server call against a timeout and falls back, never a blank panel", () => {
    const src = readFileSync(join(ROOT, "app/mlo/ConciergePanel.tsx"), "utf8");
    expect(src).toMatch(/Promise\.race\(\[askFloatAction\(t, path, ctx\)\.catch\(\(\) => null\), timeout\]\)/);
    expect(src).toMatch(/offlineAnswer\(t, path, ctx\)/);
    expect(src).not.toMatch(/spinner/i);
  });
});

// ---- The eval route ----

describe("D100 the eval route", () => {
  it("refuses without the token, and the token is never in code", async () => {
    const { POST } = await import("@/app/api/cc/concierge-eval/route");
    const req = (h: Record<string, string>) => new Request("http://x/api/cc/concierge-eval", { method: "POST", headers: { "Content-Type": "application/json", ...h }, body: JSON.stringify({ question: "How do I add my booking link?" }) });
    delete process.env.CONCIERGE_EVAL_TOKEN;
    expect((await POST(req({ "x-concierge-eval-token": "anything" }))).status).toBe(404);
    process.env.CONCIERGE_EVAL_TOKEN = "test-only-value";
    expect((await POST(req({}))).status).toBe(404);
    expect((await POST(req({ "x-concierge-eval-token": "wrong" }))).status).toBe(404);
    const ok = await POST(req({ "x-concierge-eval-token": "test-only-value" }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, ai: false, dest: "welcome", member: "concierge" });
    const src = readFileSync(join(ROOT, "app/api/cc/concierge-eval/route.ts"), "utf8") + readFileSync(join(ROOT, "tests/concierge-eval-remote.spec.ts"), "utf8");
    expect(src).not.toMatch(/CONCIERGE_EVAL_TOKEN\s*=\s*["'`][^<"'`]/);
  });
});

// Keeps the Route type in use for the helpers above.
export type _R = Route;
