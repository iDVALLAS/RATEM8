import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { setCompanyCountForTests } from "@/lib/accounts/company";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { recordConsent } from "@/lib/contacts/service";
import { MemoryTouchStore, setTouchStoreForTests, touchStore } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryPipelineStore, setPipelineStoreForTests } from "@/lib/pipeline/store";
import { MemoryExpenseStore, setExpenseStoreForTests } from "@/lib/expenses/store";
import { MemoryCampaignStore, setCampaignStoreForTests } from "@/lib/campaigns/store";
import { MemoryAutomationStore, setAutomationStoreForTests } from "@/lib/automations/store";
import { todayFor } from "@/lib/today/facts";
import { cardsFor } from "@/lib/today/rank";
import { summarize } from "@/lib/contacts/service";
import { writeForContact, type WriteCall } from "@/lib/concierge/write";
import { drumUp, floatFacts } from "@/lib/concierge/float/service";
import { floatPageOf } from "@/lib/concierge/float/pages";
import { checkTemplate, myValues } from "@/lib/templates/service";
import { reviewMessage } from "./compliance";
import { BIRTHDAY_PLAYBOOKS, playbookById } from "./playbooks";
import { runTeam, sendDueMoves, type Senders } from "./runner";
import { saveTeamSettings, sendDraft, setPlaybook } from "./service";
import { MemoryTeamStore, setTeamStoreForTests, teamStore } from "./store";

/** Wednesday Dec 2 2026, 10 AM Pacific. */
const NOW = new Date("2026-12-02T18:00:00Z");
const lo: User = { id: "lo1", email: "lo1@x.com", name: "Pat Moss", role: "lo", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
let n = 0;
const person = (over: Partial<Contact>): Contact => ({
  firstName: "X", lastName: "Lee", email: null, phone: null, phone2: null, street: "1 Main St", city: "Seattle", state: "WA", zip: "98101", relationship: "past_client", tags: [], notes: null, loan: null, agent: null,
  id: `c_bday${String(++n).padStart(4, "0")}`, ownerUserId: "lo1", kind: "contact", provenance: "personal", locked: false, source: "import: book.csv", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  dnc: { onList: false, checkedAt: "2026-11-30T00:00:00Z", source: "test" }, ...over,
});
type Sent = { channel: string; contactId: string; subject?: string; body: string };
const senders = (log: Sent[]): Senders => ({
  text: async (_a, contactId, body) => (log.push({ channel: "text", contactId, body }), { ok: true }),
  email: async (_a, contactId, subject, body) => (log.push({ channel: "email", contactId, subject, body }), { ok: true }),
});
const settingsOn = { enabled: true, sources: [] as string[], area: "the Eastside", dailySends: 20, gifts: false, giftCapDollars: 0, goals: {} };
const today = { month: 12, day: 2 };

let contacts: MemoryContactStore;
let ids: Record<string, string>;
const saved = { ...process.env };
beforeEach(async () => {
  contacts = new MemoryContactStore();
  const accounts = new MemoryAccountStore();
  setContactStoreForTests(contacts);
  setAccountStoreForTests(accounts);
  setTouchStoreForTests(new MemoryTouchStore());
  setConciergeStoreForTests(new MemoryConciergeStore());
  setPipelineStoreForTests(new MemoryPipelineStore());
  setExpenseStoreForTests(new MemoryExpenseStore());
  setTeamStoreForTests(new MemoryTeamStore());
  setCampaignStoreForTests(new MemoryCampaignStore());
  setAutomationStoreForTests(new MemoryAutomationStore());
  setCompanyCountForTests(1);
  // Texting is set up (the platform's keys and a shared Messaging Service); the senders below stand in for Twilio and email.
  process.env.TWILIO_ACCOUNT_SID = "AC" + "0".repeat(32);
  process.env.TWILIO_AUTH_TOKEN = "t";
  process.env.TWILIO_MESSAGING_SERVICE_SID = "MG123";
  process.env.RESEND_API_KEY = "re_test";
  process.env.LOANM8_FROM_EMAIL = "hello@example.com";
  await accounts.putUser(lo);
  const people = [
    person({ firstName: "Ann", email: "ann@x.com", phone: "+12065550101", birthday: today }),
    person({ firstName: "Bo", email: "bo@x.com", phone: "+12065550102", birthday: today }), // said stop
    person({ firstName: "Cy", email: "cy@x.com", phone: "+12065550103", birthday: today, dnc: { onList: true, checkedAt: "2026-11-30T00:00:00Z", source: "national" } }),
    person({ firstName: "Dee", email: "dee@x.com", phone: "+12065550104", birthday: today, locked: true, provenance: "prior_employer" }),
    person({ firstName: "Eve", email: "eve@x.com", phone: "+12065550105", birthday: today, provenance: "prior_employer" }), // released, still a previous employer's list
    person({ firstName: "Fay", email: "fay@x.com", phone: "+12065550106", birthday: today }), // a hard life event in her latest text
    person({ firstName: "Gus", email: "gus@realty.example", phone: "+12065550107", birthday: today, kind: "agent", relationship: "agent" }),
    person({ firstName: "Hal", email: "hal@x.com", phone: "+12065550108", birthday: { month: 12, day: 3 } }),
    person({ firstName: "Ivy", email: "ivy@x.com", phone: "+12065550109", birthday: { month: 2, day: 29 } }),
    person({ firstName: "Jo", email: "jo@x.com", phone: "+12065550110", birthday: today }), // no permission at all
  ];
  for (const c of people) await contacts.put(c);
  ids = Object.fromEntries(people.map((c) => [c.firstName, c.id]));
  // Recent permission (older permission needs a reassigned-numbers check first).
  const at = new Date("2026-11-20T00:00:00Z");
  for (const who of ["Ann", "Bo", "Cy", "Dee", "Eve", "Fay", "Gus", "Hal", "Ivy"])
    for (const channel of ["email", "text", "call"] as const) for (const purpose of ["service", "marketing"] as const) await recordConsent(lo, ids[who], { channel, purpose, granted: true, evidence: "written", proof: "loan application" }, at);
  await recordConsent(lo, ids.Bo, { channel: "text", purpose: "marketing", granted: false, evidence: "revoked", proof: "replied STOP" }, new Date("2026-11-01T00:00:00Z"));
  await touchStore().add({ id: "t_fay1", contactId: ids.Fay, ownerUserId: "lo1", channel: "text", purpose: "service", direction: "in", body: "Sorry, I was laid off last week", status: "received", providerId: null, note: null, at: "2026-11-28T18:00:00Z", actor: "fay" });
});
afterEach(() => {
  process.env = { ...saved };
  for (const f of [setContactStoreForTests, setAccountStoreForTests, setTouchStoreForTests, setConciergeStoreForTests, setPipelineStoreForTests, setExpenseStoreForTests, setTeamStoreForTests, setCampaignStoreForTests, setAutomationStoreForTests, setCompanyCountForTests]) f(null);
});

const bdayMoves = async (status: "open" | "sent" | "dismissed" | "any" = "any") => (await teamStore().moves("lo1", { status, limit: 500 })).filter((m) => m.key.startsWith("bday:"));
const who = (id: string | null) => Object.entries(ids).find(([, v]) => v === id)?.[0];

describe("D102 the birthday playbooks", () => {
  it("are Marketing's, plain and warm, start unapproved, and pass Compliance for clients and agents", () => {
    for (const id of Object.values(BIRTHDAY_PLAYBOOKS)) {
      const p = playbookById(id)!;
      expect(p.agent).toBe("marketing");
      expect(reviewMessage(p.body, p.subject, "client")).toEqual({ ok: true });
      expect(reviewMessage(p.body, p.subject, "agent")).toEqual({ ok: true });
      expect(checkTemplate(p.body, p.subject).ok).toBe(true);
      expect(`${p.subject} ${p.body}`).not.toMatch(/rate|%|\$|offer|free|gift|promise|guarantee|\b(age|old|turning)\b/i);
    }
    expect(playbookById("birthday-email")).toMatchObject({ channel: "email", subject: "Happy birthday, {first}", body: "Hi {first},\n\nHappy birthday! I hope the year ahead is a great one.\n\n{myFirst}" });
    expect(playbookById("birthday-text")).toMatchObject({ channel: "text", body: "Happy birthday, {first}! Hope it's a great one. {myFirst}" });
  });
});

describe("D102 sending on the day", () => {
  it("unapproved: drafts only, for exactly the people the contact rules allow (never a stop, DNC, hold, previous employer, hardship lane or no permission)", async () => {
    await saveTeamSettings(lo, settingsOn, NOW);
    await runTeam(lo, NOW);
    const moves = await bdayMoves();
    expect(moves.every((m) => m.kind === "draft" && m.agent === "marketing")).toBe(true);
    // Jo has no permission on file, but the gate allows email to a past client (with its way to stop); no text without a yes.
    expect(moves.map((m) => `${who(m.contactId)}:${m.channel}`).sort()).toEqual(["Ann:email", "Ann:text", "Gus:email", "Gus:text", "Jo:email"]);
    const log: Sent[] = [];
    expect(await sendDueMoves(lo, NOW, senders(log))).toMatchObject({ sent: 0 });
    expect(log).toEqual([]);
  });

  it("approved: email and text go through the senders on the day, agents get the same plain words, once a year", async () => {
    await saveTeamSettings(lo, settingsOn, NOW);
    for (const id of Object.values(BIRTHDAY_PLAYBOOKS)) expect(await setPlaybook(lo, id, true, NOW)).toEqual({ ok: true });
    await runTeam(lo, NOW);
    const log: Sent[] = [];
    // Two runs at once: the claim makes sure each note goes once.
    await Promise.all([sendDueMoves(lo, NOW, senders(log)), sendDueMoves(lo, NOW, senders(log))]);
    expect(log.map((s) => `${who(s.contactId)}:${s.channel}`).sort()).toEqual(["Ann:email", "Ann:text", "Gus:email", "Gus:text", "Jo:email"]);
    expect(log.find((s) => who(s.contactId) === "Ann" && s.channel === "email")).toMatchObject({ subject: "Happy birthday, Ann", body: `Hi Ann,\n\nHappy birthday! I hope the year ahead is a great one.\n\n${myValues(lo).myFirst}` });
    expect(log.find((s) => who(s.contactId) === "Gus" && s.channel === "text")!.body).toBe(`Happy birthday, Gus! Hope it's a great one. ${myValues(lo).myFirst}`);
    // Again later the same day, and again the next morning: nothing more.
    await runTeam(lo, new Date(NOW.getTime() + 2 * 3_600_000));
    await sendDueMoves(lo, new Date(NOW.getTime() + 2 * 3_600_000), senders(log));
    expect(log).toHaveLength(5);
    await runTeam(lo, new Date(NOW.getTime() + 86_400_000));
    await sendDueMoves(lo, new Date(NOW.getTime() + 86_400_000), senders(log));
    // The next morning only Hal (Dec 3) gets his.
    expect(log.slice(5).map((s) => `${who(s.contactId)}:${s.channel}`).sort()).toEqual(["Hal:email", "Hal:text"]);
    expect((await bdayMoves("sent")).length).toBe(7);
  });

  it("the daily cap counts birthdays; past it the rest become drafts for the loan officer", async () => {
    await saveTeamSettings(lo, { ...settingsOn, dailySends: 2 }, NOW);
    for (const id of Object.values(BIRTHDAY_PLAYBOOKS)) await setPlaybook(lo, id, true, NOW);
    await runTeam(lo, NOW);
    const log: Sent[] = [];
    await sendDueMoves(lo, NOW, senders(log));
    expect(log).toHaveLength(2);
    const open = await bdayMoves("open");
    expect(open).toHaveLength(3);
    expect(open.every((m) => m.kind === "draft" && /limit/.test(m.note))).toBe(true);
    // The loan officer's own Send still goes through the gate, and still once.
    expect(await sendDraft(lo, open[0].id, NOW, senders(log))).toEqual({ ok: true });
    expect(log).toHaveLength(3);
  });

  it("a text waits for calling hours (the same day), and is never sent a day late", async () => {
    const early = new Date("2026-12-02T13:00:00Z"); // 5 AM Pacific
    await saveTeamSettings(lo, settingsOn, early);
    for (const id of Object.values(BIRTHDAY_PLAYBOOKS)) await setPlaybook(lo, id, true, early);
    await runTeam(lo, early);
    const log: Sent[] = [];
    await sendDueMoves(lo, early, senders(log));
    expect(log.filter((s) => s.channel === "text")).toEqual([]);
    expect((await bdayMoves("open")).filter((m) => m.channel === "text" && m.kind === "send").length).toBe(2);
    // The next day the waiting texts are dropped, not sent.
    await sendDueMoves(lo, new Date("2026-12-03T18:00:00Z"), senders(log));
    expect(log.filter((s) => s.channel === "text")).toEqual([]);
    expect((await bdayMoves("dismissed")).filter((m) => m.channel === "text").every((m) => /passed/.test(m.note))).toBe(true);
  });

  it("Feb 29 birthdays fall on Feb 28 in a year without one", async () => {
    const feb28 = new Date("2027-02-28T18:00:00Z");
    await saveTeamSettings(lo, settingsOn, feb28);
    await runTeam(lo, feb28);
    expect((await bdayMoves()).map((m) => who(m.contactId))).toEqual(expect.arrayContaining(["Ivy"]));
  });

  it("a channel that isn't set up plans nothing (a birthday is never used up on a send that can't go)", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.TWILIO_ACCOUNT_SID;
    await saveTeamSettings(lo, settingsOn, NOW);
    await runTeam(lo, NOW);
    expect(await bdayMoves()).toEqual([]);
  });

  it("nothing when the loan officer turns birthdays off", async () => {
    await saveTeamSettings(lo, { ...settingsOn, birthdays: false }, NOW);
    await runTeam(lo, NOW);
    expect(await bdayMoves()).toEqual([]);
  });
});

describe("D102 Home's Who to reach", () => {
  it("a Birthday today card for people you may call, with the Call button; it says when a note went out", async () => {
    const { cards } = await todayFor(lo, NOW);
    const b = cards.filter((c) => c.kind === "birthday");
    // Bo said stop; Dee is on hold; Fay's best reason today is her reply waiting. A written yes to calls is what lets Cy
    // (on the do-not-call list) be called; the gate decides.
    expect(b.map((c) => c.name).sort()).toEqual(["Ann Lee", "Cy Lee", "Eve Lee", "Gus Lee", "Jo Lee"]);
    expect(b[0]).toMatchObject({ next: "call", reason: "Call to say happy birthday." });
    expect(b.find((c) => c.name === "Ann Lee")!.title).toBe("Birthday today: Ann Lee");
    await saveTeamSettings(lo, settingsOn, NOW);
    for (const id of Object.values(BIRTHDAY_PLAYBOOKS)) await setPlaybook(lo, id, true, NOW);
    await runTeam(lo, NOW);
    await sendDueMoves(lo, NOW, senders([]));
    const after = (await todayFor(lo, NOW)).cards.find((c) => c.kind === "birthday" && c.name === "Ann Lee")!;
    expect(after.reason).toBe("Birthday note sent · call to say happy birthday");
  });

  it("ranks below a reply waiting and above a home anniversary", () => {
    const c = person({ firstName: "Kim", phone: "+12065550111", birthday: today, loan: { closedOn: "2020-12-03", amount: null, noteRate: null } });
    const cards = cardsFor({ contact: c, consent: summarize([]), last: null, birthday: { callable: true, sent: false } }, NOW, null).sort((a, b) => b.score - a.score);
    expect(cards.map((x) => x.kind)).toEqual(["birthday", "anniversary", "ask_permission"]);
    const reply = cardsFor({ contact: c, consent: summarize([]), last: { direction: "in", at: NOW.toISOString(), body: "hi" }, birthday: { callable: true, sent: false } }, NOW, null).sort((a, b) => b.score - a.score);
    expect(reply[0].kind).toBe("reply");
    expect(cardsFor({ contact: c, consent: summarize([]), last: null, birthday: { callable: false, sent: false } }, NOW, null).some((x) => x.kind === "birthday")).toBe(false);
  });
});

describe("D102 the AI never gets the birthday", () => {
  it("Write it with M8's Birthday pick says only that today is their birthday", async () => {
    let prompt = "";
    const call: WriteCall = async (_s, _schema, user) => ((prompt = user), { json: JSON.stringify({ subject: "Happy birthday", body: "Hi Ann,\n\nHappy birthday! I hope you have a great day." }), stop: "end_turn" });
    await writeForContact(lo, ids.Ann, "email", { topic: "birthday", ask: "" }, { now: NOW, call });
    expect(prompt).toMatch(/Today is their birthday\./);
    expect(prompt).not.toMatch(/December|Dec\b|12-02|12\/2|\bmonth\b|"day"/i);
    await writeForContact(lo, ids.Hal, "email", { topic: "birthday", ask: "" }, { now: NOW, call });
    expect(prompt).not.toMatch(/Today is their birthday/);
  });

  it("the floating Concierge counts today's and this week's birthdays (counts only)", async () => {
    const f = await floatFacts(lo, floatPageOf("/mlo"), NOW);
    // Clients with a birthday today that the team hasn't written to yet: Ann, Bo, Cy, Eve, Fay, Jo (Dee is on hold; Gus is an agent).
    expect(f.birthdays).toBe(6);
    expect(f.birthdaysWeek).toBe(8);
    const d = await drumUp(lo, NOW);
    expect(d.ok && d.items.find((x) => x.key === "birthdays")).toMatchObject({ count: 8, title: "8 birthdays this week" });
    await saveTeamSettings(lo, settingsOn, NOW);
    await runTeam(lo, NOW);
    // The team made notes for Ann and Jo (and Gus, an agent): the batch is left with Bo, Cy, Eve and Fay, whom the batch's own checks then skip.
    expect((await floatFacts(lo, floatPageOf("/mlo"), NOW)).birthdays).toBe(4);
  });
});
