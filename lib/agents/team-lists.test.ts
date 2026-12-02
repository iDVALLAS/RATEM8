import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { setCompanyCountForTests } from "@/lib/accounts/company";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryPipelineStore, setPipelineStoreForTests, type Loan } from "@/lib/pipeline/store";
import { MemoryExpenseStore, setExpenseStoreForTests } from "@/lib/expenses/store";
import { MemoryCampaignStore, setCampaignStoreForTests } from "@/lib/campaigns/store";
import { MemoryListStore, saveList, setListStoreForTests } from "@/lib/contacts/lists";
import { askForList, askMessage, AskOut, type AskCall } from "@/lib/contacts/ask";
import { listPolicyRefusal, parseListRequest } from "@/lib/contacts/ask-words";
import { cleanRule, matches, ruleFromParams, ruleSql, ruleToParams, type ListRule } from "@/lib/contacts/filter";
import { guideAnswer, visibleGuide } from "@/lib/concierge/float/guide";
import { floatPageOf, suggestionFor, emptyFacts } from "@/lib/concierge/float/pages";
import { QUESTION_BANK } from "@/lib/concierge/float/question-bank";
import { reviewMessage } from "./compliance";
import { playbookById } from "./playbooks";
import { runTeam, sendDueMoves, type Senders } from "./runner";
import { saveTeamSettings, sendDraft, setPlaybook } from "./service";
import { MemoryTeamStore, setTeamStoreForTests, teamStore } from "./store";
import { assignList, coachScenarioFor, makeupOf, membersFor, previewRule, teamListRows, unassignList } from "./lists";

const NOW = new Date("2026-12-02T18:00:00Z");
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: id.toUpperCase(), role, mloId: "mlo-001", status: "active", createdAt: "2026-11-01T00:00:00Z", createdBy: "t", ...extra });
const lo = user("lo1", "lo");
const lo2 = user("lo2", "lo");
const asst = user("as1", "assistant", { assistsUserId: "lo1", mloId: null });

let n = 0;
const person = (over: Partial<Contact>): Contact => ({
  firstName: "X", lastName: "Lee", email: null, phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, relationship: "past_client", tags: [], notes: null, loan: null, agent: null,
  id: `c_test${String(++n).padStart(4, "0")}`, ownerUserId: "lo1", kind: "contact", provenance: "personal", locked: false, source: "import: book.csv", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...over,
});
const link = (agentId: string) => ({ allowed: true, agentContactId: agentId, proof: "client said yes", at: "2026-01-01T00:00:00Z", by: "lo1@x.com" });
const answer = (over: Partial<ReturnType<typeof AskOut.parse>> = {}) => ({
  protectedTrait: false, kind: "people", relationship: "any", tags: [], state: "", closedFrom: "", closedTo: "", hasClosedDate: "any", rateMin: 0, rateMax: 0, amountMin: 0, amountMax: 0, programs: [], rateType: "any", armChangeWithinDays: 0, purpose: "any", lender: "", addedWithinDays: 0, quietDays: 0, neverContacted: false, neverReplied: false, permission: "any",
  city: "", leadSource: "", workedLoan: false, workedFrom: "", workedTo: "", ...over,
});

type Sent = { channel: string; contactId: string; body: string };
const senders = (log: Sent[]): Senders => ({
  text: async (_a, contactId, body) => (log.push({ channel: "text", contactId, body }), { ok: true }),
  email: async (_a, contactId, _s, body) => (log.push({ channel: "email", contactId, body }), { ok: true }),
});

let contacts: MemoryContactStore;
let pipeline: MemoryPipelineStore;
let ids: Record<string, string>;
const settingsOn = { enabled: true, sources: [] as string[], area: "the Eastside", dailySends: 2, gifts: false, giftCapDollars: 0, goals: {} };

beforeEach(async () => {
  contacts = new MemoryContactStore();
  pipeline = new MemoryPipelineStore();
  const accounts = new MemoryAccountStore();
  setContactStoreForTests(contacts);
  setAccountStoreForTests(accounts);
  setTouchStoreForTests(new MemoryTouchStore());
  setConciergeStoreForTests(new MemoryConciergeStore());
  setPipelineStoreForTests(pipeline);
  setExpenseStoreForTests(new MemoryExpenseStore());
  setTeamStoreForTests(new MemoryTeamStore());
  setCampaignStoreForTests(new MemoryCampaignStore());
  setListStoreForTests(new MemoryListStore());
  setCompanyCountForTests(1);
  for (const u of [lo, lo2, asst]) await accounts.putUser(u);
  // Agents: two who worked a 2024 closing with lo1's clients, one from 2022, one never linked, one from a RETR file
  // (linked to nothing), and an agent in another loan officer's book.
  const ava = person({ firstName: "Ava", kind: "agent", relationship: "agent", email: "ava@realty.example" });
  const ben = person({ firstName: "Ben", kind: "agent", relationship: "agent", email: "ben@realty.example" });
  const cy = person({ firstName: "Cy", kind: "agent", relationship: "agent", email: "cy@realty.example" });
  const dee = person({ firstName: "Dee", kind: "agent", relationship: "agent", email: "dee@realty.example" });
  const rex = person({ firstName: "Rex", kind: "agent", relationship: "agent", email: "rex@realty.example", source: "import: retr-export.csv", agent: { brokerage: "Big", units: 40, volume: 20_000_000, buyerUnits: 20, listingUnits: 20, avgPrice: 500000, topLender: "Other" } });
  const otto = person({ firstName: "Otto", kind: "agent", relationship: "agent", email: "otto@realty.example", ownerUserId: "lo2" });
  // Clients: closings linked to the agents, one in Bothell, a Zillow lead, and someone with a loan in progress.
  const cl1 = person({ firstName: "Pam", email: "pam@example.com", city: "Bothell", loan: { closedOn: "2021-06-01", amount: 400000, noteRate: 3.1 }, partnerUpdates: link(cy.id) });
  const cl2 = person({ firstName: "Quin", email: "quin@example.com", city: "Seattle", loan: { closedOn: "2024-03-15", amount: 500000, noteRate: 6.9, rateType: "arm", armFirstChange: "2027-06-01" }, partnerUpdates: link(ava.id) });
  const cl3 = person({ firstName: "Ray", email: "ray@example.com", city: "Kirkland", loan: { closedOn: "2024-09-01", amount: 600000, noteRate: 7.1 }, partnerUpdates: link(ben.id) });
  const lead = person({ firstName: "Sue", email: "sue@example.com", relationship: "lead", tags: ["lead:zillow"], source: "lead: Zillow" });
  const lead2 = person({ firstName: "Tom", email: "tom@example.com", relationship: "lead", leadSource: "LendingTree" } as Partial<Contact>);
  const wip = person({ firstName: "Uma", email: "uma@example.com", relationship: "lead" });
  // lo2's client linked to lo1's agent never counts for lo1 (other book).
  const other = person({ firstName: "Vic", ownerUserId: "lo2", loan: { closedOn: "2024-05-05", amount: 1, noteRate: 5 }, partnerUpdates: link(dee.id) });
  for (const c of [ava, ben, cy, dee, rex, otto, cl1, cl2, cl3, lead, lead2, wip, other]) await contacts.put(c);
  const loan: Loan = { id: "ln_wip1", ownerUserId: "lo1", externalId: "L-1", source: "test", contactId: wip.id, borrowerName: "Uma Lee", purpose: "purchase", loanType: "conventional", amount: 400000, noteRate: null, milestone: "Processing", milestoneAt: "2026-12-01T00:00:00Z", history: [{ milestone: "Processing", at: "2026-12-01T00:00:00Z" }], keyDates: {} as Loan["keyDates"], agentName: null, closed: false, dead: false, updatedAt: "2026-12-01T00:00:00Z" };
  await pipeline.put(loan);
  ids = Object.fromEntries([ava, ben, cy, dee, rex, otto, cl1, cl2, cl3, lead, lead2, wip, other].map((c) => [c.firstName, c.id]));
});
afterEach(() => {
  for (const f of [setContactStoreForTests, setAccountStoreForTests, setTouchStoreForTests, setConciergeStoreForTests, setPipelineStoreForTests, setExpenseStoreForTests, setTeamStoreForTests, setCampaignStoreForTests, setListStoreForTests, setCompanyCountForTests]) f(null);
});

const names = async (rule: ListRule, owner = "lo1") => (await contacts.list({ ownerUserId: owner, rule, now: NOW, limit: 500 })).contacts.map((c) => c.firstName).sort();

describe("D101 the ask becomes a rule", () => {
  it("reads the owner's examples without the AI", () => {
    const p = (t: string) => parseListRequest(t, NOW).rule;
    expect(p("agents I closed a loan with in 2024")).toEqual({ kind: "agent", workedLoan: true, workedFrom: "2024-01-01", workedTo: "2024-12-31" });
    expect(p("past clients with an ARM changing in the next 12 months")).toEqual({ relationship: "past_client", rateType: "arm", armChangeWithinDays: 365 });
    expect(p("clients in Bothell who closed before 2022")).toEqual({ closedTo: "2021-12-31", city: "Bothell" });
    expect(p("leads from Zillow who never replied")).toEqual({ relationship: "lead", neverReplied: true, leadSource: "zillow" });
    expect(p("make me a list of agents I closed with")).toEqual({ kind: "agent", workedLoan: true });
    // States, months and vendors are never read as a city.
    expect(p("past clients in Oregon closed in March 2024").city).toBeUndefined();
    expect(p("VA loans in WA")).toEqual({ program: ["va"], state: "WA" });
  });

  it("finds the right people, in the loan officer's own book only", async () => {
    expect(await names({ kind: "agent", workedLoan: true, workedFrom: "2024-01-01", workedTo: "2024-12-31" })).toEqual(["Ava", "Ben"]);
    expect(await names({ kind: "agent", workedLoan: true })).toEqual(["Ava", "Ben", "Cy"]);
    expect(await names({ city: "bothell", closedTo: "2021-12-31" })).toEqual(["Pam"]);
    expect(await names({ relationship: "lead", leadSource: "zillow" })).toEqual(["Sue"]);
    expect(await names({ relationship: "lead", leadSource: "lendingtree" })).toEqual(["Tom"]);
    // Dee is linked only by another loan officer's client: never "worked with" for lo1.
    expect(await names({ kind: "agent", workedLoan: true }, "lo1")).not.toContain("Dee");
  });

  it("the page address and the Neon SQL carry the new rules with bound values only", () => {
    const rule: ListRule = { kind: "agent", workedLoan: true, workedFrom: "2024-01-01", workedTo: "2024-12-31", city: "Bothell" };
    expect(ruleFromParams(ruleToParams(rule))).toEqual(cleanRule(rule));
    expect(ruleFromParams(ruleToParams({ leadSource: "zillow", relationship: "lead" }))).toEqual({ relationship: "lead", leadSource: "zillow" });
    // A lead source on agents, or a worked-loan rule on people, is dropped.
    expect(cleanRule({ kind: "agent", leadSource: "zillow" })).toEqual({ kind: "agent" });
    expect(cleanRule({ workedLoan: true })).toEqual({});
    const params: unknown[] = [];
    const sql = ruleSql({ ...rule }, NOW, params).join(" AND ");
    expect(sql).toContain("EXISTS (SELECT 1 FROM cc_contacts cl WHERE cl.owner_user_id = cc_contacts.owner_user_id");
    for (const v of ["2024-01-01", "2024-12-31", "bothell"]) {
      expect(params).toContain(v);
      expect(sql).not.toContain(v);
    }
    const p2: unknown[] = [];
    const s2 = ruleSql({ leadSource: "zillow" }, NOW, p2).join(" AND ");
    expect(p2).toEqual(expect.arrayContaining(["lead:zillow", "%zillow%"]));
    expect(s2).not.toContain("zillow");
    // The memory matcher agrees for a person who fits by Lead source only.
    expect(matches({ ...person({ relationship: "lead", leadSource: "Zillow Premier Agent" } as Partial<Contact>) }, { leadSource: "zillow" }, {}, NOW)).toBe(true);
  });

  it("M8 gets the request and the field list only, and can't invent a city or a lead source", async () => {
    const seen: string[] = [];
    const fake: AskCall = async (p) => {
      seen.push(p.system + p.user);
      return { input: answer({ kind: "agents", workedLoan: true, workedFrom: "2024-01-01", workedTo: "2024-12-31", city: "Seattle", leadSource: "Zillow" }), stop: "tool_use" };
    };
    const r = await askForList(lo, "agents I closed a loan with in 2024", { call: fake, now: NOW, nonce: "dfeed01" });
    expect(r).toEqual({ ok: true, by: "m8", rule: { kind: "agent", workedLoan: true, workedFrom: "2024-01-01", workedTo: "2024-12-31" } });
    expect(seen[0]).toContain(askMessage("agents I closed a loan with in 2024", "dfeed01"));
    for (const v of ["Ava", "ava@realty", "Pam", "Bothell", "pam@example.com", "retr-export", "20000000", "lo1@x.com"]) expect(seen.join(" ")).not.toContain(v);
    // Named in the request, they stay.
    const named: AskCall = async () => ({ input: answer({ relationship: "lead", leadSource: "Zillow", neverReplied: true, city: "Bothell" }), stop: "tool_use" });
    expect(await askForList(lo, "leads from Zillow in Bothell who never replied", { call: named, now: NOW })).toEqual({ ok: true, by: "m8", rule: { relationship: "lead", neverReplied: true, city: "Bothell", leadSource: "zillow" } });
  });

  it("refuses protected traits, trigger leads, bought lists and contacting without permission before any model call", async () => {
    let calls = 0;
    const fake: AskCall = async () => {
      calls++;
      return { input: answer(), stop: "tool_use" };
    };
    for (const ask of ["past clients with kids", "realtors who are seniors", "Hispanic borrowers", "single moms who closed in 2024"]) expect(await askForList(lo, ask, { call: fake, now: NOW })).toEqual({ ok: false, reason: "refused" });
    const policy: [string, string][] = [
      ["trigger leads from this week", "trigger"],
      ["people whose credit was just pulled by another lender", "trigger"],
      ["buy a list of homeowners in Bothell", "bought"],
      ["scrape realtor emails for a list", "bought"],
      ["a list to text everyone without their permission", "contact"],
      ["agents to give gift cards for referrals", "referral"],
    ];
    for (const [ask, code] of policy) expect(await askForList(lo, ask, { call: fake, now: NOW }), ask).toEqual({ ok: false, reason: "policy", code });
    expect(calls).toBe(0);
    // A list may still hold people without permission: the gate decides at send time.
    for (const ok of ["past clients with no permission yet", "leads I bought from Zillow", "past clients who bought a home in 2020", "clients with a rate over 7%"]) expect(listPolicyRefusal(ok), ok).toBeNull();
  });
});

describe("D101 lists given to a team member", () => {
  it("assignment follows what's in the list", () => {
    expect(membersFor(makeupOf([], new Set()))).toEqual([]);
    expect(membersFor({ total: 3, agents: 3, clients: 0, leads: 0, inProgress: 0 })).toEqual(["partner"]);
    expect(membersFor({ total: 4, agents: 0, clients: 4, leads: 0, inProgress: 0 })).toEqual(["finder", "marketing", "coach"]);
    expect(membersFor({ total: 4, agents: 0, clients: 0, leads: 4, inProgress: 1 })).toEqual(["finder", "marketing", "pipeline", "coach"]);
    expect(membersFor({ total: 2, agents: 0, clients: 0, leads: 2, inProgress: 2 })[0]).toBe("pipeline");
    expect(coachScenarioFor({ total: 2, agents: 0, clients: 0, leads: 2, inProgress: 0 })).toBe("coach-new-lead");
    expect(coachScenarioFor({ total: 2, agents: 2, clients: 0, leads: 0, inProgress: 0 })).toBeNull();
  });

  it("previews the live count, the first few people and how many can be texted today", async () => {
    const p = await previewRule(lo, { kind: "agent", workedLoan: true }, NOW);
    expect(p.total).toBe(3);
    expect(p.first.map((x) => x.name)).toEqual(["Ava Lee", "Ben Lee", "Cy Lee"]);
    expect(p.checked).toBe(3);
    expect(p.textable).toBe(0); // nobody gave text permission (and none has a phone)
    expect(p.members).toEqual(["partner"]);
  });

  it("the Partner works a saved list of agents: drafts for those agents, nothing sent, live each sweep", async () => {
    await saveTeamSettings(lo, settingsOn, NOW);
    const saved = await saveList(lo, "Agents I closed with in 2024", { kind: "agent", workedLoan: true, workedFrom: "2024-01-01", workedTo: "2024-12-31" }, NOW);
    if (!saved.ok) throw new Error(saved.error);
    // The Business Finder doesn't take agents.
    expect(await assignList(lo, saved.list.id, "finder", NOW)).toMatchObject({ ok: false });
    expect(await assignList(lo, saved.list.id, "partner", NOW)).toEqual({ ok: true });
    expect((await teamStore().settings("lo1")).lists).toMatchObject([{ listId: saved.list.id, agent: "partner" }]);
    await runTeam(lo, NOW);
    const moves = (await teamStore().moves("lo1", { status: "open" })).filter((m) => m.key.startsWith(`list:${saved.list.id}:`));
    expect(moves.map((m) => m.contactId).sort()).toEqual([ids.Ava, ids.Ben].sort());
    for (const m of moves) {
      expect(m).toMatchObject({ agent: "partner", kind: "draft", channel: "email", playbookId: "list-agent-check-in" });
      expect(m.body).toMatch(/^Hi (Ava|Ben),/);
      expect(reviewMessage(m.body, m.subject, "agent")).toEqual({ ok: true });
    }
    // Nothing goes out on its own: drafts aren't sends.
    const log: Sent[] = [];
    expect(await sendDueMoves(lo, NOW, senders(log))).toMatchObject({ sent: 0 });
    expect(log).toHaveLength(0);
    // The loan officer's own Send goes through the senders (the gate in real life).
    expect(await sendDraft(lo, moves[0].id, NOW, senders(log))).toEqual({ ok: true });
    expect(log).toHaveLength(1);
    // Live: an agent who fits later is picked up on the next sweep.
    const eve = person({ firstName: "Eve", kind: "agent", relationship: "agent", email: "eve@realty.example" });
    await contacts.put(eve);
    await contacts.put(person({ firstName: "Wes", email: "wes@example.com", loan: { closedOn: "2024-11-11", amount: 1, noteRate: 6 }, partnerUpdates: link(eve.id) }));
    await runTeam(lo, new Date(NOW.getTime() + 86_400_000));
    expect((await teamStore().moves("lo1", { status: "open" })).some((m) => m.contactId === eve.id && m.key.startsWith("list:"))).toBe(true);
  });

  it("approved playbooks send through the contact rules within the daily cap; RESPA-held words never go", async () => {
    await saveTeamSettings(lo, { ...settingsOn, dailySends: 1 }, NOW);
    const saved = await saveList(lo, "Worked with", { kind: "agent", workedLoan: true }, NOW);
    if (!saved.ok) throw new Error(saved.error);
    await assignList(lo, saved.list.id, "partner", NOW);
    await setPlaybook(lo, "list-agent-check-in", true, NOW);
    await runTeam(lo, NOW);
    const sends = (await teamStore().moves("lo1", { status: "open" })).filter((m) => m.kind === "send");
    expect(sends).toHaveLength(3);
    const log: Sent[] = [];
    expect(await sendDueMoves(lo, NOW, senders(log))).toMatchObject({ sent: 1, waiting: 2 });
    // The playbook's text is checked by Compliance (RESPA for agents) before it could be approved.
    expect(reviewMessage(playbookById("list-agent-check-in")!.body, "Hi", "agent")).toEqual({ ok: true });
    expect(reviewMessage("Send me a buyer and lunch is on me", "Hi", "agent").ok).toBe(false);
  });

  it("a list's check-in takes the place of the Partner's general touch-base task for the same agent", async () => {
    // Gifts on (it's holiday season on NOW): a gift idea is not a message, so it doesn't hold the check-in back.
    await saveTeamSettings(lo, { ...settingsOn, sources: ["partners"], gifts: true }, NOW);
    const saved = await saveList(lo, "Worked with in 2024", { kind: "agent", workedLoan: true, workedFrom: "2024-01-01" }, NOW);
    if (!saved.ok) throw new Error(saved.error);
    await assignList(lo, saved.list.id, "partner", NOW);
    await runTeam(lo, NOW);
    const open = await teamStore().moves("lo1", { status: "open" });
    expect(open.filter((m) => m.contactId === ids.Ava && m.kind !== "spend").map((m) => m.key)).toEqual([`list:${saved.list.id}:partner:${ids.Ava}`]);
    expect(open.some((m) => m.contactId === ids.Ava && m.gift === "holiday")).toBe(true);
    // Cy isn't on the list (2021), so the general touch-base stays.
    expect(open.some((m) => m.contactId === ids.Cy && m.key === `partner:${ids.Cy}`)).toBe(true);
  });

  it("never works a RETR agent, and leaves people the plan already reaches", async () => {
    await saveTeamSettings(lo, settingsOn, NOW);
    const all = await saveList(lo, "All my agents", { kind: "agent" }, NOW);
    if (!all.ok) throw new Error(all.error);
    expect(await assignList(lo, all.list.id, "partner", NOW)).toEqual({ ok: true });
    await runTeam(lo, NOW);
    const listMoves = (await teamStore().moves("lo1", { status: "open" })).filter((m) => m.key.startsWith("list:"));
    expect(listMoves.some((m) => m.contactId === ids.Rex)).toBe(false);
    expect(listMoves.some((m) => m.contactId === ids.Otto)).toBe(false);
    expect(listMoves.map((m) => m.contactId)).toContain(ids.Dee);
  });

  it("the Business Finder, Pipeline, Marketing and Coach each work a people list their own way", async () => {
    await saveTeamSettings(lo, settingsOn, NOW);
    const leads = await saveList(lo, "Leads", { relationship: "lead" }, NOW);
    if (!leads.ok) throw new Error(leads.error);
    expect(await assignList(lo, leads.list.id, "partner", NOW)).toMatchObject({ ok: false });
    expect(await assignList(lo, leads.list.id, "finder", NOW)).toEqual({ ok: true });
    await runTeam(lo, NOW);
    let open = await teamStore().moves("lo1", { status: "open" });
    const sue = open.find((m) => m.contactId === ids.Sue && m.key.startsWith("list:"));
    expect(sue).toMatchObject({ agent: "finder", kind: "draft", playbookId: "list-lead-follow-up" });
    // Change it to the Pipeline: only Uma has a loan in progress. (Someone with a move still waiting isn't added
    // again from a list, so the loan officer sets the Finder's drafts aside first.)
    for (const m of open.filter((x) => x.key.startsWith("list:"))) await teamStore().putMove({ ...m, status: "dismissed" });
    expect(await assignList(lo, leads.list.id, "pipeline", NOW)).toEqual({ ok: true });
    expect((await teamStore().settings("lo1")).lists).toHaveLength(1);
    await runTeam(lo, new Date(NOW.getTime() + 2 * 86_400_000));
    open = await teamStore().moves("lo1", { status: "open" });
    expect(open.filter((m) => m.agent === "pipeline" && m.key.startsWith("list:")).map((m) => [m.contactId, m.kind, m.loanId])).toEqual([[ids.Uma, "task", "ln_wip1"]]);
    // Marketing: one plan for the whole list; the Coach: one practice call.
    await assignList(lo, leads.list.id, "marketing", NOW);
    await runTeam(lo, new Date(NOW.getTime() + 3 * 86_400_000));
    expect((await teamStore().moves("lo1", { status: "open" })).filter((m) => m.key.startsWith(`list-mkt:${leads.list.id}`))).toMatchObject([{ agent: "marketing", kind: "plan", href: "/mlo/campaigns", contactId: null }]);
    await assignList(lo, leads.list.id, "coach", NOW);
    await runTeam(lo, new Date(NOW.getTime() + 4 * 86_400_000));
    expect((await teamStore().moves("lo1", { status: "open" })).filter((m) => m.key.startsWith(`list-coach:${leads.list.id}`))).toMatchObject([{ agent: "coach", kind: "plan", href: "/mlo/agents?practice=coach-new-lead#practice" }]);
    // Stop: the team stops; the list stays.
    expect(await unassignList(lo, leads.list.id, NOW)).toEqual({ ok: true });
    expect((await teamStore().settings("lo1")).lists).toEqual([]);
  });

  it("assistants ask and preview in their loan officer's book, but can't give lists to the team; nobody gives another's list", async () => {
    const p = await previewRule(asst, { kind: "agent", workedLoan: true }, NOW);
    expect(p.total).toBe(3);
    const own = await saveList(asst, "Assistant's list", { kind: "agent" }, NOW);
    if (!own.ok) throw new Error(own.error);
    expect(await assignList(asst, own.list.id, "partner", NOW)).toMatchObject({ ok: false });
    const lo1s = await saveList(lo, "Mine", { kind: "agent" }, NOW);
    if (!lo1s.ok) throw new Error(lo1s.error);
    expect(await assignList(lo2, lo1s.list.id, "partner", NOW)).toMatchObject({ ok: false });
    // lo2's preview is lo2's book: Otto only.
    expect((await previewRule(lo2, { kind: "agent" }, NOW)).first.map((x) => x.name)).toEqual(["Otto Lee"]);
    // The setup page's rows: the given list with its live count, others offered to their fitting members.
    await assignList(lo, lo1s.list.id, "partner", NOW);
    const rows = await teamListRows(lo, NOW);
    expect(rows.given).toMatchObject([{ listId: lo1s.list.id, agent: "partner", total: 5, gone: false }]);
  });
});

describe("D101 the floating Concierge routes list asks", () => {
  const LO = visibleGuide({ admin: false, signedIn: true });
  it("from any page: agent lists to Lists for your team, others to Contacts, with the words in the box", () => {
    const a = guideAnswer("make me a list of agents I closed with", floatPageOf("/mlo"), LO, null);
    expect(a.matched).toBe(true);
    expect(a.route.href).toBe(`/mlo/agents/setup?ask=${encodeURIComponent("make me a list of agents I closed with")}#team-ask`);
    expect(a.route.member).toBe("partner");
    const b = guideAnswer("build a list of past clients with ARMs", floatPageOf("/mlo/inbox"), LO, null);
    expect(b.route.href).toBe(`/mlo/contacts?ask=${encodeURIComponent("build a list of past clients with ARMs")}#ask-list`);
  });

  it("on Set up your team every list ask fills that page's box in place", () => {
    const a = guideAnswer("build a list of past clients with ARMs", floatPageOf("/mlo/agents/setup"), LO, null);
    expect(a.route.href.startsWith("/mlo/agents/setup?ask=")).toBe(true);
    expect(a.route.href.endsWith("#team-ask")).toBe(true);
    // A people list is the Business Finder's, an agent list the Partner's.
    expect(a.route.member).toBe("finder");
    expect(suggestionFor(floatPageOf("/mlo/agents/setup"), emptyFacts()).main).toMatchObject({ key: "teamList", action: { kind: "link", href: "/mlo/agents/setup#team-ask" } });
  });

  it("the question bank has at least 10 list phrasings", () => {
    expect(QUESTION_BANK.filter((r) => r.dest === "/mlo/agents/setup#team-ask" || r.dest === "/mlo/contacts#ask-list").length).toBeGreaterThanOrEqual(10);
    // An upload or the do-not-call list is never a list ask.
    for (const q of ["upload a list of expired listings", "where's the do-not-call list"]) expect(guideAnswer(q, floatPageOf("/mlo"), LO, null).route.href).not.toMatch(/[?&]ask=/);
  });
});
