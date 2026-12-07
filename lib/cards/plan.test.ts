import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryContactStore, setContactStoreForTests } from "@/lib/contacts/store";
import { importBatch } from "@/lib/contacts/service";
import { MemoryListStore, setListStoreForTests } from "@/lib/contacts/lists";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryAutomationStore, setAutomationStoreForTests } from "@/lib/automations/store";
import { CARD_STARTERS } from "./library";
import { cardStore, newMemoryCardStore, setCardStoreForTests } from "./store";
import { cancelCards, connectThanks, refreshPrice, sendCards } from "./service";
import { setCardsFetchForTests } from "./thanks";
import { assembleCards, cardDigestLine, orderBuyLine, runCardAutopilot, saveCardSettings, waitingForYou } from "./plan";
import { autoDecision, buyLine, consentCovers, consentText, defaultCardSettings, monthSpent, occasionFor, parseCardAsk, pickDesign, seasonKey, seasonOn, wordsApproved, type CardSettings } from "./autopilot";

const NOW = new Date("2026-12-07T17:00:00Z"); // 9 AM Pacific, in the holiday window
const me: User = { id: "lo1", email: "lo1@x.com", name: "Pat", role: "lo", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
const helper: User = { ...me, id: "as1", email: "as1@x.com", role: "assistant" };
const base = { phone2: null, tags: [], notes: null, loan: null, agent: null, attestedOptIns: [] as ("text" | "call" | "email")[], relationship: "past_client" };
const rec = (first: string, extra: Record<string, unknown> = {}) => ({ ...base, firstName: first, lastName: "Lee", email: `${first.toLowerCase()}@example.com`, phone: null, street: "12 Elm St", city: "Bellevue", state: "WA", zip: "98004", ...extra });
const LISTS = [{ id: "d-past", name: "Past clients" }, { id: "d-agents", name: "Agents" }, { id: "l1", name: "Eastside agents" }];

type Call = { url: string; method: string; body: string };
function fake(cents = 236, over: { send?: () => Response; cancel?: () => Response } = {}) {
  const calls: Call[] = [];
  setCardsFetchForTests((async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: String(init?.method ?? "GET"), body: String(init?.body ?? "") });
    const j = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s });
    if (url.endsWith("/oauth/token")) return j(200, { access_token: "ta1", refresh_token: "tr1", expires_in: 3600 });
    if (url.includes("/image-templates/")) return j(200, { data: [{ id: 5, name: "Thank you", image: "https://cdn.example.com/thanks.png" }, { id: 9, name: "Holiday lights", image: "https://cdn.example.com/lights.png" }] });
    if (url.includes("/handwriting-styles")) return j(200, { data: [{ handwriting_style_id: 4, name: "Jeremy", sample: "" }] });
    if (url.includes("/estimate/")) return j(200, { data: { total_cost_in_cents: cents, current_balance_in_cents: 50_000, covered_by_balance: true, test_mode: false, total_recipients: 2 } });
    if (url.includes("/send/")) return over.send?.() ?? j(200, { id: 777, status: "reviewing" });
    if (url.includes("/cancel")) return over.cancel?.() ?? j(200, { order: { status: "Cancelled" } });
    return j(404, {});
  }) as typeof fetch);
  return calls;
}
const sends = (calls: Call[]) => calls.filter((c) => c.url.includes("/send/"));

describe("D118 the rules (pure)", () => {
  it("reads the owner's sentence: holidays, the agent list, a notecard", () => {
    expect(parseCardAsk("mail holiday season cards to this real estate agent list", LISTS, "12-07")).toEqual({ occasion: "holidays", listId: "d-agents", kind: "notecard", size: null });
    expect(parseCardAsk("send thanksgiving postcards to my past clients", LISTS, "11-03")).toMatchObject({ occasion: "thanksgiving", listId: "d-past", kind: "postcard", size: "4x6" });
    expect(parseCardAsk("big new year postcards 6x9 for my Eastside agents", LISTS, "12-28")).toMatchObject({ occasion: "new-year", listId: "l1", size: "6x9" });
    // A saved list named in the words wins over the word "agents"; no list named means "pick who", never a guess.
    expect(parseCardAsk("mail cards to Eastside agents", LISTS, "12-07").listId).toBe("l1");
    expect(parseCardAsk("mail some cards out", LISTS, "12-07")).toMatchObject({ occasion: "holidays", listId: null });
    expect(parseCardAsk("send christmas cards to my clients", LISTS, "12-07").occasion).toBe("holidays");
    expect(occasionFor("06-01")).toBeNull();
    expect(seasonOn("12-07")).toBe("holidays");
    expect(seasonOn("12-15")).toBeNull();
    expect(seasonKey("new-year", "12-28", 2026)).toBe("new-year:2027");
    expect(seasonKey("new-year", "01-03", 2027)).toBe("new-year:2027");
  });

  it("Full-auto sends only inside the agreed limits, with approved words and no gift", () => {
    const s: CardSettings = { ...defaultCardSettings("lo1"), mode: "auto", perOrderCents: 30_000, monthlyCents: 50_000 };
    const ok = { estimateCents: 22_848, wordsApproved: true, gift: false, monthSpentCents: 0, testMode: false };
    expect(autoDecision(s, ok)).toMatchObject({ go: false, reason: expect.stringMatching(/agreement/) });
    const agreed = { ...s, consent: { version: "cards-auto-2026-12", text: consentText(30_000, 50_000), at: NOW.toISOString(), perOrderCents: 30_000, monthlyCents: 50_000 } };
    expect(consentCovers(agreed)).toBe(true);
    expect(autoDecision(agreed, ok)).toEqual({ go: true });
    expect(autoDecision(agreed, { ...ok, estimateCents: 30_001 })).toMatchObject({ go: false, reason: expect.stringMatching(/over your \$300 limit per order/) });
    expect(autoDecision(agreed, { ...ok, monthSpentCents: 30_000 })).toMatchObject({ go: false, reason: expect.stringMatching(/monthly limit/) });
    expect(autoDecision(agreed, { ...ok, wordsApproved: false })).toMatchObject({ go: false, reason: expect.stringMatching(/new/) });
    expect(autoDecision(agreed, { ...ok, gift: true })).toMatchObject({ go: false, reason: expect.stringMatching(/gift/) });
    expect(autoDecision(agreed, { ...ok, estimateCents: 0 })).toMatchObject({ go: false });
    // A limit changed after agreeing: back to asking.
    expect(autoDecision({ ...agreed, perOrderCents: 40_000 }, ok)).toMatchObject({ go: false, reason: expect.stringMatching(/agree/) });
    expect(autoDecision({ ...agreed, mode: "approve" }, ok)).toMatchObject({ go: false, reason: expect.stringMatching(/review/) });
    expect(consentText(30_000, 50_000)).toMatch(/\$300 or less.*\$500 or less.*Stop/);
  });

  it("approved words, the one line under the hold, the month's spend and the design", () => {
    expect(wordsApproved(`${CARD_STARTERS[0].message}\n`, CARD_STARTERS.map((s) => s.message), [])).toBe(true);
    expect(wordsApproved("Hi {first}, my own new words here.", CARD_STARTERS.map((s) => s.message), [])).toBe(false);
    expect(wordsApproved("Hi {first}, my own new words here.", [], ["Hi {first}, my own new words here."])).toBe(true);
    expect(buyLine(112, "notecard", null, "holidays", 22_848)).toBe("Buy 112 holiday notecards · $228.48 · charged to your Thanks.io");
    expect(buyLine(1, "postcard", "6x9", null, 118)).toBe("Buy 1 6x9 postcard · $1.18 · charged to your Thanks.io");
    const orders = [
      { status: "sent", sentAt: "2026-12-02T18:00:00Z", estimateCents: 10_000 },
      { status: "cancelled", sentAt: "2026-12-03T18:00:00Z", estimateCents: 9_000 },
      { status: "sent", sentAt: "2026-11-30T18:00:00Z", estimateCents: 7_000 },
      { status: "draft", sentAt: null, estimateCents: 5_000 },
    ];
    expect(monthSpent(orders, NOW)).toBe(10_000);
    expect(pickDesign([{ name: "Thank you" }, { name: "Holiday lights" }], "holidays")).toEqual({ design: { name: "Holiday lights" }, fits: true });
    expect(pickDesign([{ name: "Thank you" }], "holidays")).toEqual({ design: { name: "Thank you" }, fits: false });
    expect(pickDesign([], "holidays")).toBeNull();
  });
});

describe("D118 one sentence → cards mailed (service)", () => {
  const saved = { ...process.env };
  const mails: { to: string; subject: string; text: string }[] = [];
  const mail = async (m: { to: string; subject: string; text: string }) => void mails.push(m) ?? true;
  beforeEach(async () => {
    process.env.THANKSIO_CLIENT_ID = "cid";
    process.env.THANKSIO_CLIENT_SECRET = "csecret";
    process.env.CC_LINK_SECRET = "test-secret";
    mails.length = 0;
    setContactStoreForTests(new MemoryContactStore());
    setListStoreForTests(new MemoryListStore());
    setAccountStoreForTests(new MemoryAccountStore());
    setAutomationStoreForTests(new MemoryAutomationStore());
    setCardStoreForTests(newMemoryCardStore());
    await importBatch(me, "contacts", [rec("Ann"), rec("Bo"), rec("Cy", { street: null }), rec("Di", { noMail: true })], "a.csv", "personal", NOW);
    fake();
    expect(await connectThanks(me, "code", "https://cc.example.com", NOW)).toEqual({ ok: true });
  });
  afterEach(() => {
    process.env = { ...saved };
    setCardsFetchForTests(null);
    for (const f of [setContactStoreForTests, setListStoreForTests, setAccountStoreForTests, setAutomationStoreForTests, setCardStoreForTests]) f(null);
  });

  it("Ask me first (the default): M8 puts it together and waits; nothing is bought", async () => {
    const calls = fake(236);
    const r = await assembleCards(me, { occasion: "holidays", listId: "d-past", card: "notecard", ask: "mail holiday cards to my past clients" }, NOW);
    expect(r).toMatchObject({ ok: true, sent: false });
    if (!r.ok) return;
    expect(r.order.status).toBe("draft");
    expect(r.order.contactIds).toHaveLength(2);
    expect(r.order.imageTemplateId).toBe(9); // "Holiday lights" fits the occasion
    expect(r.order.message).toBe(CARD_STARTERS.find((s) => s.id === "holidays")!.message);
    expect(r.order.finalMessage).toMatch(/NMLS #.*Equal Housing Opportunity/s);
    expect(r.order.plan).toMatchObject({ occasion: "holidays", listId: "d-past", auto: "review", reason: "", ask: "mail holiday cards to my past clients", designFits: true });
    expect(r.order.skipped.map((s) => s.reason).sort()).toEqual(["asked for no cards by mail", "no full mailing address"]);
    expect(sends(calls)).toHaveLength(0);
    // No gift cards or email lookup in what goes to Thanks.io.
    const est = calls.find((c) => c.url.includes("/estimate/"))!;
    expect(JSON.parse(est.body)).toMatchObject({ email_lookup: false });
    expect(est.body).not.toMatch(/gift/i);
    expect(orderBuyLine(r.order)).toBe("Buy 2 holiday notecards · $2.36 · charged to your Thanks.io");
    expect((await waitingForYou(me, NOW)).map((o) => o.id)).toEqual([r.order.id]);
    expect(await cardDigestLine(me, NOW)).toMatch(/^Your holiday cards are ready to review: 2 cards, \$2\.36\. .*\/mlo\/cards\?d=/);
    // The loan officer's hold buys it (once).
    expect(await sendCards(me, r.order.id, NOW)).toMatchObject({ ok: true, count: 2 });
    expect((await cardStore().order(r.order.id))).toMatchObject({ status: "sent", sentBy: "you", orderId: 777 });
    expect(sends(calls)).toHaveLength(1);
  });

  it("refuses gifts and assistants, and never mails agents from a data vendor's file", async () => {
    expect(await assembleCards(me, { occasion: "holidays", listId: "d-agents", card: "notecard", ask: "mail holiday cards with a $25 gift card to my agents" }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/gift/) });
    expect(await assembleCards(helper, { occasion: "holidays", listId: "d-past", card: "notecard" }, NOW)).toMatchObject({ ok: false });
    await importBatch(me, "agents", [rec("Rex", { relationship: "agent" })], "retr.csv", "unknown", NOW);
    await importBatch(me, "agents", [rec("Ava", { relationship: "agent" })], "my-agents.csv", "personal", NOW);
    const r = await assembleCards(me, { occasion: "holidays", listId: "d-agents", card: "notecard" }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.order.contactIds).toHaveLength(1);
    expect(r.order.skipped).toEqual([expect.objectContaining({ name: "Rex Lee", reason: expect.stringMatching(/data vendor/) })]);
  });

  it("Full-auto inside the limits sends once, emails Stop, and Stop takes it back", async () => {
    expect(await saveCardSettings(me, { mode: "auto", perOrderDollars: 300, monthlyDollars: 500, listId: "d-past", card: "notecard", agree: false }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/tick the agreement/) });
    const s = await saveCardSettings(me, { mode: "auto", perOrderDollars: 300, monthlyDollars: 500, listId: "d-past", card: "notecard", agree: true }, NOW);
    expect(s).toMatchObject({ ok: true, settings: { mode: "auto", consent: { perOrderCents: 30_000, monthlyCents: 50_000, text: consentText(30_000, 50_000) } } });
    const calls = fake(236);
    expect(await runCardAutopilot(me, NOW, mail)).toBe("sent");
    expect(sends(calls)).toHaveLength(1);
    const o = (await cardStore().ordersFor(me.id))[0];
    expect(o).toMatchObject({ status: "sent", sentBy: "auto", plan: { season: "holidays:2026", auto: "sent" } });
    expect(mails).toEqual([expect.objectContaining({ to: "lo1@x.com", subject: "2 holiday cards went to Thanks.io", text: expect.stringMatching(/Stop them .*\/mlo\/cards\?d=/s) })]);
    expect(mails[0].text).not.toMatch(/Ann|Bo Lee/);
    // Once per season, even if the morning run goes twice.
    expect(await runCardAutopilot(me, NOW, mail)).toBe("claimed");
    expect(sends(calls)).toHaveLength(1);
    // Stop.
    expect(await cancelCards(me, o.id, NOW)).toEqual({ ok: true });
    expect(calls.find((c) => c.url.endsWith("/orders/777/cancel"))?.method).toBe("PUT");
    expect(await cardStore().order(o.id)).toMatchObject({ status: "cancelled" });
  });

  it("Full-auto over the limit, or with a changed limit, waits for review instead", async () => {
    await saveCardSettings(me, { mode: "auto", perOrderDollars: 2, monthlyDollars: 500, listId: "d-past", card: "notecard", agree: true }, NOW);
    const calls = fake(236);
    expect(await runCardAutopilot(me, NOW, mail)).toBe("review");
    expect(sends(calls)).toHaveLength(0);
    const o = (await cardStore().ordersFor(me.id))[0];
    expect(o.plan).toMatchObject({ auto: "review", reason: expect.stringMatching(/over your \$2 limit per order/) });
    expect(mails[0]).toMatchObject({ subject: "Your holiday cards are ready to review", text: expect.stringMatching(/waiting for you because: It costs \$2\.36/) });
    // Raising the limit without ticking again keeps it waiting (the agreement named $2).
    expect(await saveCardSettings(me, { mode: "auto", perOrderDollars: 300, monthlyDollars: 500, listId: "d-past", card: "notecard", agree: false }, NOW)).toMatchObject({ ok: false });
    expect(consentCovers({ ...defaultCardSettings("x"), perOrderCents: 30_000, monthlyCents: 50_000, consent: { version: "cards-auto-2026-12", text: "", at: "", perOrderCents: 200, monthlyCents: 50_000 } })).toBe(false);
    // Full-auto never sends above the price it checked.
    expect(await sendCards(me, o.id, NOW, { auto: { maxCents: 100 } })).toMatchObject({ ok: false });
    expect(sends(calls)).toHaveLength(0);
  });

  it("Off, outside a season, or not connected: the morning run does nothing", async () => {
    await saveCardSettings(me, { mode: "off", perOrderDollars: 300, monthlyDollars: 500, listId: "d-past", card: "notecard", agree: false }, NOW);
    expect(await runCardAutopilot(me, NOW, mail)).toBe("off");
    await saveCardSettings(me, { mode: "approve", perOrderDollars: 300, monthlyDollars: 500, listId: "d-past", card: "notecard", agree: false }, NOW);
    expect(await runCardAutopilot(me, new Date("2026-12-16T17:00:00Z"), mail)).toBe("none");
    expect(await runCardAutopilot(helper, NOW, mail)).toBe("off");
    expect(mails).toHaveLength(0);
    expect(await cardStore().ordersFor(me.id)).toHaveLength(0);
  });

  it("a draft that waited is priced again before it's shown or bought", async () => {
    fake(236);
    const r = await assembleCards(me, { occasion: "holidays", listId: "d-past", card: "notecard" }, NOW);
    if (!r.ok) throw new Error(r.error);
    const later = new Date(NOW.getTime() + 3 * 3_600_000);
    expect(await sendCards(me, r.order.id, later)).toMatchObject({ ok: false, error: expect.stringMatching(/30 minutes/) });
    fake(250);
    const p = await refreshPrice(me, r.order.id, later);
    expect(p).toMatchObject({ ok: true, changed: true, order: { estimateCents: 250 } });
    expect(await sendCards(me, r.order.id, later)).toMatchObject({ ok: true });
  });
});
