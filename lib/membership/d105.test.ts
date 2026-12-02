import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { visibleDests } from "@/app/mlo/nav";
import { guideAnswer, OWNER_ONLY_GUIDE, ownerOnlyAsk, visibleGuide } from "@/lib/concierge/float/guide";
import { floatPageOf } from "@/lib/concierge/float/pages";
import { QUESTION_BANK } from "@/lib/concierge/float/question-bank";
import { askFloat } from "@/lib/concierge/float/service";
import { floatCopy as F } from "@/lib/content/concierge-float";
import { TIERS } from "@/lib/content/membership-tiers";
import { newMemoryReportStore, setReportStoreForTests } from "@/lib/pilot/store";
import { reportsFor, submitReport, triageReport, pilotOverview } from "@/lib/pilot/service";
import { sendPilotInvites, inviteToken, INVITE_TTL_MS } from "@/lib/pilot/invite";
import { newMemorySignUpStore, setSignUpStoreForTests, signUpStore } from "@/lib/registry/store";
import { resetRegistryForTests } from "@/lib/registry/cache";
import { AI_PLANS, resetExtraMlosForTests } from "@/lib/config";
import { approveSignUp, submitSignUp, type SignUpForm } from "@/lib/registry/service";
import { pilotLine } from "@/lib/digest";
import { setMember } from "./service";
import { memberExtras, MemoryMembershipStore, membershipStore, NeonMembershipStore, setMembershipStoreForTests, statusOf, type Member } from "./store";
import { daysSince, moveToPaid, myTier, pacificDay, pilotEnded, pilotsEndedCount, putOnPilot, setPilotEnd, startInvitedPilot, tierRows, validDay } from "./tiers";

/**
 * D105: Pilot and the Launch checklist are the owner's alone, and the owner records each loan officer as Pilot or
 * Paid (information only; nothing charges a card).
 */

const NOW = new Date("2026-12-02T18:00:00Z"); // 10 AM Pacific, Dec 2
const mk = (id: string, role: User["role"], name: string, extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name, role, mloId: null, status: "active", createdAt: "2026-01-01T00:00:00Z", createdBy: "system", ...extra });
const owner = mk("own", "owner", "Olive Owner");
const lead = mk("lead", "team_lead", "Tay Lead");
const a = mk("a", "lo", "Avery A");
const b = mk("b", "lo", "Blake B");
const asst = mk("s", "assistant", "Sam S");
const gone = mk("g", "lo", "Gale G", { status: "disabled" });

let accounts: MemoryAccountStore;
const saved = { ...process.env };
beforeEach(async () => {
  accounts = new MemoryAccountStore();
  setAccountStoreForTests(accounts);
  setMembershipStoreForTests(new MemoryMembershipStore());
  setReportStoreForTests(newMemoryReportStore());
  resetMemoryCounters();
  for (const u of [owner, lead, a, b, asst, gone]) await accounts.putUser(u);
});
afterEach(() => {
  process.env = { ...saved };
  setAccountStoreForTests(null);
  setMembershipStoreForTests(null);
  setReportStoreForTests(null);
  vi.unstubAllGlobals();
});

describe("D105 Pilot and the Launch checklist are the owner's", () => {
  const keys = (o: Parameters<typeof visibleDests>[0]) => visibleDests(o).map((d) => d.key);

  it("a team lead's menu has no Pilot or Launch checklist, and keeps every other admin page", () => {
    const leadKeys = keys({ admin: true, owner: false, signedIn: true });
    expect(leadKeys).not.toContain("pilot");
    expect(leadKeys).not.toContain("launch");
    for (const k of ["signups", "team", "network", "texting", "setup", "pricing", "voice", "training"]) expect(leadKeys).toContain(k);
    // Owner-only pages never show unless the caller says this is the owner.
    expect(keys({ admin: true, signedIn: true })).not.toContain("pilot");
  });

  it("the owner (and the shared login) get both", () => {
    const own = keys({ admin: true, owner: true, signedIn: true });
    expect(own).toContain("pilot");
    expect(own).toContain("launch");
    const basic = keys({ admin: true, owner: true, signedIn: false });
    expect(basic).toContain("pilot");
    expect(basic).toContain("launch");
  });

  it("only the owner sees every report, triages, or invites to the pilot; a team lead sees their own reports", async () => {
    const send = async () => true;
    await submitReport(a, { kind: "broken", message: "Approve does nothing", path: "/mlo" }, NOW, send);
    await submitReport(lead, { kind: "idea", message: "Bigger buttons", path: "/mlo" }, NOW, send);
    expect((await reportsFor(lead)).map((r) => r.userId)).toEqual(["lead"]);
    expect(await reportsFor(owner)).toHaveLength(2);
    const r = (await reportsFor(owner)).find((x) => x.userId === "a")!;
    expect(await triageReport(lead, r.id, "seen", "", NOW, send)).toMatchObject({ ok: false });
    expect(await triageReport(owner, r.id, "seen", "", NOW, send)).toMatchObject({ ok: true });
    expect(await pilotOverview(lead)).toEqual([]);
    expect((await pilotOverview(owner)).length).toBeGreaterThan(0);
    process.env.CC_LINK_SECRET = "test-secret";
    expect(await sendPilotInvites(lead, "ann@example.com", "https://cc.example", NOW.getTime(), send)).toMatchObject({ ok: false, error: expect.stringMatching(/owner/) });
  });

  it("the Concierge tells a team lead only the owner sees them, with no link; the owner gets the page", async () => {
    const ref = floatPageOf("/mlo/welcome");
    const LEAD = visibleGuide({ admin: true, owner: false, signedIn: true });
    expect(LEAD.some((g) => g.ownerOnly)).toBe(false);
    expect(OWNER_ONLY_GUIDE.map((g) => g.key).sort()).toEqual(["launch", "pilot"]);
    const rows = QUESTION_BANK.filter((r) => r.dest === "/mlo/pilot" || r.dest === "/mlo/launch");
    expect(rows.length).toBeGreaterThanOrEqual(6);
    const LO = visibleGuide({ admin: false, signedIn: true });
    for (const row of rows) {
      expect(ownerOnlyAsk(row.q, ref, LEAD)?.href, row.q).toBe(row.dest);
      expect(ownerOnlyAsk(row.q, ref, LO)?.href, row.q).toBe(row.dest);
      const got = guideAnswer(row.q, ref, LEAD);
      expect(got.matched && ["pilot", "launch"].includes(got.route.key), row.q).toBe(false);
    }
    // No other question in the bank is caught (a loan officer or team lead never gets a wrong "only the owner").
    for (const row of QUESTION_BANK.filter((r) => !["/mlo/pilot", "/mlo/launch"].includes(r.dest) && !r.after)) {
      expect(ownerOnlyAsk(row.q, ref, LO), row.q).toBeNull();
      expect(ownerOnlyAsk(row.q, ref, LEAD), row.q).toBeNull();
    }
    expect(ownerOnlyAsk("when does my texting go live", ref, LO)).toBeNull();
    expect(ownerOnlyAsk("approve new loan officer sign-ups", ref, LEAD)).toBeNull();
    expect(ownerOnlyAsk("my membership", ref, LO)).toBeNull();

    process.env.CC_CONCIERGE_FLOAT = "true";
    const asLead = await askFloat(lead, "open the launch checklist", "/mlo", { now: NOW, call: null });
    expect(asLead).toMatchObject({ ok: true, by: "refused", handoff: null, lines: [F.ask.ownerOnly("Launch checklist")] });
    const asLo = await askFloat(a, "open the pilot reports", "/mlo", { now: NOW, call: null });
    expect(asLo).toMatchObject({ ok: true, by: "refused", handoff: null, lines: [F.ask.ownerOnly("Pilot")] });
    const asOwner = await askFloat(owner, "open the launch checklist", "/mlo", { now: NOW, call: null });
    expect(asOwner).toMatchObject({ ok: true, handoff: { href: "/mlo/launch" } });
  });
});

describe("D105 Pilot or Paid (information only)", () => {
  it("prices the tiers in one place: Standard $99 and Unlimited $199 a month (owner 2026-12-02)", () => {
    expect(AI_PLANS.capped.priceCents).toBe(9900);
    expect(AI_PLANS.unlimited.priceCents).toBe(19900);
    expect(TIERS.planPick(AI_PLANS.capped.label, AI_PLANS.capped.priceCents)).toBe("Standard · $99/month");
    expect(TIERS.planPick(AI_PLANS.unlimited.label, AI_PLANS.unlimited.priceCents)).toBe("Unlimited · $199/month");
  });

  it("knows calendar days and when a pilot has ended", () => {
    expect(validDay("2026-02-28")).toBe(true);
    expect(validDay("2026-02-31")).toBe(false);
    expect(validDay("0202-01-01")).toBe(false);
    expect(daysSince("2026-11-29", "2026-12-02")).toBe(3);
    expect(pacificDay(new Date("2026-12-02T06:00:00Z"))).toBe("2026-12-01");
    expect(pilotEnded({ status: "pilot", pilotEnds: "2026-12-01" }, "2026-12-02")).toBe(true);
    expect(pilotEnded({ status: "pilot", pilotEnds: "2026-12-02" }, "2026-12-02")).toBe(false);
    expect(pilotEnded({ status: "pilot" }, "2026-12-02")).toBe(false);
    expect(pilotEnded({ status: "paid", pilotEnds: "2026-01-01" }, "2026-12-02")).toBe(false);
    expect(statusOf(null)).toBe("paid");
    expect(statusOf({})).toBe("paid");
  });

  it("members from before D105 read as paid and keep everything", async () => {
    await setMember(owner, a.id, { area: "Eastside, WA", feeDollars: 99, recruitedBy: null, joinedOn: "2026-01-01" }, NOW);
    const rows = await tierRows(owner, NOW);
    expect(rows.find((r) => r.userId === "a")).toMatchObject({ status: "paid", recorded: true, feeCents: 9900, planLabel: "Standard", paidFrom: null });
    expect(await myTier(a)).toEqual({ status: "paid", planLabel: "Standard", planPriceCents: 9900, feeCents: 9900, pilotEnds: null, ended: false, from: "2026-01-01" });
  });

  it("puts a paid loan officer on pilot at $0, keeps their fee, and Move to paid offers it again", async () => {
    await setMember(owner, a.id, { area: "Eastside, WA", feeDollars: 99, recruitedBy: null, joinedOn: "2026-01-01", plan: "unlimited" }, NOW);
    expect(await putOnPilot(owner, [a.id], { plan: "capped", ends: "2027-01-15" }, NOW)).toMatchObject({ ok: true, count: 1 });
    const m = (await membershipStore().member(a.id))!;
    expect(m).toMatchObject({ status: "pilot", feeCents: 0, priorFeeCents: 9900, pilotEnds: "2027-01-15", plan: "capped", area: "Eastside, WA", joinedOn: "2026-01-01" });
    const row = (await tierRows(owner, NOW)).find((r) => r.userId === "a")!;
    expect(row).toMatchObject({ status: "pilot", pilotEnds: "2027-01-15", endedDaysAgo: null, feeCents: 0, suggestedFeeCents: 9900 });
    expect(await myTier(a)).toMatchObject({ status: "pilot", pilotEnds: "2027-01-15", feeCents: 0 });
    expect(TIERS.minePilot("2027-01-15")).toBe("Pilot · ends Jan 15, 2027");
    expect(TIERS.minePilot(null)).toBe("Pilot · no end date set");
    expect(TIERS.minePilot("2026-11-20", true)).toBe("Pilot · ended Nov 20, 2026");
    expect(TIERS.minePilotPlan("Standard", 9900)).toBe("Standard · $0 while on pilot (Standard is $99/month)");
    expect(await myTier(a, new Date("2027-01-20T18:00:00Z"))).toMatchObject({ status: "pilot", ended: true });

    // The owner's table edits on Membership don't drop the pilot.
    await setMember(owner, a.id, { area: "Eastside, WA", feeDollars: 0, recruitedBy: null, joinedOn: "2026-01-01" }, NOW);
    expect(await membershipStore().member(a.id)).toMatchObject({ status: "pilot", pilotEnds: "2027-01-15", priorFeeCents: 9900 });

    expect(await moveToPaid(owner, [a.id], { plan: "unlimited", fee: "149", from: "2027-01-16" }, NOW)).toEqual({ ok: true, count: 1, names: ["Avery A"] });
    const paid = (await membershipStore().member(a.id))!;
    expect(paid).toMatchObject({ status: "paid", feeCents: 14900, plan: "unlimited", paidFrom: "2027-01-16", area: "Eastside, WA", joinedOn: "2026-01-01" });
    expect(paid.pilotEnds).toBeUndefined();
    expect(await myTier(a)).toEqual({ status: "paid", planLabel: "Unlimited", planPriceCents: 19900, feeCents: 14900, pilotEnds: null, ended: false, from: "2027-01-16" });
    expect(TIERS.minePaid("Standard", 9900, "2026-01-15")).toBe("Standard · $99/month from Jan 15, 2026");
    const audit = await accounts.recentAudit(20);
    const e = audit.find((x) => x.action === "membership.paid")!;
    expect(e.detail).toEqual({ userId: "a", plan: "unlimited", feeCents: 14900 });
  });

  it("moves a batch to paid with one tier, fee and date; one id it can't manage refuses all", async () => {
    await putOnPilot(owner, [a.id, b.id], { plan: "capped", ends: "" }, NOW);
    expect(await moveToPaid(owner, [a.id, b.id, asst.id], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [a.id, gone.id], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [a.id, owner.id], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [a.id, "nobody"], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [a.id, "x;drop"], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    for (const id of [a.id, b.id]) expect(statusOf(await membershipStore().member(id))).toBe("pilot");
    expect(await moveToPaid(owner, [a.id, b.id], { plan: "capped", fee: "$99.00", from: "2026-12-02" }, NOW)).toMatchObject({ ok: true, count: 2 });
    for (const id of [a.id, b.id]) expect(await membershipStore().member(id)).toMatchObject({ status: "paid", feeCents: 9900, paidFrom: "2026-12-02" });
  });

  it("checks the fields: a fee is required, the tier must be one of the plans, the date must be real", async () => {
    await putOnPilot(owner, [a.id], { plan: "capped", ends: "" }, NOW);
    expect(await moveToPaid(owner, [a.id], { plan: "capped", fee: "", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/fee/) });
    expect(await moveToPaid(owner, [a.id], { plan: "capped", fee: "ninety", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [a.id], { plan: "gold", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [a.id], { plan: "capped", fee: "99", from: "2026-02-31" }, NOW)).toMatchObject({ ok: false });
    expect(await putOnPilot(owner, [a.id], { plan: "capped", ends: "soon" }, NOW)).toMatchObject({ ok: false });
    expect(await moveToPaid(owner, [], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
  });

  it("only the owner: a team lead, a loan officer and an assistant are refused everything", async () => {
    await putOnPilot(owner, [a.id], { plan: "capped", ends: "" }, NOW);
    for (const who of [lead, b, asst]) {
      expect(await moveToPaid(who, [a.id], { plan: "capped", fee: "99", from: "2026-12-02" }, NOW)).toMatchObject({ ok: false });
      expect(await putOnPilot(who, [a.id], { plan: "capped", ends: "" }, NOW)).toMatchObject({ ok: false });
      expect(await setPilotEnd(who, a.id, "2027-01-01", NOW)).toMatchObject({ ok: false });
      expect(await tierRows(who, NOW)).toEqual([]);
    }
    expect(statusOf(await membershipStore().member(a.id))).toBe("pilot");
    // Assistants see nothing new on Getting started; the owner isn't a row of their own table.
    expect(await myTier(asst)).toBeNull();
    expect((await tierRows(owner, NOW)).map((r) => r.userId).sort()).toEqual(["a", "b", "lead"]);
  });

  it("sets and clears a pilot's end; ended pilots come first, highlighted, and the owner's morning email counts them", async () => {
    await putOnPilot(owner, [a.id, b.id], { plan: "capped", ends: "" }, NOW);
    expect(await setPilotEnd(owner, a.id, "2026-11-29", NOW)).toMatchObject({ ok: true });
    expect(await setPilotEnd(owner, b.id, "2027-03-01", NOW)).toMatchObject({ ok: true });
    expect(await setPilotEnd(owner, lead.id, "2027-03-01", NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/aren't on pilot/) });
    const rows = await tierRows(owner, NOW);
    expect(rows.map((r) => r.userId)).toEqual(["a", "b", "lead"]);
    expect(rows[0]).toMatchObject({ endedDaysAgo: 3 });
    expect(TIERS.endedAgo(3)).toBe("Pilot ended 3 days ago");
    expect(await pilotsEndedCount(NOW)).toBe(1);
    expect(await pilotLine(owner, "https://cc.example/mlo/pilot#pilot-paid", NOW)).toBe("1 pilot ended — move them to paid: https://cc.example/mlo/pilot#pilot-paid");
    expect(await pilotLine(lead, "u", NOW)).toBe("");
    expect(await setPilotEnd(owner, a.id, "", NOW)).toMatchObject({ ok: true });
    expect((await membershipStore().member(a.id))!.pilotEnds).toBeUndefined();
    expect(await pilotsEndedCount(NOW)).toBe(0);
    expect(await pilotLine(owner, "u", NOW)).toBe("");
  });

  it("a loan officer who came from a pilot invite starts on pilot when approved (no end date); an existing record is never changed", async () => {
    expect(await startInvitedPilot(a, NOW)).toBe(true);
    expect(await membershipStore().member(a.id)).toMatchObject({ status: "pilot", feeCents: 0, plan: "capped", joinedOn: "2026-12-02", area: "Area not set" });
    expect((await membershipStore().member(a.id))!.pilotEnds).toBeUndefined();
    await setMember(owner, b.id, { area: "X area", feeDollars: 99, recruitedBy: null, joinedOn: "2026-01-01" }, NOW);
    expect(await startInvitedPilot(b, NOW)).toBe(false);
    expect(statusOf(await membershipStore().member(b.id))).toBe("paid");
    expect(await startInvitedPilot(asst, NOW)).toBe(false);
  });

  it("through the real approval: an invited sign-up is on pilot once approved", async () => {
    setSignUpStoreForTests(newMemorySignUpStore());
    resetRegistryForTests();
    resetExtraMlosForTests();
    process.env.CC_LINK_SECRET = "test-secret";
    process.env.MLO_OWNER_EMAIL = "own@x.com";
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const send = async () => true;
    const form = (email: string): SignUpForm => ({ name: "Riley Quinn", email, phone: "", nmls: "7654321", sponsorName: "Sunrise Mortgage Brokers LLC", sponsorNmls: "998877", sponsorAddress: "100 Ocean Dr, Miami, FL 33139", licenses: [{ state: "FL", license: "" }], calendly: "", applicationUrl: "", heardFrom: "", sponsorAllows: "yes", attest: true });
    const T0 = NOW.getTime();
    const t = inviteToken({ email: "riley@brokerage.example", name: "Riley Quinn", by: "own@x.com", byName: "Olive", exp: T0 + INVITE_TTL_MS })!;
    expect(await submitSignUp(form("riley@brokerage.example"), "https://cc.example", "ip", T0, send, t)).toEqual({ ok: true, invited: true });
    const [s] = await signUpStore().list();
    expect(await approveSignUp(owner, s.id, true, "https://cc.example", T0)).toMatchObject({ ok: true });
    const riley = (await accounts.userByEmail("riley@brokerage.example"))!;
    expect(await membershipStore().member(riley.id)).toMatchObject({ status: "pilot", feeCents: 0, plan: "capped", area: "FL" });
    setSignUpStoreForTests(null);
    resetRegistryForTests();
    resetExtraMlosForTests();
  });

  it("the database store carries Pilot and Paid (and a row from before D105 reads as paid)", async () => {
    const calls: { text: string; params: unknown[] }[] = [];
    const store = new NeonMembershipStore(async (text, params) => {
      calls.push({ text, params: params ?? [] });
      return [];
    });
    const m: Member = { userId: "a", area: "Eastside, WA", feeCents: 0, recruitedBy: null, joinedOn: "2026-01-01", plan: "capped", status: "pilot", pilotEnds: "2027-01-15", priorFeeCents: 9900, updatedAt: NOW.toISOString() };
    await store.putMember(m);
    const ins = calls.find((c) => c.text.startsWith("INSERT INTO cc_members"))!;
    expect(ins.text).toMatch(/status = EXCLUDED\.status, pilot_ends = EXCLUDED\.pilot_ends, paid_from = EXCLUDED\.paid_from, prior_fee_cents = EXCLUDED\.prior_fee_cents/);
    expect(ins.params.slice(7)).toEqual(["pilot", "2027-01-15", null, 9900]);
    expect(calls.some((c) => /ADD COLUMN IF NOT EXISTS status text/.test(c.text))).toBe(true);
    expect(memberExtras({ status: "pilot", pilot_ends: "2027-01-15", paid_from: null, prior_fee_cents: 9900 })).toEqual({ status: "pilot", pilotEnds: "2027-01-15", priorFeeCents: 9900 });
    expect(memberExtras({ status: null, pilot_ends: null, paid_from: null, prior_fee_cents: null })).toEqual({});
    expect(memberExtras({ status: "gold", pilot_ends: "soon", paid_from: "2026-12-02" })).toEqual({ paidFrom: "2026-12-02" });
  });
});
