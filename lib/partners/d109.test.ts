import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, accountStore, type User } from "@/lib/accounts/store";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { summarize } from "@/lib/contacts/service";
import { MemoryTouchStore, setTouchStoreForTests, touchStore } from "@/lib/messaging/store";
import { MemoryPipelineStore, setPipelineStoreForTests, pipelineStore, type Loan } from "@/lib/pipeline/store";
import { MemoryJourneyStore, setJourneyStoreForTests } from "@/lib/journey/store";
import { MemoryLeadEventStore, setLeadEventStoreForTests, leadEventStore } from "@/lib/leads/events";
import { gateFor } from "@/lib/messaging/service";
import { checkDraft } from "@/lib/concierge/guard";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { BUYERS, CONNECT, CONNECT_EMAIL, REFERRAL } from "@/lib/content/partner-portal";
import { answerConnect, buyerCounts, checkReferral, connectEmail, connectToken, connectView, homeBuyers, readConnectToken, referralForLo, referralsForAgent, referralsForBook, resendConnect, sendBuyer, type ReferralInput } from "./referrals";
import { newMemoryPartnerStore, partnerStore, setPartnerStoreForTests, type Partner, type PartnerUser } from "./store";
import { sharesWith } from "./deals";
import { portalCopyIssue } from "./respa";
import type { Workspace } from "./service";

const NOW = new Date("2026-12-02T18:00:00Z");
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const assistant = user("as1", "assistant", { assistsUserId: "lo1" });
const base = { phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, leadSource: null, referredBy: null, notes: null, tags: [], loan: null, provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "" };
const agentC = (id: string, owner: string): Contact => ({ ...base, id, firstName: "Ana", lastName: "Ruiz", email: "ana@realty.com", phone: "+12063210111", relationship: "agent", agent: { brokerage: "Ruiz Realty", units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: owner, kind: "agent" }) as unknown as Contact;
const partner = (id: string, owner: string, agentId: string, status: Partner["status"] = "active"): Partner => ({ id, ownerUserId: owner, agentContactId: agentId, partnerUserId: "pu1", email: "ana@realty.com", status, invitedAt: "2026-11-01T00:00:00Z", invitedBy: "lo1@x.com", joinedAt: "2026-11-02T00:00:00Z", lastSeenAt: null, inviteVersion: 1, settings: { textUpdates: false, icalVersion: 1 } });
const pu: PartnerUser = { id: "pu1", email: "ana@realty.com", name: "Ana Ruiz", phone: "+12063210111", licenseState: "WA", licenseNo: null, brokerage: "Ruiz Realty", createdAt: "", status: "active" };
const ws = (p = partner("pp1", "lo1", "ag1")): Workspace => ({ partner: p, lo, loFirst: "Pat" });
const good: ReferralInput = { first: "Jo", last: "Park", email: "jo.park@home.com", phone: "(206) 321-0142", state: "wa", timeline: "three_months", price: "300_500", notes: "Prefers evenings.", asked: "yes" };

type Sent = { to: string; subject: string; text: string };

describe("D109 Send a buyer: the form", () => {
  it("needs the buyer's name, email, a timeline and the agent's tick; phone, price and note are optional", () => {
    const r = checkReferral(good);
    expect(r).toMatchObject({ ok: true, values: { first: "Jo", last: "Park", email: "jo.park@home.com", phone: "+12063210142", state: "WA", timeline: "three_months", priceRange: "300_500", notes: "Prefers evenings." } });
    const bare = checkReferral({ first: "Jo", last: "Park", email: "jo@home.com", state: "OR", timeline: "looking", price: "any", asked: "yes" });
    expect(bare).toMatchObject({ ok: true, values: { phone: null, priceRange: null, notes: null } });
    const bad = checkReferral({ first: "", last: "", email: "nope", phone: "12", state: "ZZ", timeline: "soon", price: "cheap", asked: "" });
    expect(bad).toMatchObject({ ok: false, errors: { first: REFERRAL.errors.first, last: REFERRAL.errors.last, email: REFERRAL.errors.email, phone: REFERRAL.errors.phone, state: REFERRAL.errors.state, timeline: REFERRAL.errors.timeline, price: REFERRAL.errors.price, asked: REFERRAL.errors.asked } });
  });

  it("refuses the agent's own email or phone as the buyer's", () => {
    expect(checkReferral({ ...good, email: "ANA@realty.com" }, { emails: ["ana@realty.com"] })).toMatchObject({ ok: false, errors: { email: REFERRAL.errors.self } });
    expect(checkReferral({ ...good, phone: "206-321-0111" }, { phones: ["+12063210111"] })).toMatchObject({ ok: false, errors: { phone: REFERRAL.errors.self } });
  });

  it("refuses a note with an SSN, birth date or account number, a protected trait, or value for the referral", () => {
    for (const n of ["SSN 123-45-6789", "born 04/12/1980, DOB on file", "account number 123456789012"]) expect(checkReferral({ ...good, notes: n }), n).toMatchObject({ ok: false, errors: { notes: REFERRAL.errors.sensitive } });
    for (const n of ["They have two kids and one on the way", "Recently divorced", "Retired couple on a pension", "They go to church nearby"]) {
      const r = checkReferral({ ...good, notes: n });
      expect(r.ok, n).toBe(false);
      if (!r.ok) expect(r.errors.notes, n).toMatch(/touches/);
    }
    for (const n of ["A gift card for this referral would be nice", "Send me a bonus when they close"]) expect(checkReferral({ ...good, notes: n }), n).toMatchObject({ ok: false, errors: { notes: REFERRAL.errors.respa } });
    expect(checkReferral({ ...good, notes: "x".repeat(501) })).toMatchObject({ ok: false, errors: { notes: REFERRAL.errors.notes } });
  });

  it("never asks for an SSN, birth date or account number (no such field), and its words tie nothing of value to sending anyone", () => {
    const words: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") words.push(v);
      else if (typeof v === "function") {
        const out = (v as (...a: string[]) => unknown)("Ana", "Pat", "Lee");
        if (typeof out === "string") words.push(out);
      } else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    [REFERRAL, CONNECT, CONNECT_EMAIL, BUYERS].forEach(walk);
    for (const w of words) expect(portalCopyIssue(w), w).toBeNull();
    const form = Object.keys(good);
    for (const k of form) expect(k).not.toMatch(/ssn|social|birth|dob|account/i);
    const joined = words.join(" ").toLowerCase();
    for (const banned of ["guarantee", ["commis", "sion"].join(""), ["referral", "fee"].join(" "), "earn points", "reward"]) expect(joined).not.toContain(banned);
  });

  it("writes the buyer's email in words that pass the same checks as a typed email (no date, amount or promise)", () => {
    const e = connectEmail("Jo", "Ana Ruiz", "Pat Lee", "https://x/partner/connect?t=abc");
    expect(checkDraft(e.body, { names: ["Jo", "Park", "Pat"] }).ok).toBe(true);
    expect(e.subject).toBe("Ana Ruiz asked me to reach out");
    expect(e.after).toContain("https://x/partner/connect?t=abc");
    expect(e.body).not.toMatch(/approved|guarantee|rate|\$/i);
  });
});

describe("D109 Send a buyer: the flow", () => {
  let contacts: MemoryContactStore;
  let sent: Sent[];
  let told: Sent[];
  const send = async (m: Sent) => (sent.push(m), { ok: true, id: `em_${sent.length}` });
  const notify = async (m: Sent) => (told.push(m), true);
  const saved = { ...process.env };

  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(new MemoryTouchStore());
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    setPipelineStoreForTests(new MemoryPipelineStore());
    setJourneyStoreForTests(new MemoryJourneyStore());
    setLeadEventStoreForTests(new MemoryLeadEventStore());
    setPartnerStoreForTests(newMemoryPartnerStore());
    resetMemoryCounters();
    for (const u of [lo, lo2, assistant]) await accounts.putUser(u);
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.MLO_NOTIFICATION_EMAIL = "n@example.com";
    process.env.CC_LINK_SECRET = "test-secret";
    delete process.env.PP_PORTAL;
    sent = [];
    told = [];
    await contacts.put(agentC("ag1", "lo1"));
    await partnerStore().putUser(pu);
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1"));
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setPipelineStoreForTests, setJourneyStoreForTests, setLeadEventStoreForTests, setPartnerStoreForTests]) f(null);
  });

  const go = (input: ReferralInput = good) => sendBuyer(pu, ws(), input, "https://site.test", NOW, send, notify);
  const tokenOf = (text: string) => decodeURIComponent(/connect\?t=([^\s]+)/.exec(text)![1]);

  it("adds the buyer as a lead with no consent, emails them their own link through the gate, and tells the loan officer", async () => {
    const r = await go();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = (await contacts.get(r.referral.contactId))!;
    expect(c).toMatchObject({ ownerUserId: "lo1", kind: "contact", relationship: "lead", provenance: "agent_partner", state: "WA", firstName: "Jo", email: "jo.park@home.com", phone: "+12063210142", referredBy: "Ana Ruiz" });
    expect(c.tags).toContain("lead:agent-ana-ruiz");
    expect(c.partnerUpdates ?? null).toBeNull();
    // The agent's tick is not consent: nothing is on file.
    expect(await contacts.consents(c.id)).toEqual([]);
    expect((await gateFor(lo, c, "text", "service", NOW)).allowed).toBe(false);
    expect((await gateFor(lo, c, "call", "marketing", NOW)).allowed).toBe(false);
    // One email to the buyer, from the loan officer, with their link after the checked words; the log keeps a note, never the link.
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("jo.park@home.com");
    const flat = (x: string) => x.replace(/\s+/g, " ").trim();
    expect(flat(sent[0].text)).toContain(flat(CONNECT_EMAIL.body("Jo", "Ana Ruiz", "Pat")));
    expect(sent[0].text).toMatch(/\/partner\/connect\?t=/);
    const log = await touchStore().forContact(c.id);
    expect(log[0].body).toContain(CONNECT_EMAIL.logNote);
    expect(log[0].body).not.toMatch(/connect\?t=/);
    expect(r.referral).toMatchObject({ emailed: true, created: true, answer: null });
    // The loan officer: an email with the first name and last initial only.
    expect(told).toEqual([expect.objectContaining({ to: "lo1@x.com", subject: BUYERS.toLo.subject("Ana Ruiz") })]);
    expect(told[0].text).toContain("Jo P.");
    expect(told[0].text).not.toMatch(/jo\.park|321|Park\b/);
    // One lead event under the agent's own source; never "you can call".
    const ev = await leadEventStore().list("lo1");
    expect(ev).toEqual([expect.objectContaining({ sourceKey: "agent-ana-ruiz", contactId: c.id, duplicate: false, namesYou: false })]);
    const audit = (await accountStore().recentAudit(50)).find((a) => a.action === "partner.buyer_sent");
    expect(audit?.detail).toMatchObject({ partnerId: "pp1", created: true, emailed: true });
    expect(JSON.stringify(audit)).not.toMatch(/jo\.park|Prefers/);
  });

  it("merges into a person already in the book without touching what they had, and refuses an agent's email", async () => {
    await contacts.put({ ...agentC("x", "lo1"), id: "old", kind: "contact", relationship: "past_client", firstName: "Jo", lastName: "Park", email: "jo.park@home.com", phone: null, agent: null, provenance: "own_closings" } as unknown as Contact);
    await contacts.addConsent({ contactId: "old", channel: "text", purpose: "service", granted: true, evidence: "written", proof: "signed", at: NOW.toISOString(), actor: "lo1@x.com" });
    const r = await go();
    expect(r.ok && r.referral.contactId).toBe("old");
    const c = (await contacts.get("old"))!;
    expect(c).toMatchObject({ relationship: "past_client", provenance: "own_closings", phone: "+12063210142" });
    expect(c.tags).toContain("lead:agent-ana-ruiz");
    expect(r.ok && r.referral.created).toBe(false);
    expect((await leadEventStore().list("lo1"))[0]).toMatchObject({ duplicate: true });
    expect(await go({ ...good, email: "ana@realty.com" })).toMatchObject({ ok: false });
  });

  it("refuses a second send for a buyer still waiting, more than 10 a day, and a paused or other agent's workspace", async () => {
    await go();
    expect(await go()).toMatchObject({ ok: false, errors: { form: expect.stringContaining("haven't answered yet") } });
    for (let i = 0; i < 9; i++) expect((await go({ ...good, email: `b${i}@home.com`, phone: "" })).ok).toBe(true);
    expect(await go({ ...good, email: "late@home.com", phone: "" })).toMatchObject({ ok: false, errors: { form: REFERRAL.errors.many } });
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1", "paused"));
    expect(await go({ ...good, email: "p@home.com" })).toMatchObject({ ok: false, errors: { form: REFERRAL.errors.off } });
    const other: PartnerUser = { ...pu, id: "pu9" };
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1"));
    expect(await sendBuyer(other, ws(), { ...good, email: "q@home.com" }, null, NOW, send, notify)).toMatchObject({ ok: false });
  });

  it("keeps the referral when the email can't go (a stop on file), and says why to the loan officer", async () => {
    await contacts.put({ ...agentC("x", "lo1"), id: "old", kind: "contact", relationship: "lead", firstName: "Jo", lastName: "Park", email: "jo.park@home.com", agent: null } as unknown as Contact);
    await contacts.addConsent({ contactId: "old", channel: "email", purpose: "service", granted: false, evidence: "revoked", proof: "unsubscribed", at: NOW.toISOString(), actor: "x" });
    await contacts.addConsent({ contactId: "old", channel: "email", purpose: "marketing", granted: false, evidence: "revoked", proof: "unsubscribed", at: NOW.toISOString(), actor: "x" });
    const r = await go();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(sent).toHaveLength(0);
    expect(r.referral.emailed).toBe(false);
    expect(r.referral.emailNote).toBeTruthy();
  });

  it("the buyer's link: genuine, current and 30 days only; a new link retires the old one", async () => {
    const r = await go();
    if (!r.ok) throw new Error("not sent");
    const t = tokenOf(sent[0].text);
    expect(readConnectToken(t, NOW.getTime())).toEqual({ id: r.referral.id, version: 1 });
    expect(readConnectToken(t, NOW.getTime() + 31 * 86_400_000)).toBeNull();
    expect(readConnectToken(`${t.split(".")[0]}.forged`, NOW.getTime())).toBeNull();
    const v = await connectView(t, NOW.getTime());
    expect(v).toMatchObject({ agentName: "Ana Ruiz", loName: "Pat Lee", last4: "0142", shares: false, agentActive: true });
    expect(v?.loNmls).toBeTruthy();
    expect(v?.companyNmls).toBeTruthy();
    // "Send their link again": a new version, the old link is dead; not twice in a day; not after an answer.
    expect(await resendConnect(lo, r.referral.id, null, NOW, send)).toMatchObject({ ok: true });
    expect(await connectView(t, NOW.getTime())).toBeNull();
    const t2 = tokenOf(sent[1].text);
    expect(await connectView(t2, NOW.getTime())).not.toBeNull();
    expect(await resendConnect(lo, r.referral.id, null, NOW, send)).toMatchObject({ ok: false });
    expect(await resendConnect(lo2, r.referral.id, null, new Date(NOW.getTime() + 2 * 86_400_000), send)).toMatchObject({ ok: false, error: "No such buyer in your book." });
    expect(connectToken(r.referral, 0)).toBeTruthy();
  });

  it("records the buyer's own yes, per channel they ticked, as web_form consent with the words they saw; never ai_call", async () => {
    const r = await go({ ...good, phone: "" });
    if (!r.ok) throw new Error("not sent");
    const t = tokenOf(sent[0].text);
    const view = (await connectView(t, NOW.getTime()))!;
    expect(view.last4).toBeNull();
    expect(await answerConnect(t, { yes: "yes", channels: [] }, NOW)).toMatchObject({ ok: false, error: CONNECT.errors.none });
    expect(await answerConnect(t, { yes: "yes", channels: ["text"] }, NOW)).toMatchObject({ ok: false, error: CONNECT.errors.phone });
    expect(await answerConnect(t, { yes: "yes", channels: ["text", "email", "ai_call", "bogus"], phone: "206 321 0199", share: "yes" }, NOW)).toMatchObject({ ok: true, yes: true });
    const c = (await contacts.get(r.referral.contactId))!;
    expect(c.phone).toBe("+12063210199");
    const entries = await contacts.consents(c.id);
    expect(entries.map((e) => `${e.channel}:${e.purpose}:${e.evidence}:${e.granted}`).sort()).toEqual(["email:marketing:web_form:true", "email:service:web_form:true", "text:marketing:web_form:true", "text:service:web_form:true"]);
    for (const e of entries) {
      expect(e.actor).toBe(`buyer:${r.referral.id}`);
      expect(e.proof).toContain(CONNECT.consent(view.loName, view.company));
      expect(e.proof).toContain("chose Email, Text messages");
    }
    const s = summarize(entries);
    expect(s.call.service.granted).toBe(false);
    expect(s.ai_call.service.granted).toBe(false);
    const g = await gateFor(lo, c, "text", "service", NOW);
    expect(g.allowed, JSON.stringify(g)).toBe(true);
    // They said the agent may be kept updated: the D108 rule now shows the deal.
    expect(c.partnerUpdates).toMatchObject({ allowed: true, agentContactId: "ag1", by: `buyer:${r.referral.id}` });
    expect(sharesWith(c, partner("pp1", "lo1", "ag1"))).toBe(true);
    // Single use.
    expect(await answerConnect(t, { yes: "yes", channels: ["email"] }, NOW)).toMatchObject({ ok: false, error: CONNECT.answered });
  });

  it("No thanks: stops on a person this referral added; someone already in the book keeps what they had", async () => {
    const r = await go();
    if (!r.ok) throw new Error("not sent");
    expect(await answerConnect(tokenOf(sent[0].text), { yes: false }, NOW)).toMatchObject({ ok: true, yes: false });
    const c = (await contacts.get(r.referral.contactId))!;
    expect((await gateFor(lo, c, "email", "marketing", NOW)).allowed).toBe(false);
    expect((await gateFor(lo, c, "text", "service", NOW)).allowed).toBe(false);
    expect(c.partnerUpdates ?? null).toBeNull();

    await contacts.put({ ...agentC("x", "lo1"), id: "old", kind: "contact", relationship: "past_client", firstName: "Lu", lastName: "Ng", email: "lu@home.com", agent: null } as unknown as Contact);
    await contacts.addConsent({ contactId: "old", channel: "email", purpose: "marketing", granted: true, evidence: "written", proof: "signed", at: NOW.toISOString(), actor: "lo1@x.com" });
    const r2 = await go({ ...good, first: "Lu", last: "Ng", email: "lu@home.com", phone: "" });
    if (!r2.ok) throw new Error("not sent");
    await answerConnect(tokenOf(sent[1].text), { yes: false }, NOW);
    expect(summarize(await contacts.consents("old")).email.marketing.granted).toBe(true);
  });

  it("shows the agent only \"Sent\" until the buyer says they may be kept updated, never a no thanks, and never a count", async () => {
    const a = await go();
    const b = await go({ ...good, first: "Bo", last: "Day", email: "bo@home.com", phone: "" });
    if (!a.ok || !b.ok) throw new Error("not sent");
    let rows = await referralsForAgent(partner("pp1", "lo1", "ag1"), NOW);
    expect(rows.map((x) => x.label)).toEqual([REFERRAL.status.sent("Dec 2, 2026"), REFERRAL.status.sent("Dec 2, 2026")]);
    expect(rows.map((x) => x.name).sort()).toEqual(["Bo D.", "Jo P."]);
    // Jo: yes, without sharing → still "Sent". Bo: no thanks → still "Sent".
    await answerConnect(tokenOf(sent[0].text), { yes: true, channels: ["email"] }, NOW);
    await answerConnect(tokenOf(sent[1].text), { yes: false }, NOW);
    rows = await referralsForAgent(partner("pp1", "lo1", "ag1"), NOW);
    expect(rows.every((x) => x.label.startsWith("Sent"))).toBe(true);
    // Jo now shares with Ana (told the loan officer): said yes → talking (a reply) → the deal's milestone.
    const c = (await contacts.get(a.referral.contactId))!;
    await contacts.put({ ...c, partnerUpdates: { allowed: true, agentContactId: "ag1", proof: "said so", at: NOW.toISOString(), by: "lo1@x.com" } });
    const jo = async () => (await referralsForAgent(partner("pp1", "lo1", "ag1"), NOW)).find((x) => x.id === a.referral.id)!;
    expect((await jo()).label).toBe(REFERRAL.status.yes);
    await touchStore().add({ id: "t1", contactId: c.id, ownerUserId: "lo1", channel: "email", purpose: "service", direction: "in", body: "hi", status: "received", providerId: null, note: null, at: "2026-12-03T18:00:00Z", actor: "x" });
    expect((await jo()).label).toBe(REFERRAL.status.talking);
    const loan: Loan = { id: "L1", ownerUserId: "lo1", externalId: "L1", source: "arive", contactId: c.id, borrowerName: "x", purpose: "Purchase", loanType: null, amount: 450000, noteRate: 6.1, milestone: "Application Taken", milestoneAt: "2026-12-01T18:00:00Z", history: [], keyDates: { application: "2026-12-01", lockExpires: null, appraisal: null, clearToClose: null, closing: null }, agentName: null, closed: false, dead: false, updatedAt: "2026-12-02T18:00:00Z" };
    await pipelineStore().put(loan);
    expect(await jo()).toMatchObject({ label: "Application in", dealLoanId: "L1" });
    expect(JSON.stringify(await referralsForAgent(partner("pp1", "lo1", "ag1"), NOW))).not.toMatch(/450000|6\.1|jo\.park|No thanks|no thanks/);
  });

  it("the loan officer's side: own book only (an assistant sees theirs), counts per agent, Home until opened", async () => {
    const r = await go();
    if (!r.ok) throw new Error("not sent");
    expect((await referralsForBook(lo)).map((x) => x.referral.id)).toEqual([r.referral.id]);
    expect((await referralsForBook(assistant)).map((x) => x.referral.id)).toEqual([r.referral.id]);
    expect(await referralsForBook(lo2)).toEqual([]);
    expect(await referralForLo(lo2, r.referral.id)).toBeNull();
    expect((await buyerCounts("lo1")).get("pp1")).toBe(1);
    expect((await homeBuyers(lo, NOW)).map((x) => x.referral.id)).toEqual([r.referral.id]);
    const x = await referralForLo(assistant, r.referral.id, NOW);
    expect(x).toMatchObject({ agentName: "Ana Ruiz" });
    expect(await homeBuyers(lo, NOW)).toEqual([]);
  });
});
