import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, accountStore, type User } from "@/lib/accounts/store";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryPipelineStore, setPipelineStoreForTests, type Loan } from "@/lib/pipeline/store";
import { MemoryJourneyStore, setJourneyStoreForTests } from "@/lib/journey/store";
import { newMemoryLoaStore, setLoaStoreForTests } from "@/lib/loa/store";
import { formStore, newMemoryFormStore, setFormStoreForTests, type FileBox } from "@/lib/forms/store";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { activityLabel } from "@/lib/content/activity";
import { PP_LETTER as L } from "@/lib/content/partner-portal";
import { askLetter, closeLetter, homeLetters, letterDeals, letterFileForAgent, letterForLo, lettersForAgent, notSharedBuyers, planLetter, sendLetter, setOnFile } from "./letters";
import { addDays, buyersLine, checkLetter, checkOnFile, cleanAddress, isoDay, letterWords, money, priceCents } from "./letter-words";
import { newMemoryPartnerStore, partnerStore, setPartnerStoreForTests, type Partner, type PartnerUser } from "./store";
import { threadsFor } from "./messages";
import { portalCopyIssue } from "./respa";
import type { Workspace } from "./service";

const NOW = new Date("2026-12-02T18:00:00Z");
const TODAY = "2026-12-02";
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const assistant = user("as1", "assistant", { assistsUserId: "lo1" });
const base = { phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, leadSource: null, referredBy: null, notes: null, tags: [], loan: null, provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "" };
const agentC = (id: string, owner: string): Contact => ({ ...base, id, firstName: "Ana", lastName: "Ruiz", email: "ana@realty.com", phone: "+12063210111", relationship: "agent", agent: { brokerage: "Ruiz Realty", units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: owner, kind: "agent" }) as unknown as Contact;
const buyerC = (id: string, owner: string, agentId: string, yes = true, co = false): Contact =>
  ({ ...base, id, firstName: "Kim", lastName: "Doe", email: `${id}@home.com`, relationship: "lead", agent: null, ownerUserId: owner, kind: "contact", coBorrower: co ? { firstName: "Lou", lastName: "Doe", phone: null, email: null } : null, partnerUpdates: { allowed: yes, agentContactId: agentId, proof: "Said yes on the phone", at: "2026-11-20T00:00:00Z", by: "lo1@x.com" } }) as unknown as Contact;
const loan = (id: string, owner: string, contactId: string, over: Partial<Loan> = {}): Loan => ({ id, ownerUserId: owner, externalId: id, source: "test", contactId, borrowerName: "Kim Doe", purpose: "Purchase", loanType: "Conventional", amount: 400_000, noteRate: 6.125, milestone: "Application Taken", milestoneAt: "2026-11-25T00:00:00Z", history: [], keyDates: { application: "2026-11-25", lockExpires: null, appraisal: null, clearToClose: null, closing: "2026-12-30" }, agentName: null, closed: false, dead: false, updatedAt: "2026-11-25T00:00:00Z", ...over });
const partner = (id: string, owner: string, agentId: string, pu = "pu1"): Partner => ({ id, ownerUserId: owner, agentContactId: agentId, partnerUserId: pu, email: "ana@realty.com", status: "active", invitedAt: "2026-11-01T00:00:00Z", invitedBy: "lo1@x.com", joinedAt: "2026-11-02T00:00:00Z", lastSeenAt: null, inviteVersion: 1, settings: { textUpdates: false, icalVersion: 1 } });
const pu: PartnerUser = { id: "pu1", email: "ana@realty.com", name: "Ana Ruiz", phone: "+12063210111", licenseState: "WA", licenseNo: null, brokerage: "Ruiz Realty", createdAt: "", status: "active" };
const pu2: PartnerUser = { ...pu, id: "pu2", email: "bo@realty.com", name: "Bo Fox" };
const ws = (p = partner("pp1", "lo1", "ag1")): Workspace => ({ partner: p, lo, loFirst: "Pat" });

describe("D110 letters: the words and the cap (pure)", () => {
  it("reads a price in whole dollars and a real date", () => {
    expect(priceCents("485,000")).toBe(48_500_000);
    expect(priceCents("$485000")).toBe(48_500_000);
    for (const bad of ["", "485,000.50", "9,999", "abc", "-5", "1e6"]) expect(priceCents(bad), bad).toBeNull();
    expect(isoDay("2027-02-29")).toBeNull();
    expect(isoDay("2028-02-29")).toBe("2028-02-29");
    expect(money(48_500_000)).toBe("$485,000");
  });

  it("never lets a letter go above the approved price or past the approved date (a check in code)", () => {
    const onFile = { maxPriceCents: 50_000_000, goodThrough: "2027-01-31" };
    expect(checkLetter({ amountCents: 48_500_000, goodThrough: "2027-01-15", today: TODAY, onFile })).toBeNull();
    expect(checkLetter({ amountCents: 50_000_000, goodThrough: "2027-01-31", today: TODAY, onFile })).toBeNull();
    expect(checkLetter({ amountCents: 50_000_100, goodThrough: "2027-01-15", today: TODAY, onFile })).toBe(L.lo.errors.overMax("$500,000"));
    expect(checkLetter({ amountCents: 48_500_000, goodThrough: "2027-02-01", today: TODAY, onFile })).toMatch(/good through January 31, 2027/);
    expect(checkLetter({ amountCents: 48_500_000, goodThrough: "2026-12-01", today: TODAY, onFile })).toBe(L.lo.errors.pastDate);
    expect(checkLetter({ amountCents: 48_500_000, goodThrough: "2027-01-15", today: TODAY, onFile: null })).toBe(L.lo.errors.onFile);
    expect(checkLetter({ amountCents: null, goodThrough: "2027-01-15", today: TODAY, onFile })).toBe(L.lo.errors.amount);
    // An approval that has run out can't back any letter.
    expect(checkLetter({ amountCents: 48_500_000, goodThrough: TODAY, today: TODAY, onFile: { ...onFile, goodThrough: "2026-12-01" } })).not.toBeNull();
  });

  it("records an approval only with the reviewed tick, a price and a date within a year", () => {
    expect(checkOnFile({ maxPriceCents: 50_000_000, goodThrough: "2027-01-31", reviewed: true, today: TODAY })).toBeNull();
    expect(checkOnFile({ maxPriceCents: 50_000_000, goodThrough: "2027-01-31", reviewed: false, today: TODAY })).toBe(L.lo.errors.reviewed);
    expect(checkOnFile({ maxPriceCents: null, goodThrough: "2027-01-31", reviewed: true, today: TODAY })).toBe(L.lo.errors.maxPrice);
    expect(checkOnFile({ maxPriceCents: 50_000_000, goodThrough: addDays(TODAY, 366), reviewed: true, today: TODAY })).toBe(L.lo.errors.date);
    expect(checkOnFile({ maxPriceCents: 50_000_000, goodThrough: "2026-12-01", reviewed: true, today: TODAY })).toBe(L.lo.errors.date);
  });

  it("takes a plain address only", () => {
    expect(cleanAddress(" 123 Main St,  Seattle, WA 98101 ")).toEqual({ ok: true, value: "123 Main St, Seattle, WA 98101" });
    expect(cleanAddress("")).toEqual({ ok: true, value: null });
    for (const bad of ["<script>", "123 Main $5,000 bonus", "x".repeat(121), "12345"]) expect(cleanAddress(bad).ok, bad).toBe(false);
  });

  it("says the buyers, the price and the date only: no rate, no loan amount, no terms, and not a commitment", () => {
    const w = letterWords({ buyers: "Kim Doe", coBuyer: "Lou Doe", amountCents: 48_500_000, goodThrough: "2027-01-15", address: "123 Main St, Seattle, WA 98101", today: TODAY, sign: ["Pat Lee", "NMLS 1"] });
    expect(w.title).toBe("Pre-approval letter");
    expect(w.body).toContain("Kim Doe and Lou Doe are pre-approved");
    expect(w.body).toContain("$485,000");
    expect(w.body).toContain("January 15, 2027");
    expect(w.body).toContain("the home at 123 Main St, Seattle, WA 98101");
    expect(w.body).toContain("not a commitment to lend");
    expect(w.body).not.toMatch(/%|\brate\b|\bAPR\b|payment|\bterm\b|loan amount|down payment|\$400,000/i);
    expect(w.body.match(/\$\d/g)).toHaveLength(1);
    expect(buyersLine("Kim Doe", null)).toEqual({ text: "Kim Doe", plural: false });
  });

  it("ties nothing of value to referrals in any of its words, and every audit code has a label", () => {
    const words: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") words.push(v);
      else if (typeof v === "function") {
        const out = (v as (...a: unknown[]) => unknown)("Ana", "Pat", "Lee");
        if (typeof out === "string") words.push(out);
      } else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(L);
    words.push(L.pdf.body({ date: "x", buyers: "Kim", plural: false, address: null, price: "$1", through: "y" }));
    for (const w of words) expect(portalCopyIssue(w), w).toBeNull();
    const joined = words.join(" ").toLowerCase();
    for (const banned of ["guarantee", ["commis", "sion"].join(""), ["referral", "fee"].join(" "), "reward", ["pre-approved", "in minutes"].join(" ")]) expect(joined).not.toContain(banned);
    for (const code of ["partner.letter_ask", "partner.preapproval_set", "partner.letter_sent", "partner.letter_closed"]) expect(activityLabel(code)).not.toMatch(/^Other/);
  });
});

describe("D110 letters: the flow", () => {
  let contacts: MemoryContactStore;
  let told: { to: string; subject: string; text: string }[];
  let sent: { to: string; subject: string; text: string }[];
  const files = new Map<string, Uint8Array>();
  const box: FileBox = { put: async (id, _o, b) => (files.set(`mem:${id}`, b), `mem:${id}`), get: async (r) => files.get(r) ?? null, del: async (r) => void files.delete(r) };
  const send = async (m: { to: string; subject: string; text: string }) => (sent.push(m), { ok: true, id: `em_${sent.length}` });
  const notify = async (m: { to: string; subject: string; text: string }) => (told.push(m), true);
  const saved = { ...process.env };
  let pipe: MemoryPipelineStore;

  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(new MemoryTouchStore());
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    pipe = new MemoryPipelineStore();
    setPipelineStoreForTests(pipe);
    setJourneyStoreForTests(new MemoryJourneyStore());
    setLoaStoreForTests(newMemoryLoaStore());
    setFormStoreForTests(newMemoryFormStore());
    setPartnerStoreForTests(newMemoryPartnerStore());
    resetMemoryCounters();
    files.clear();
    for (const u of [lo, lo2, assistant]) await accounts.putUser(u);
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.MLO_NOTIFICATION_EMAIL = "n@example.com";
    delete process.env.PP_PORTAL;
    told = [];
    sent = [];
    await contacts.put(agentC("ag1", "lo1"));
    await contacts.put(buyerC("b1", "lo1", "ag1", true, true));
    await contacts.put(buyerC("b2", "lo1", "ag1", false));
    await contacts.put(buyerC("b3", "lo1", "ag1", true));
    await pipe.put(loan("L1", "lo1", "b1"));
    await pipe.put(loan("L2", "lo1", "b2"));
    await pipe.put(loan("L3", "lo1", "b3", { purpose: "Refinance" }));
    await partnerStore().putUser(pu);
    await partnerStore().putUser(pu2);
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1"));
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setPipelineStoreForTests, setJourneyStoreForTests, setLoaStoreForTests, setFormStoreForTests, setPartnerStoreForTests]) f(null);
  });

  const ask = (over: Record<string, unknown> = {}) => askLetter(pu, ws(), { loanId: "L1", amount: "485,000", address: "123 Main St, Seattle, WA 98101", ...over }, "https://site.test", NOW, notify);
  const record = (actor: User, id: string, maxPrice = "500000", goodThrough = "2027-01-31", reviewed: unknown = "yes") => setOnFile(actor, id, { maxPrice, goodThrough, reviewed }, NOW);

  it("lists only shared purchase deals in progress, and names buyers who haven't shared only to ask them first", async () => {
    const p = (await partnerStore().partner("pp1"))!;
    expect((await letterDeals(p, NOW)).map((x) => x.deal.loanId)).toEqual(["L1"]);
    await partnerStore().putReferral({ id: "ppb_1", partnerId: "pp1", ownerUserId: "lo1", partnerUserId: "pu1", contactId: "b2", created: false, buyerFirst: "Kim", buyerLast: "Doe", buyerEmail: "b2@home.com", buyerPhone: null, buyerState: "WA", timeline: "three_months", priceRange: null, notes: null, at: "2026-11-20T00:00:00Z", emailed: true, emailNote: null, linkVersion: 1, answer: null, seenAt: null, resentAt: null });
    expect(await notSharedBuyers(p)).toEqual([{ id: "ppb_1", first: "Kim" }]);
    expect(L.notShared("Kim")).toBe("Ask Kim to share updates with you first.");
  });

  it("the agent's ask goes into the deal's thread in fixed words and to the loan officer; nothing is issued", async () => {
    const r = await ask();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.letter).toMatchObject({ status: "waiting", askedCents: 48_500_000, address: "123 Main St, Seattle, WA 98101", loanId: "L1", contactId: "b1", formId: null });
    const t = await threadsFor((await partnerStore().partner("pp1"))!, "lo", NOW);
    const msg = t.deals.find((d) => d.deal.loanId === "L1")!.messages[0];
    expect(msg).toMatchObject({ from: "agent", letterId: r.letter.id, body: L.askMessage("$485,000", "123 Main St, Seattle, WA 98101") });
    expect(told).toEqual([expect.objectContaining({ to: "lo1@x.com", subject: L.toLo.subject("Ana Ruiz") })]);
    expect(told[0].text).toContain(`/mlo/partners/letters/${r.letter.id}`);
    expect(told[0].text).not.toMatch(/485|Main St/);
    expect(await formStore().list("lo1", "L1")).toEqual([]);
    const audit = (await accountStore().recentAudit(20)).find((a) => a.action === "partner.letter_ask")!;
    expect(audit.detail).toEqual({ letterId: r.letter.id, partnerId: "pp1", loanId: "L1", amountCents: 48_500_000 });
  });

  it("refuses a deal that isn't shared, a refinance, a bad price or address, a second waiting ask and too many in a day", async () => {
    expect(await ask({ loanId: "L2" })).toEqual({ ok: false, error: L.errors.share });
    expect(await ask({ loanId: "nope" })).toEqual({ ok: false, error: L.errors.share });
    expect(await ask({ loanId: "L3" })).toEqual({ ok: false, error: L.errors.purchase });
    expect(await ask({ amount: "4.5" })).toEqual({ ok: false, error: L.errors.amount });
    expect(await ask({ address: "SSN 123-45-6789" })).toEqual({ ok: false, error: L.errors.address });
    expect(await ask({ address: "Near the church on 5th" })).toEqual({ ok: false, error: L.errors.address });
    expect((await ask()).ok).toBe(true);
    expect(await ask()).toEqual({ ok: false, error: L.errors.waiting });
    // Another agent's workspace on another loan officer's book can't reach this deal.
    await contacts.put(agentC("ag9", "lo2"));
    expect(await askLetter(pu2, { partner: partner("pp9", "lo2", "ag9", "pu2"), lo: lo2, loFirst: "Sam" }, { loanId: "L1", amount: "485000" }, null, NOW, notify)).toMatchObject({ ok: false });
  });

  it("caps asks per day", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await ask();
      expect(r.ok).toBe(true);
      if (r.ok) await partnerStore().putLetter({ ...r.letter, status: "closed" });
    }
    expect(await ask()).toEqual({ ok: false, error: L.errors.many });
  });

  it("the loan officer records what they approved (with the tick); an assistant and another book can't", async () => {
    const r = await ask();
    if (!r.ok) throw new Error("ask");
    expect(await record(lo, r.letter.id, "500000", "2027-01-31", "")).toEqual({ ok: false, error: L.lo.errors.reviewed });
    expect(await record(assistant, r.letter.id)).toEqual({ ok: false, error: L.lo.errors.none });
    expect(await record(lo2, r.letter.id)).toEqual({ ok: false, error: L.lo.errors.none });
    expect(await record(lo, r.letter.id)).toEqual({ ok: true });
    expect(await partnerStore().preApproval("L1")).toMatchObject({ ownerUserId: "lo1", maxPriceCents: 50_000_000, goodThrough: "2027-01-31", setBy: "lo1@x.com" });
    expect((await accountStore().recentAudit(20)).find((a) => a.action === "partner.preapproval_set")!.detail).toEqual({ loanId: "L1", maxPriceCents: 50_000_000, goodThrough: "2027-01-31" });
    // The assistant sees the request but can't act; another loan officer can't see it at all.
    expect((await letterForLo(assistant, r.letter.id, NOW))?.mayAct).toBe(false);
    expect(await letterForLo(lo2, r.letter.id, NOW)).toBeNull();
    expect(await sendLetter(assistant, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box)).toMatchObject({ ok: false });
  });

  it("never sends above the approved price or past its date; no approval on file means no letter", async () => {
    const r = await ask();
    if (!r.ok) throw new Error("ask");
    expect(await sendLetter(lo, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box)).toEqual({ ok: false, error: L.lo.errors.onFile });
    await record(lo, r.letter.id, "480000");
    expect(await sendLetter(lo, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box)).toEqual({ ok: false, error: L.lo.errors.overMax("$480,000") });
    expect(await sendLetter(lo, r.letter.id, { amount: "480000", goodThrough: "2027-02-01", address: "" }, null, NOW, send, box)).toMatchObject({ ok: false, error: expect.stringMatching(/January 31, 2027/) });
    expect(await formStore().list("lo1", "L1")).toEqual([]);
    expect((await partnerStore().letter(r.letter.id))!.status).toBe("waiting");
    // The page's defaults start at the cap, not at the agent's ask.
    const x = (await letterForLo(lo, r.letter.id, NOW))!;
    const plan = await planLetter(lo, x, { amount: "480000", goodThrough: "2027-01-31", address: "123 Main St, Seattle, WA 98101" }, NOW);
    expect(plan).toMatchObject({ ok: true, amountCents: 48_000_000 });
    if (plan.ok) {
      expect(plan.body).toContain("Kim Doe and Lou Doe are pre-approved");
      expect(plan.body).not.toMatch(/%|6\.125|\$400,000|\bAPR\b/);
    }
  });

  it("after the hold: a PDF on the loan, a message with the letter in the thread, an audit line with ids, amount and who", async () => {
    const r = await ask();
    if (!r.ok) throw new Error("ask");
    await record(lo, r.letter.id);
    const out = await sendLetter(lo, r.letter.id, { amount: "485,000", goodThrough: "2027-01-15", address: "123 Main St, Seattle, WA 98101" }, "https://site.test", NOW, send, box);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const forms = await formStore().list("lo1", "L1");
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({ id: out.form.id, kind: "borrower_letter", source: "letter", loanId: "L1" });
    const bytes = files.get(forms[0].ref)!;
    expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe("%PDF");
    const after = (await partnerStore().letter(r.letter.id))!;
    expect(after).toMatchObject({ status: "sent", formId: out.form.id, sentCents: 48_500_000, goodThrough: "2027-01-15", sentBy: "lo1@x.com" });
    const t = await threadsFor((await partnerStore().partner("pp1"))!, "agent", NOW);
    const msgs = t.deals.find((d) => d.deal.loanId === "L1")!.messages;
    expect(msgs.at(-1)).toMatchObject({ from: "lo", letterId: r.letter.id, body: L.sentMessage("Kim D.") });
    const audit = (await accountStore().recentAudit(20)).find((a) => a.action === "partner.letter_sent")!;
    expect(audit.detail).toEqual({ letterId: r.letter.id, loanId: "L1", partnerId: "pp1", formId: out.form.id, amountCents: 48_500_000, goodThrough: "2027-01-15", by: "lo1@x.com" });
    // The email to the agent says a message is waiting, with no amount, date or "approved".
    for (const m of sent) expect(m.text).not.toMatch(/485|approved|January/i);
    // Once only.
    expect(await sendLetter(lo, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box)).toEqual({ ok: false, error: L.lo.errors.answered });
    expect(await homeLetters(lo)).toEqual([]);
  });

  it("the agent opens the PDF only from their own workspace and only while the buyer still shares", async () => {
    const r = await ask();
    if (!r.ok) throw new Error("ask");
    await record(lo, r.letter.id);
    const out = await sendLetter(lo, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box);
    if (!out.ok) throw new Error(out.error);
    const p = (await partnerStore().partner("pp1"))!;
    expect((await lettersForAgent(p, NOW))[0]).toMatchObject({ id: r.letter.id, status: "sent", download: true });
    expect((await letterFileForAgent(pu, r.letter.id, NOW, box))?.bytes.length).toBeGreaterThan(100);
    expect(await letterFileForAgent(pu2, r.letter.id, NOW, box)).toBeNull();
    // The buyer takes back their yes: the letter disappears from the agent's view and the file stops.
    const b = (await contacts.get("b1"))!;
    await contacts.put({ ...b, partnerUpdates: { ...b.partnerUpdates!, allowed: false } });
    expect(await letterFileForAgent(pu, r.letter.id, NOW, box)).toBeNull();
    expect(await lettersForAgent(p, NOW)).toEqual([]);
    // A paused workspace can't open it either.
    await contacts.put(b);
    await partnerStore().putPartner({ ...p, status: "paused" });
    expect(await letterFileForAgent(pu, r.letter.id, NOW, box)).toBeNull();
  });

  it("won't send once the buyer stops sharing, and Home lists what's waiting", async () => {
    const r = await ask();
    if (!r.ok) throw new Error("ask");
    expect((await homeLetters(lo)).map((x) => [x.letter.id, x.agentName, x.buyer])).toEqual([[r.letter.id, "Ana Ruiz", "Kim D."]]);
    expect((await homeLetters(assistant)).length).toBe(1);
    expect(await homeLetters(lo2)).toEqual([]);
    await record(lo, r.letter.id);
    const b = (await contacts.get("b1"))!;
    await contacts.put({ ...b, partnerUpdates: { ...b.partnerUpdates!, allowed: false } });
    expect(await sendLetter(lo, r.letter.id, { amount: "485000", goodThrough: "2027-01-15", address: "" }, null, NOW, send, box)).toEqual({ ok: false, error: L.lo.errors.share });
  });

  it("answering without a letter posts a fixed line and closes the request", async () => {
    const r = await ask();
    if (!r.ok) throw new Error("ask");
    expect(await closeLetter(assistant, r.letter.id, null, NOW, send)).toMatchObject({ ok: false });
    expect(await closeLetter(lo, r.letter.id, null, NOW, send)).toEqual({ ok: true, agentName: "Ana Ruiz" });
    expect((await partnerStore().letter(r.letter.id))!.status).toBe("closed");
    const t = await threadsFor((await partnerStore().partner("pp1"))!, "agent", NOW);
    expect(t.deals.find((d) => d.deal.loanId === "L1")!.messages.at(-1)).toMatchObject({ from: "lo", body: L.closedMessage("Kim D."), letterId: r.letter.id });
    expect((await accountStore().recentAudit(20)).some((a) => a.action === "partner.letter_closed")).toBe(true);
    expect(await closeLetter(lo, r.letter.id, null, NOW, send)).toEqual({ ok: false, error: L.lo.errors.answered });
  });
});
