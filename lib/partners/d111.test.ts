import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryExpenseStore, setExpenseStoreForTests } from "@/lib/expenses/store";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { activityLabel } from "@/lib/content/activity";
import { PIECE_WORDS, PP_MARKETING as M } from "@/lib/content/partner-portal";
import { agreePiece, cancelPiece, declinePiece, finishPiece, pieceForAgent, pieceText, piecesForAgent, planIssue, proposePiece, readInput, savePiece, settlePiece, startPiece, startWords, suggestPiece, termsOf, wordsIssue } from "./comarketing";
import { coMarketingIssue, fairShare, portalCopyIssue, splitOf, type PlanTerms } from "./respa";
import { COMARKETING_KINDS, newMemoryPartnerStore, partnerStore, setPartnerStoreForTests, type Partner, type PartnerUser } from "./store";
import { COMING } from "./future";
import type { Workspace } from "./service";

const NOW = new Date("2026-12-02T18:00:00Z");
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const assistant = user("as1", "assistant", { assistsUserId: "lo1" });
const base = { phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, leadSource: null, referredBy: null, notes: null, tags: [], loan: null, provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "" };
const agentC = (id: string, owner: string): Contact => ({ ...base, id, firstName: "Ana", lastName: "Ruiz", email: "ana@realty.com", relationship: "agent", agent: { brokerage: "Ruiz Realty", units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: owner, kind: "agent" }) as unknown as Contact;
const partner = (id: string, owner: string, agentId: string, pu = "pu1"): Partner => ({ id, ownerUserId: owner, agentContactId: agentId, partnerUserId: pu, email: "ana@realty.com", status: "active", invitedAt: "2026-11-01T00:00:00Z", invitedBy: "lo1@x.com", joinedAt: "2026-11-02T00:00:00Z", lastSeenAt: null, inviteVersion: 1, settings: { textUpdates: false, icalVersion: 1 } });
const pu: PartnerUser = { id: "pu1", email: "ana@realty.com", name: "Ana Ruiz", phone: null, licenseState: "WA", licenseNo: "12345", brokerage: "Ruiz Realty", createdAt: "", status: "active" };
const pu2: PartnerUser = { ...pu, id: "pu2", email: "bo@realty.com", name: "Bo Fox" };
const ws = (p = partner("pp1", "lo1", "ag1")): Workspace => ({ partner: p, lo, loFirst: "Pat" });

const terms = (over: Partial<PlanTerms> = {}): PlanTerms => ({
  kind: "open_house",
  title: "Open house on Elm",
  date: "2026-12-12",
  time: "1 to 3 PM",
  place: "123 Elm St, Seattle, WA 98101",
  audience: null,
  lines: [
    { label: "Flyer printing", cents: 8000, whose: "shared" },
    { label: "Refreshments for visitors", cents: 6000, whose: "shared" },
    { label: "My own handouts", cents: 2000, whose: "lo" },
  ],
  loPct: 50,
  basis: null,
  paidBy: "each",
  words: startWords("open_house"),
  ...over,
});

describe("D111 co-marketing: the fair share (pure)", () => {
  it("splits shared lines by each side's part of the piece and adds each side's own lines", () => {
    const s = splitOf(terms());
    expect(s).toMatchObject({ totalCents: 16000, sharedCents: 14000, loCents: 9000, agentCents: 7000 });
    const third = splitOf(terms({ loPct: 33, lines: [{ label: "Postcards", cents: 10001, whose: "shared" }, { label: "Listing photos", cents: 5000, whose: "agent" }] }));
    expect(third.loCents + third.agentCents).toBe(third.totalCents);
    expect(third.loCents).toBe(fairShare(10001, 0.33).loCents);
    expect(third.agentCents).toBe(5000 + fairShare(10001, 0.33).agentCents);
  });

  it("has no place for a referral count: the split reads the lines and the share only", () => {
    expect(fairShare.length).toBeLessThanOrEqual(2);
    expect(splitOf.length).toBe(1);
    // The same plan with a different story about business brings the same numbers (and the story is refused).
    expect(splitOf(terms())).toEqual(splitOf({ ...terms(), basis: "she sends me buyers" } as PlanTerms));
  });

  it("passes a plain 50/50 plan, and one with no costs at all", () => {
    expect(coMarketingIssue(terms())).toBeNull();
    expect(coMarketingIssue(terms({ kind: "email", lines: [], words: PIECE_WORDS.email }))).toBeNull();
    expect(planIssue(terms())).toBeNull();
  });

  it("needs a reason about the piece itself for any split that isn't 50/50", () => {
    expect(coMarketingIssue(terms({ loPct: 60 }))?.code).toBe("basisNeeded");
    expect(coMarketingIssue(terms({ loPct: 60, basis: "short" }))?.code).toBe("basisNeeded");
    expect(coMarketingIssue(terms({ loPct: 33, basis: "My side of the card is one third of it." }))).toBeNull();
    expect(coMarketingIssue(terms({ loPct: 100 }))?.code).toBe("allOne");
    expect(coMarketingIssue(terms({ loPct: 0 }))?.code).toBe("allOne");
    expect(coMarketingIssue(terms({ loPct: 101 }))?.code).toBe("pct");
    expect(coMarketingIssue(terms({ loPct: 50.5 }))?.code).toBe("pct");
  });

  it("refuses a split tied to buyers, loans or referrals (pay for referrals by another name)", () => {
    for (const basis of [
      "She sends me most of her buyers, so she pays less.",
      "Ana brings me 4 loans a month",
      "Based on referrals from last year",
      "If her buyers close with me I cover more",
      "Per closing we did together",
      "Volume of business she produced for me",
      "Lower share until the deals come in",
    ]) expect(coMarketingIssue(terms({ loPct: 70, basis }))?.code, basis).toBe("byBusiness");
  });

  it("keeps the listing's own marketing on the agent, never on a shared or loan officer line", () => {
    for (const label of ["Yard sign", "Listing photos", "Staging", "Drone video", "Virtual tour", "MLS fee", "Lockbox", "Brokerage dues", "Agent's website", "Zillow Premier Agent", "Open house signs", "Agent's own ads"]) {
      expect(coMarketingIssue(terms({ lines: [{ label, cents: 5000, whose: "shared" }] }))?.code, label).toBe("agentOnly");
      expect(coMarketingIssue(terms({ lines: [{ label, cents: 5000, whose: "lo" }] }))?.code, label).toBe("agentOnly");
      expect(coMarketingIssue(terms({ lines: [{ label, cents: 5000, whose: "agent" }, { label: "Flyer printing", cents: 100, whose: "shared" }] })), label).toBeNull();
    }
  });

  it("refuses anything of value for the agent, on any line", () => {
    for (const label of ["Gift card for Ana", "Cash back", "Golf outing", "Bonus", "Agent's lunch", "Dinner with the agent", "Tickets", "Kickback"]) {
      for (const whose of ["shared", "lo", "agent"] as const) expect(coMarketingIssue(terms({ lines: [{ label, cents: 5000, whose }] }))?.code, `${label} ${whose}`).toBe("value");
    }
    expect(coMarketingIssue(terms({ title: "Open house and a gift for Ana" }))?.code).toBe("value");
    // Tickets to the event for its guests are part of the piece.
    expect(coMarketingIssue(terms({ kind: "event", lines: [{ label: "Tickets for the event", cents: 5000, whose: "shared" }] }))).toBeNull();
  });

  it("aims by place and interest only, and keeps private numbers and rates out", () => {
    expect(coMarketingIssue(terms({ audience: "Homeowners in 98052" }))).toBeNull();
    for (const audience of ["Young families in 98052", "Christians near the church", "People over 55", "Millennials", "Women only"]) expect(coMarketingIssue(terms({ audience }))?.code, audience).toBe("audience");
    expect(coMarketingIssue(terms({ title: "Rates at 5.5% open house" }))?.field).toBe("title");
    expect(coMarketingIssue(terms({ place: "SSN 123-45-6789" }))?.field).toBe("place");
    expect(coMarketingIssue(terms({ title: "Exclusive agents only event" }))?.field).toBe("title");
    // A town's name isn't a protected topic.
    expect(coMarketingIssue(terms({ place: "Temple, TX" }))).toBeNull();
  });

  it("checks the words with the template rules: fields only, no rates, no dollar figures, no promises", () => {
    expect(wordsIssue(startWords("open_house"))).toBeNull();
    for (const k of COMARKETING_KINDS) expect(wordsIssue(startWords(k)), k).toBeNull();
    expect(wordsIssue("Rates from 5.99% this weekend")).not.toBeNull();
    expect(wordsIssue(["Sa", "ve $5,000 at closing"].join(""))).not.toBeNull();
    expect(wordsIssue("We guarantee approval")).not.toBeNull();
    expect(wordsIssue("Perfect for young families")).not.toBeNull();
    expect(wordsIssue("Hi {buyerSsn}")).toMatch(/isn't a field/);
    expect(planIssue(terms({ words: "Rates from 5.99% this weekend" }))).toMatch(/^The words can't be used/);
  });

  it("starts the open house from the D38 kit without its own sign-off (the piece adds both)", () => {
    const w = startWords("open_house");
    expect(w).toContain("Hosted by {agentName}");
    expect(w).not.toMatch(/NMLS|Equal Housing/);
  });

  it("reads the form: blank lines drop out, bad values stay bad for the checks", () => {
    const r = readInput({ title: " Open  house ", loPct: "40", label0: "Flyer printing", amount0: "80", whose0: "shared", label1: "", amount1: "", label2: "Postage", amount2: "12.345", whose2: "shared", paidBy: "each", words: "Hi" });
    expect(r.title).toBe("Open house");
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]).toEqual({ label: "Flyer printing", cents: 8000, whose: "shared" });
    expect(Number.isNaN(r.lines[1].cents)).toBe(true);
    expect(coMarketingIssue({ kind: "open_house", ...r })?.code).toBe("line");
  });

  it("every word in the copy is free of value tied to referrals and of banned phrases; every audit code has a label", () => {
    const words: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") words.push(v);
      else if (typeof v === "function") {
        const out = (v as (...a: unknown[]) => unknown)("Ana", "Pat", "Lee");
        if (typeof out === "string") words.push(out);
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(M);
    walk(PIECE_WORDS);
    for (const w of words) expect(portalCopyIssue(w), w).toBeNull();
    const joined = words.join(" ").toLowerCase();
    for (const banned of ["guarantee", ["commis", "sion"].join(""), ["referral", "fee"].join(" "), "reward", "bonus", ["limited", "time"].join(" ")]) expect(joined).not.toContain(banned);
    for (const code of ["start", "proposed", "agreed", "declined", "cancelled", "done", "settled"]) expect(activityLabel(`partner.comarketing_${code}`)).not.toMatch(/^Other/);
    expect(COMING.coMarketing).toBe(true);
  });
});

describe("D111 co-marketing: the flow", () => {
  let contacts: MemoryContactStore;
  let expenses: MemoryExpenseStore;
  let told: { to: string; subject: string; text: string }[];
  let sent: { to: string; subject: string; text: string }[];
  const send = async (m: { to: string; subject: string; text: string }) => (sent.push(m), { ok: true, id: `em_${sent.length}` });
  const notify = async (m: { to: string; subject: string; text: string }) => (told.push(m), true);
  const saved = { ...process.env };

  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(new MemoryTouchStore());
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    expenses = new MemoryExpenseStore();
    setExpenseStoreForTests(expenses);
    setPartnerStoreForTests(newMemoryPartnerStore());
    resetMemoryCounters();
    for (const u of [lo, lo2, assistant]) await accounts.putUser(u);
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.MLO_NOTIFICATION_EMAIL = "n@example.com";
    delete process.env.PP_PORTAL;
    told = [];
    sent = [];
    await contacts.put(agentC("ag1", "lo1"));
    await partnerStore().putUser(pu);
    await partnerStore().putUser(pu2);
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1"));
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setExpenseStoreForTests, setPartnerStoreForTests]) f(null);
  });

  const form = (over: Record<string, string> = {}) => ({ title: "Open house on Elm", date: "2026-12-12", time: "1 to 3 PM", place: "123 Elm St, Seattle, WA 98101", audience: "", loPct: "50", basis: "", paidBy: "lo_first", words: startWords("open_house"), label0: "Flyer printing", amount0: "80", whose0: "shared", label1: "Refreshments for visitors", amount1: "60", whose1: "shared", label2: "My own handouts", amount2: "20", whose2: "lo", ...over });
  const ready = async () => {
    const s = await startPiece(lo, "pp1", "open_house", NOW);
    if (!s.ok) throw new Error(s.error);
    const r = await savePiece(lo, s.id, form(), NOW);
    if (!r.ok) throw new Error(r.error);
    return s.id;
  };

  it("starts from an idea, saves edits, and never shows a draft to the agent", async () => {
    const id = await ready();
    const x = (await partnerStore().piece(id))!;
    expect(x).toMatchObject({ status: "draft", kind: "open_house", loPct: 50, paidBy: "lo_first", place: "123 Elm St, Seattle, WA 98101" });
    expect(x.log.map((e) => e.what)).toEqual(["created", "saved"]);
    expect(await piecesForAgent(partner("pp1", "lo1", "ag1"))).toEqual([]);
    expect(await pieceForAgent(pu, ws(), id)).toBeNull();
  });

  it("only the loan officer whose book it is plans: not an assistant, not another loan officer", async () => {
    expect(await startPiece(assistant, "pp1", "open_house", NOW)).toEqual({ ok: false, error: M.assistant });
    expect((await startPiece(lo2, "pp1", "open_house", NOW)).ok).toBe(false);
    const id = await ready();
    expect((await savePiece(assistant, id, form(), NOW)).ok).toBe(false);
    expect((await proposePiece(assistant, id, "https://site.test", NOW, send)).ok).toBe(false);
    expect((await savePiece(lo2, id, form(), NOW)).ok).toBe(false);
    expect((await startPiece(lo, "pp1", "kickback_party", NOW)).ok).toBe(false);
  });

  it("refuses to save a plan that breaks the rules", async () => {
    const id = await ready();
    expect(await savePiece(lo, id, form({ loPct: "70", basis: "She brings me buyers" }), NOW)).toEqual({ ok: false, error: M.errors.byBusiness });
    expect(await savePiece(lo, id, form({ label0: "Listing photos" }), NOW)).toEqual({ ok: false, error: M.errors.agentOnly("Listing photos") });
    expect(await savePiece(lo, id, form({ label0: "Gift card" }), NOW)).toEqual({ ok: false, error: M.errors.value("Gift card") });
    expect(await savePiece(lo, id, form({ loPct: "70" }), NOW)).toEqual({ ok: false, error: M.errors.basisNeeded });
    expect((await savePiece(lo, id, form({ words: "Rates from 5.99%!" }), NOW)).ok).toBe(false);
  });

  it("sends it to agree through the gate (no numbers in the email), then the agent agrees to the exact terms", async () => {
    const id = await ready();
    const p = await proposePiece(lo, id, "https://site.test", NOW, send);
    expect(p).toMatchObject({ ok: true, emailed: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`https://site.test/partner/marketing/${id}`);
    expect(sent[0].text).not.toMatch(/\$\d/);
    const x = (await partnerStore().piece(id))!;
    expect(x.status).toBe("proposed");
    expect(x.terms).toBe(termsOf(x));
    // The agent sees it now, with both sign-offs and the Equal Housing line.
    const view = (await pieceForAgent(pu, ws(), id))!;
    expect(view.text.words).toContain("123 Elm St, Seattle, WA 98101");
    expect(view.text.words).toContain("Hosted by Ana Ruiz");
    expect(view.text.loSignoff).toMatch(/NMLS #/);
    expect(view.text.loSignoff).toContain("Equal Housing Opportunity");
    expect(view.text.agentSignoff).toContain("Ruiz Realty");
    expect(view.text.agentSignoff).toContain("License WA 12345");
    // A stale fingerprint (the plan changed while they read it) is refused.
    expect(await agreePiece(pu, ws(), id, "0000000000000000", "https://site.test", NOW, notify)).toEqual({ ok: false, error: M.errors.changed });
    expect(await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify)).toEqual({ ok: true });
    const y = (await partnerStore().piece(id))!;
    expect(y).toMatchObject({ status: "agreed", agreedBy: "partner:pu1" });
    expect(told).toHaveLength(1);
    expect(told[0].to).toBe("lo1@x.com");
    // Twice is once.
    expect((await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify)).ok).toBe(false);
  });

  it("puts only the loan officer's share in Expenses, as a draft, by what the piece was", async () => {
    const id = await ready();
    await proposePiece(lo, id, "https://site.test", NOW, send);
    const x = (await partnerStore().piece(id))!;
    await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify);
    const y = (await partnerStore().piece(id))!;
    const e = (await expenses.get("lo1", y.expenseId!))!;
    expect(e).toMatchObject({ amountCents: 9000, status: "draft", source: "partner", category: "advertising", leadSource: "open-houses", kind: "expense" });
    expect(e.date).toBe("2026-12-02"); // the event is in the future: dated today, so it can be confirmed
    expect(e.purpose).toMatch(/fair share, 50%/);
    expect((await expenses.list("lo1", null)).length).toBe(1);
    // A 0% shared plan with only agent lines: no expense.
  });

  it("any change after it was sent needs the agent's yes again, and takes the draft expense out", async () => {
    const id = await ready();
    await proposePiece(lo, id, "https://site.test", NOW, send);
    const x = (await partnerStore().piece(id))!;
    await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify);
    const r = await savePiece(lo, id, form({ amount0: "90" }), NOW);
    expect(r).toEqual({ ok: true, reset: true });
    const y = (await partnerStore().piece(id))!;
    expect(y).toMatchObject({ status: "draft", terms: null, agreedAt: null, expenseId: null });
    expect(y.log.at(-1)?.what).toBe("reset");
    expect(await expenses.list("lo1", null)).toEqual([]);
    expect((await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify)).ok).toBe(false);
    // Saving with nothing changed changes nothing.
    expect(await savePiece(lo, id, form({ amount0: "90" }), NOW)).toEqual({ ok: true, reset: false });
  });

  it("the agent can say not this one; only their own workspace; the loan officer changes it and sends again", async () => {
    const id = await ready();
    await proposePiece(lo, id, "https://site.test", NOW, send);
    expect(await pieceForAgent(pu2, ws(), id)).toBeNull();
    expect((await declinePiece(pu2, ws(), id, "https://site.test", NOW, notify)).ok).toBe(false);
    expect(await declinePiece(pu, ws(), id, "https://site.test", NOW, notify)).toEqual({ ok: true });
    expect((await partnerStore().piece(id))!.status).toBe("declined");
    expect(told[0].subject).toMatch(/passed on/);
    expect((await proposePiece(lo, id, "https://site.test", NOW, send)).ok).toBe(true);
  });

  it("cancel, done and paid back are recorded; a cancelled draft expense goes", async () => {
    const id = await ready();
    await proposePiece(lo, id, "https://site.test", NOW, send);
    const x = (await partnerStore().piece(id))!;
    await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify);
    expect((await settlePiece(lo, id, NOW)).ok).toBe(true);
    expect((await settlePiece(lo, id, NOW)).ok).toBe(false);
    expect((await finishPiece(lo, id, NOW)).ok).toBe(true);
    expect((await cancelPiece(lo, id, NOW)).ok).toBe(false);
    const id2 = await ready();
    await proposePiece(lo, id2, "https://site.test", NOW, send);
    const x2 = (await partnerStore().piece(id2))!;
    await agreePiece(pu, ws(), id2, x2.terms!, "https://site.test", NOW, notify);
    expect((await expenses.list("lo1", null)).length).toBe(2);
    expect((await cancelPiece(lo, id2, NOW)).ok).toBe(true);
    expect((await expenses.list("lo1", null)).length).toBe(1);
    expect((await partnerStore().piece(id2))!.status).toBe("cancelled");
  });

  it("a confirmed expense stays when the plan is cancelled (the loan officer already paid)", async () => {
    const id = await ready();
    await proposePiece(lo, id, "https://site.test", NOW, send);
    const x = (await partnerStore().piece(id))!;
    await agreePiece(pu, ws(), id, x.terms!, "https://site.test", NOW, notify);
    const y = (await partnerStore().piece(id))!;
    const e = (await expenses.get("lo1", y.expenseId!))!;
    await expenses.put({ ...e, status: "confirmed" });
    await cancelPiece(lo, id, NOW);
    expect((await expenses.get("lo1", y.expenseId!))?.status).toBe("confirmed");
  });

  it("a paused workspace can't be sent a plan; the agent's Suggest it is a fixed message", async () => {
    const id = await ready();
    await partnerStore().putPartner({ ...partner("pp1", "lo1", "ag1"), status: "paused" });
    expect((await proposePiece(lo, id, "https://site.test", NOW, send)).ok).toBe(false);
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1"));
    expect(await suggestPiece(pu, ws(), "class", "https://site.test", NOW, notify)).toEqual({ ok: true });
    const msgs = await partnerStore().messages("pp1");
    expect(msgs.at(-1)?.body).toBe(M.suggestMessage(M.kinds.class.label));
    expect((await suggestPiece(pu, ws(), "nope", "https://site.test", NOW, notify)).ok).toBe(false);
  });

  it("fills the piece's fields and leaves the reader's first name as a field for an email", async () => {
    const s = await startPiece(lo, "pp1", "email", NOW);
    if (!s.ok) throw new Error(s.error);
    const x = (await partnerStore().piece(s.id))!;
    const t = await pieceText({ ...x, place: "Ballard" }, lo, partner("pp1", "lo1", "ag1"));
    expect(t.words).toContain("Ana Ruiz");
    expect(t.words).toContain("Ballard");
    expect(t.words).not.toMatch(/\[\w+\]/);
  });
});
