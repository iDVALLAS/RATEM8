import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests, conciergeStore } from "@/lib/concierge/store";
import { MemoryAutomationStore, setAutomationStoreForTests, automationStore } from "@/lib/automations/store";
import { MemoryPipelineStore, setPipelineStoreForTests, pipelineStore, type Loan } from "@/lib/pipeline/store";
import { MemoryJourneyStore, setJourneyStoreForTests } from "@/lib/journey/store";
import { emptyFile, newMemoryLoaStore, setLoaStoreForTests, loaStore } from "@/lib/loa/store";
import { checkDraft } from "@/lib/concierge/guard";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { buildExport } from "@/lib/export/service";
import { MILESTONE_LABELS, NEXT_STEP, NOTICE, PORTAL } from "@/lib/content/partner-portal";
import { milestonesFor, otherBuyers, partnerCounts, sharedDeals, shortName, unreadFrom } from "./deals";
import { GENERAL, agentMessageIssue, loMessageIssue, markRead, postAgentMessage, postLoMessage, threadsFor } from "./messages";
import { NOTICE_STAGES, noticeWords, onPortalMilestone } from "./notices";
import { buildIcs, icalToken, icsFor, partnerForIcal, renewIcal } from "./ical";
import { newMemoryPartnerStore, partnerStore, setPartnerStoreForTests, type Partner, type PartnerUser } from "./store";
import type { Workspace } from "./service";

const NOW = new Date("2026-12-02T18:00:00Z"); // Wednesday, 10 AM Pacific
const TODAY = "2026-12-02";
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const assistant = user("as1", "assistant", { assistsUserId: "lo1" });

const base = { phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, leadSource: null, referredBy: null, notes: null, tags: [], loan: null, provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "" };
const agentC = (id: string, owner: string, first = "Ana", last = "Ruiz"): Contact => ({ ...base, id, firstName: first, lastName: last, email: `${id}@realty.com`, relationship: "agent", agent: { brokerage: "Ruiz Realty", units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: owner, kind: "agent" }) as unknown as Contact;
const buyer = (id: string, owner: string, first: string, last: string, share: string | null, allowed = true): Contact =>
  ({ ...base, id, firstName: first, lastName: last, email: `${id}@home.com`, relationship: "lead", agent: null, ownerUserId: owner, kind: "contact", partnerUpdates: share ? { allowed, agentContactId: share, proof: "said yes on the phone", at: NOW.toISOString(), by: "lo1@x.com" } : null }) as unknown as Contact;
const loanOf = (id: string, contactId: string, over: Partial<Loan> = {}): Loan => ({ id, ownerUserId: "lo1", externalId: id, source: "arive", contactId, borrowerName: "x", purpose: "Purchase", loanType: null, amount: 450000, noteRate: 6.125, milestone: "Application Taken", milestoneAt: "2026-11-20T18:00:00Z", history: [], keyDates: { application: "2026-11-20", lockExpires: null, appraisal: null, clearToClose: null, closing: "2026-12-20" }, agentName: null, closed: false, dead: false, updatedAt: "2026-12-01T18:00:00Z", ...over });
const settings = { textUpdates: false, icalVersion: 1 };
const partner = (id: string, owner: string, agentId: string, status: Partner["status"] = "active", userId: string | null = "pu1"): Partner => ({ id, ownerUserId: owner, agentContactId: agentId, partnerUserId: userId, email: `${agentId}@realty.com`, status, invitedAt: "2026-11-01T00:00:00Z", invitedBy: "lo1@x.com", joinedAt: "2026-11-02T00:00:00Z", lastSeenAt: null, inviteVersion: 1, settings });
const pu: PartnerUser = { id: "pu1", email: "ag1@realty.com", name: "Ana Ruiz", phone: null, licenseState: "WA", licenseNo: null, brokerage: "Ruiz Realty", createdAt: "", status: "active" };

type Sent = { to: string; subject: string; text: string };

describe("D108 shared deals: the milestones", () => {
  const loan = (over: Partial<Loan> = {}) => loanOf("L1", "b1", over);
  const done = (at: string) => ({ status: "done", at });

  it("reads each milestone and its date from the journey and the key dates, and says what's next", () => {
    const m = milestonesFor({ loan: loan({ keyDates: { application: "2026-11-20", lockExpires: null, appraisal: null, clearToClose: null, closing: null } }), steps: { "5": done("2026-11-01"), "2": done("2026-11-20"), "14A": done("2026-11-24") }, today: TODAY });
    expect(m.milestones.map((x) => [x.key, x.state, x.at])).toEqual([
      ["pre_approved", "done", "2026-11-01"],
      ["application", "done", "2026-11-20"],
      ["appraisal_ordered", "now", "2026-11-24"],
      ["appraisal_received", "next", null],
      ["conditional_approval", "next", null],
      ["clear_to_close", "next", null],
      ["closing_scheduled", "next", null],
      ["closed", "next", null],
    ]);
    expect(m.current).toBe("appraisal_ordered");
    expect(m.next).toBe(NEXT_STEP.appraisal_ordered);
    expect(m.next).toMatch(/usually 7–10 days/);
    expect(m.closingOn).toBeNull();
    for (const x of m.milestones) expect(x.label).toBe(MILESTONE_LABELS[x.key]);
  });

  it("hides Pre-approved when it never happened (a refinance), and shows a skipped milestone as done with no date", () => {
    const m = milestonesFor({ loan: loan({ purpose: "Refinance", keyDates: { application: "2026-11-20", lockExpires: null, appraisal: "2026-11-28", clearToClose: null, closing: "2026-12-20" } }), steps: { "2": done("2026-11-20"), "22": done("2026-12-01") }, today: TODAY });
    expect(m.milestones.map((x) => x.key)).not.toContain("pre_approved");
    const by = Object.fromEntries(m.milestones.map((x) => [x.key, x]));
    expect(by.appraisal_received).toMatchObject({ state: "done", at: "2026-11-28" });
    // The loan system went past conditional approval without a record of it.
    expect(by.conditional_approval).toMatchObject({ state: "done", at: null });
    expect(by.clear_to_close).toMatchObject({ state: "done", at: "2026-12-01" });
    expect(by.closing_scheduled).toMatchObject({ state: "now", at: "2026-12-20" });
    expect(m.closingOn).toBe("2026-12-20");
  });

  it("counts an appraisal date only once it has passed, and marks a closed loan closed", () => {
    const later = milestonesFor({ loan: loan({ keyDates: { application: null, lockExpires: null, appraisal: "2026-12-10", clearToClose: null, closing: null } }), steps: {}, today: TODAY });
    expect(later.current).toBeNull();
    expect(later.next).toBeNull();
    const closed = milestonesFor({ loan: loan({ closed: true, milestone: "Funded" }), steps: { "29": done("2026-12-01") }, today: TODAY });
    expect(closed.current).toBe("closed");
    expect(closed.milestones.at(-1)).toMatchObject({ key: "closed", state: "done", at: "2026-12-01" });
    expect(closed.closingOn).toBeNull();
  });

  it("shows a buyer as first name and last initial", () => {
    expect(shortName({ firstName: "Ann", lastName: "lee" })).toBe("Ann L.");
    expect(shortName({ firstName: "", lastName: "" })).toBe("Buyer");
    expect(shortName({ firstName: "Bo", lastName: null as unknown as string })).toBe("Bo");
  });
});

describe("D108 shared deals, messages, notices and the closings calendar", () => {
  let contacts: MemoryContactStore;
  let sent: Sent[];
  const send = async (m: Sent) => (sent.push(m), { ok: true, id: `em_${sent.length}` });
  const saved = { ...process.env };
  const ws = (): Workspace => ({ partner: partner("pp1", "lo1", "ag1"), lo, loFirst: "Pat" });

  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(new MemoryTouchStore());
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    setConciergeStoreForTests(new MemoryConciergeStore());
    setAutomationStoreForTests(new MemoryAutomationStore());
    setPipelineStoreForTests(new MemoryPipelineStore());
    setJourneyStoreForTests(new MemoryJourneyStore());
    setLoaStoreForTests(newMemoryLoaStore());
    setPartnerStoreForTests(newMemoryPartnerStore());
    resetMemoryCounters();
    for (const u of [lo, lo2, assistant]) await accounts.putUser(u);
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.MLO_NOTIFICATION_EMAIL = "n@example.com";
    process.env.CC_LINK_SECRET = "test-secret";
    delete process.env.PP_PORTAL;
    sent = [];
    // Ana (agent, Pat's book) and her buyers: Ann said yes, Bo named her without a yes, Cy said yes to someone else,
    // Di's loan lists Ana by name with no agent picked. Zed is in Sam's book and said yes to Sam's Ana.
    await contacts.put(agentC("ag1", "lo1"));
    await contacts.put(agentC("ag9", "lo1", "Max", "Pine"));
    await contacts.put(agentC("ag2", "lo2"));
    await contacts.put(buyer("b1", "lo1", "Ann", "Lee", "ag1"));
    await contacts.put(buyer("b2", "lo1", "Bo", "Kim", "ag1", false));
    await contacts.put(buyer("b3", "lo1", "Cy", "Fox", "ag9"));
    await contacts.put(buyer("b4", "lo1", "Di", "Orr", null));
    await contacts.put(buyer("z1", "lo2", "Zed", "Lu", "ag2"));
    for (const l of [loanOf("L1", "b1"), loanOf("L2", "b2"), loanOf("L3", "b3"), loanOf("L4", "b4", { agentName: "Ana Ruiz" }), loanOf("Z1", "z1", { ownerUserId: "lo2" })]) await pipelineStore().put(l);
    await partnerStore().putUser(pu);
    await partnerStore().putPartner(partner("pp1", "lo1", "ag1"));
    await partnerStore().putPartner(partner("pp2", "lo2", "ag2", "active", "pu2"));
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setAutomationStoreForTests, setPipelineStoreForTests, setJourneyStoreForTests, setLoaStoreForTests, setPartnerStoreForTests]) f(null);
  });

  const p1 = async () => (await partnerStore().partner("pp1"))!;

  it("shows an agent only the buyers who said yes to them, in the same book, with no amount, rate or full name", async () => {
    const deals = await sharedDeals(await p1(), NOW);
    expect(deals.map((d) => d.loanId)).toEqual(["L1"]);
    expect(deals[0]).toMatchObject({ name: "Ann L.", contactId: "b1", current: "application", next: NEXT_STEP.application, closingOn: "2026-12-20", closed: false });
    // A contract's closing date alone isn't "Closing scheduled": nothing after the application reads as passed.
    expect(deals[0].milestones.filter((x) => x.state === "done").map((x) => x.key)).toEqual([]);
    const json = JSON.stringify(deals);
    expect(json).not.toMatch(/450000|6\.125|Lee\b|@home\.com/);
    // Sam's Ana sees only Zed.
    expect((await sharedDeals((await partnerStore().partner("pp2"))!, NOW)).map((d) => d.loanId)).toEqual(["Z1"]);
  });

  it("drops the deal on the next view once the buyer takes back the yes, and shows nothing to a removed or invited partner", async () => {
    const ann = (await contacts.get("b1"))!;
    await contacts.put({ ...ann, partnerUpdates: { ...ann.partnerUpdates!, allowed: false } });
    expect(await sharedDeals(await p1(), NOW)).toEqual([]);
    await contacts.put(ann);
    expect(await sharedDeals({ ...(await p1()), status: "removed" }, NOW)).toEqual([]);
    expect(await sharedDeals({ ...(await p1()), status: "invited" }, NOW)).toEqual([]);
    // Paused: the loan officer still sees it on their side.
    expect(await sharedDeals({ ...(await p1()), status: "paused" }, NOW)).toHaveLength(1);
  });

  it("keeps a closed deal for 60 days, and never shows a dead one", async () => {
    await pipelineStore().put(loanOf("L1", "b1", { closed: true, milestone: "Funded", updatedAt: "2026-11-01T00:00:00Z" }));
    expect((await sharedDeals(await p1(), NOW))[0]).toMatchObject({ closed: true, current: "closed" });
    await pipelineStore().put(loanOf("L1", "b1", { closed: true, milestone: "Funded", updatedAt: "2026-09-01T00:00:00Z" }));
    expect(await sharedDeals(await p1(), NOW)).toEqual([]);
    await pipelineStore().put(loanOf("L1", "b1", { dead: true }));
    expect(await sharedDeals(await p1(), NOW)).toEqual([]);
  });

  it("counts, never names, the agent's other buyers without a yes", async () => {
    // Bo (named, no yes) and Di (the loan system lists Ana, no agent picked). Not Cy (said yes to Max), not Zed.
    expect(await otherBuyers(await p1(), NOW)).toBe(2);
    const counts = await partnerCounts([await p1(), { ...(await p1()), id: "ppX", status: "invited" }], NOW);
    expect(counts.get("pp1")).toEqual({ open: 1, unread: 0 });
    expect(counts.has("ppX")).toBe(false);
  });

  it("checks the loan officer's words: no rate, amount, private number, promise, referral reward or protected trait", () => {
    expect(loMessageIssue("The appraisal is ordered; I'll let you know when it's back.")).toBeNull();
    expect(loMessageIssue("")).toBe(PORTAL.messages.errors.empty);
    expect(loMessageIssue("x".repeat(1001))).toBe(PORTAL.messages.errors.long);
    expect(loMessageIssue("We locked at 6.25% today.")).toMatch(/rate/);
    expect(loMessageIssue("Their loan amount is $450,000.")).toMatch(/dollar amount/);
    expect(loMessageIssue("Their loan is 450,000 even.")).toMatch(/dollar amount/);
    expect(loMessageIssue("Her SSN is 123-45-6789")).toMatch(/Social Security/);
    expect(loMessageIssue("Good news: we promise you they'll close on time.")).toMatch(/promise/);
    expect(loMessageIssue("Send me more buyers and I'll give you a gift card for each referral.")).toMatch(/RESPA/);
    expect(loMessageIssue("They're expecting a baby so they need a bigger place.")).toMatch(/touches/);
  });

  it("checks the agent's words only for private numbers (they're stored as typed, never shown to a model)", () => {
    expect(agentMessageIssue("Any news on the appraisal?")).toBeNull();
    expect(agentMessageIssue("Their DOB is 01/02/1980")).toBe(PORTAL.messages.errors.sensitive);
    expect(agentMessageIssue("  ")).toBe(PORTAL.messages.errors.empty);
  });

  it("posts the loan officer's message in a shared deal's thread, emails the agent a notice with none of the words, at most every 30 minutes", async () => {
    const r = await postLoMessage(lo, "pp1", "L1", "Appraisal is back. Next is underwriting.", "https://loanm8.test", NOW, send);
    expect(r).toMatchObject({ ok: true, emailed: true, first: "Ana" });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("ag1@realty.com");
    expect(sent[0].text).not.toContain("Appraisal is back");
    expect(sent[0].text).toContain("Ann L.");
    expect(sent[0].text).toContain("https://loanm8.test/partner/messages?d=L1");
    const again = await postLoMessage(lo, "pp1", GENERAL, "Happy holidays.", "https://loanm8.test", new Date(NOW.getTime() + 60_000), send);
    expect(again).toMatchObject({ ok: true, emailed: false });
    expect(sent).toHaveLength(1);
    // An assistant writes in the loan officer's book.
    expect(await postLoMessage(assistant, "pp1", GENERAL, "Pat is out today; I'm covering.", null, NOW, send)).toMatchObject({ ok: true });
    const t = await threadsFor(await p1(), "agent", NOW);
    expect(t.deals[0].messages).toHaveLength(1);
    expect(t.deals[0].unread).toBe(1);
    expect(t.general.unread).toBe(2);
  });

  it("refuses a thread that isn't shared, another book's partner and a partner who isn't active", async () => {
    expect(await postLoMessage(lo, "pp1", "L2", "Hello", null, NOW, send)).toMatchObject({ ok: false, error: expect.stringMatching(/no longer shares/) });
    expect(await postLoMessage(lo, "pp1", "Z1", "Hello", null, NOW, send)).toMatchObject({ ok: false });
    expect(await postLoMessage(lo2, "pp1", GENERAL, "Hello", null, NOW, send)).toMatchObject({ ok: false, error: expect.stringMatching(/No such partner/) });
    expect(await postLoMessage(lo, "pp2", GENERAL, "Hello", null, NOW, send)).toMatchObject({ ok: false });
    await partnerStore().putPartner({ ...(await p1()), status: "paused" });
    expect(await postLoMessage(lo, "pp1", GENERAL, "Hello", null, NOW, send)).toMatchObject({ ok: false, error: expect.stringMatching(/paused/) });
    expect(await postLoMessage(lo, "pp1", GENERAL, "Rate is 6.5%", null, NOW, send)).toMatchObject({ ok: false });
    expect(sent).toHaveLength(0);
  });

  it("lets the agent write in General and their shared deals only, emails the loan officer without the words, and marks reads", async () => {
    const mails: { to: string; subject: string; text: string }[] = [];
    const mailer = async (m: { to: string; subject: string; text: string }) => (mails.push(m), true);
    expect(await postAgentMessage(pu, ws(), "L1", "Inspection went fine.", "https://loanm8.test", NOW, mailer)).toEqual({ ok: true });
    expect(await postAgentMessage(pu, ws(), "L2", "And Bo?", null, NOW, mailer)).toMatchObject({ ok: false });
    expect(await postAgentMessage(pu, ws(), GENERAL, "SSN 123-45-6789", null, NOW, mailer)).toMatchObject({ ok: false });
    expect(await postAgentMessage({ ...pu, id: "pu2" }, ws(), GENERAL, "Hi", null, NOW, mailer)).toMatchObject({ ok: false });
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe("lo1@x.com");
    expect(mails[0].text).not.toContain("Inspection");
    expect(mails[0].text).toContain("/mlo/partners/pp1#deal-L1");
    const msgs = await partnerStore().messages("pp1");
    expect(unreadFrom(msgs, "agent")).toBe(1);
    expect((await partnerCounts([await p1()], NOW)).get("pp1")).toEqual({ open: 1, unread: 1 });
    await markRead(await p1(), "lo", "L1", NOW);
    expect(unreadFrom(await partnerStore().messages("pp1"), "agent")).toBe(0);
  });

  it("hides a deal's thread once the buyer takes back the yes, but keeps the messages (and they're in Download everything)", async () => {
    await postLoMessage(lo, "pp1", "L1", "Appraisal ordered.", null, NOW, send);
    const ann = (await contacts.get("b1"))!;
    await contacts.put({ ...ann, partnerUpdates: { ...ann.partnerUpdates!, allowed: false } });
    const t = await threadsFor(await p1(), "agent", NOW);
    expect(t.deals).toEqual([]);
    expect(t.hidden).toBe(1);
    const r = await buildExport(lo, NOW);
    const names = unzipNames(r.file);
    expect(names.has("partner-portal-messages.csv")).toBe(true);
    expect(names.get("partner-portal-messages.csv")).toContain("Appraisal ordered.");
    // Not in another loan officer's download.
    expect(unzipNames((await buildExport(lo2, NOW)).file).get("partner-portal-messages.csv") ?? "").not.toContain("Appraisal ordered.");
  });

  it("writes milestone notices in fixed words that pass the email checks", () => {
    for (const stage of Object.keys(NOTICE_STAGES)) {
      const w = noticeWords(stage, "Ana", "Ann L.", "Pat");
      expect(w, stage).not.toBeNull();
      expect(checkDraft(w!.body, { names: ["Ana", "Ann L.", "Pat"] }).ok).toBe(true);
      expect(w!.body).not.toMatch(/\$|\d+\.\d+%|approved|guarantee/i);
    }
    expect(noticeWords("underwriting", "Ana", "Ann L.", "Pat")).toBeNull();
  });

  describe("milestone notices", () => {
    const moved = (milestone: string, over: Partial<Loan> = {}) => loanOf("L1", "b1", { milestone, ...over });
    const recipes = async (...ids: string[]) => automationStore().putSettings({ ...(await automationStore().settings("lo1")), ownerUserId: "lo1", enabled: ids });
    const mode = async (m: "auto" | "approve" | "off") => loaStore().putAutonomy({ ...(await loaStore().autonomy("lo1")), modes: { purchase: { agent_updates: m }, refi: { agent_updates: m } } });

    it("does nothing while the stage's agent update is off in Automations", async () => {
      expect(await onPortalMilestone(moved("Appraisal Ordered"), "Application Taken", NOW, { send })).toMatchObject({ kind: "none", why: expect.stringMatching(/off for this stage/) });
      expect(sent).toHaveLength(0);
    });

    it("puts an email draft on the Concierge desk under LO-Auth (the default), once per stage", async () => {
      await recipes("agent_appraisal");
      expect(await onPortalMilestone(moved("Appraisal Ordered"), "Application Taken", NOW, { send })).toEqual({ kind: "drafted" });
      const [d] = await conciergeStore().proposals("lo1");
      expect(d).toMatchObject({ contactId: "ag1", status: "pending", source: "automation", subject: NOTICE.subject("Ann L."), gate: { allowed: false, reason: NOTICE.emailInstead } });
      expect(d.body).toContain(NOTICE.line.appraisal);
      expect(await onPortalMilestone(moved("Appraisal Ordered"), "Application Taken", NOW, { send })).toMatchObject({ kind: "none", why: "already sent" });
      expect(sent).toHaveLength(0);
    });

    it("sends the email through the gate on Full-auto, with the portal link after the checked words", async () => {
      await recipes("agent_clear_to_close");
      await mode("auto");
      expect(await onPortalMilestone(moved("Clear to Close"), "Conditions", NOW, { send, origin: "https://loanm8.test" })).toEqual({ kind: "sent" });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ to: "ag1@realty.com", subject: NOTICE.subject("Ann L.") });
      expect(sent[0].text).toContain(NOTICE.line.clear_to_close);
      expect(sent[0].text).toContain("https://loanm8.test/partner/deals");
    });

    it("does nothing when the switch is Off, the stage didn't change, the stage doesn't notify, or there's no yes", async () => {
      await recipes("agent_appraisal", "agent_underwriting", "agent_application");
      // Off on this loan (the per-loan switch on its LOA strip).
      await loaStore().putFile({ ...emptyFile("L1", "lo1"), autonomy: { agent_updates: "off" } });
      expect(await onPortalMilestone(moved("Appraisal Ordered"), "Application Taken", NOW, { send })).toMatchObject({ kind: "none", why: expect.stringMatching(/switched off/) });
      await loaStore().putFile(emptyFile("L1", "lo1"));
      expect(await onPortalMilestone(moved("Appraisal Ordered"), "Appraisal ordered", NOW, { send })).toMatchObject({ kind: "none", why: "no new stage" });
      expect(await onPortalMilestone(moved("Submitted to Underwriting"), "Appraisal Ordered", NOW, { send })).toMatchObject({ kind: "none", why: expect.stringMatching(/doesn't notify/) });
      // Bo named Ana without a yes.
      expect(await onPortalMilestone(loanOf("L2", "b2", { milestone: "Appraisal Ordered" }), "Application Taken", NOW, { send })).toMatchObject({ kind: "none", why: expect.stringMatching(/no yes/) });
      // Cy said yes to Max, who isn't in the portal.
      expect(await onPortalMilestone(loanOf("L3", "b3", { milestone: "Appraisal Ordered" }), "Application Taken", NOW, { send })).toMatchObject({ kind: "none", why: expect.stringMatching(/not in the portal/) });
      expect(await conciergeStore().proposals("lo1")).toEqual([]);
    });

    it("does nothing while the loan officer's portal is off", async () => {
      await recipes("agent_appraisal");
      await partnerStore().putLoPortal({ id: "lo1", off: true, updatedAt: NOW.toISOString(), updatedBy: "lo1@x.com" });
      expect(await onPortalMilestone(moved("Appraisal Ordered"), "Application Taken", NOW, { send })).toMatchObject({ kind: "none", why: "portal off" });
    });
  });

  describe("the closings calendar", () => {
    it("opens only with a genuine, current link to an active workspace", async () => {
      const t = icalToken(await p1())!;
      expect((await partnerForIcal(t))?.id).toBe("pp1");
      expect(await partnerForIcal(`${t.slice(0, -2)}xx`)).toBeNull();
      expect(await partnerForIcal("nope")).toBeNull();
      // "Make a new link" stops the old one.
      const next = await renewIcal(await p1());
      expect(next.settings.icalVersion).toBe(2);
      expect(await partnerForIcal(t)).toBeNull();
      expect((await partnerForIcal(icalToken(next)))?.id).toBe("pp1");
      // Paused: no feed.
      await partnerStore().putPartner({ ...next, status: "paused" });
      expect(await partnerForIcal(icalToken(next))).toBeNull();
      // Another secret: no feed.
      process.env.CC_LINK_SECRET = "other";
      expect(await partnerForIcal(icalToken(next))).toBeNull();
    });

    it("holds an all-day event per shared closing date and nothing else about the loan", async () => {
      const ics = await icsFor(await p1(), "Pat", NOW);
      expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
      expect(ics).toContain("DTSTART;VALUE=DATE:20261220\r\n");
      expect(ics).toContain("DTEND;VALUE=DATE:20261221\r\n");
      expect(ics).toContain(`SUMMARY:${PORTAL.closings.eventTitle("Ann L.")}`);
      expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
      expect(ics).not.toMatch(/450000|6\.125|Bo K|Kim|Lee\b/);
      expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    });

    it("escapes text and folds long lines", () => {
      const ics = buildIcs({ calName: "A, B; C", events: [{ uid: "u1", date: "2026-12-31", title: "x".repeat(120), note: "line\nnext" }, { uid: "bad", date: "soon", title: "t", note: "n" }], now: NOW });
      expect(ics).toContain("X-WR-CALNAME:A\\, B\\; C");
      expect(ics).toContain("DESCRIPTION:line\\nnext");
      expect(ics).toContain("DTEND;VALUE=DATE:20270101");
      expect(ics).not.toContain("UID:bad");
      for (const line of ics.split("\r\n")) expect(line.length).toBeLessThanOrEqual(75);
    });
  });
});

/** Our own zips back, by name (local headers). */
function unzipNames(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString("utf8");
    const body = buf.subarray(p + 30 + nameLen + extra, p + 30 + nameLen + extra + size);
    out.set(name, (method === 8 ? inflateRawSync(body) : Buffer.from(body)).toString("utf8"));
    p += 30 + nameLen + extra + size;
  }
  return out;
}
