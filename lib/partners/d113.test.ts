import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { setCompanyCountForTests } from "@/lib/accounts/company";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests, touchStore } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryPipelineStore, pipelineStore, setPipelineStoreForTests, type Loan } from "@/lib/pipeline/store";
import { MemoryJourneyStore, setJourneyStoreForTests } from "@/lib/journey/store";
import { MemoryExpenseStore, setExpenseStoreForTests } from "@/lib/expenses/store";
import { MemoryCampaignStore, setCampaignStoreForTests } from "@/lib/campaigns/store";
import { MemoryListStore, setListStoreForTests } from "@/lib/contacts/lists";
import { MemoryFinderStore, finderStore, setFinderStoreForTests } from "@/lib/finder/store";
import { finderAgentFromPartner } from "@/lib/finder/service";
import { sourceById } from "@/lib/finder/sources";
import type { FinderAgent, FinderEvent } from "@/lib/finder/types";
import { MemoryTeamStore, setTeamStoreForTests, teamStore } from "@/lib/agents/store";
import { runTeam } from "@/lib/agents/runner";
import { saveTeamSettings, setPlaybook } from "@/lib/agents/service";
import { playbookById } from "@/lib/agents/playbooks";
import { reviewMessage } from "@/lib/agents/compliance";
import { buildExport } from "@/lib/export/service";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { PP_HEALTH } from "@/lib/content/partner-portal";
import { buyerFacts, healthDigestText, healthNeeds, inNameOrder, notSignedIn, toSettle, unreadOld, waitingOn, type HealthFacts } from "./health";
import { partnerDigestLine, partnerHealth, portalStatuses, portalStatusFor } from "./health-service";
import { newMemoryPartnerStore, partnerStore, setPartnerStoreForTests, type CoMarketing, type LetterRequest, type Partner, type PartnerUser, type PortalMessage, type Referral } from "./store";
import { COMING } from "./future";

const NOW = new Date("2026-12-02T18:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const assistant = user("as1", "assistant", { assistsUserId: "lo1" });

const base = { phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, leadSource: null, referredBy: null, notes: null, tags: [], loan: null, provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "" };
const agentC = (id: string, owner: string, first: string, last: string, brokerage = "Ruiz Realty"): Contact => ({ ...base, id, firstName: first, lastName: last, email: `${id}@realty.com`, relationship: "agent", agent: { brokerage, units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: owner, kind: "agent" }) as unknown as Contact;
const client = (id: string, owner: string, first: string, agentId: string | null, loan: Contact["loan"] = null): Contact =>
  ({ ...base, id, firstName: first, lastName: "Client", email: `${id}@home.com`, relationship: "past_client", agent: null, ownerUserId: owner, kind: "contact", loan, partnerUpdates: agentId ? { allowed: true, agentContactId: agentId, proof: "said yes", at: "2026-01-01T00:00:00Z", by: "lo1@x.com" } : null }) as unknown as Contact;
const loanOf = (id: string, contactId: string, over: Partial<Loan> = {}): Loan => ({ id, ownerUserId: "lo1", externalId: id, source: "arive", contactId, borrowerName: "x", purpose: "Purchase", loanType: null, amount: 450000, noteRate: 6.125, milestone: "Application Taken", milestoneAt: "2026-11-20T18:00:00Z", history: [], keyDates: { application: "2026-11-20", lockExpires: null, appraisal: null, clearToClose: null, closing: "2026-12-20" }, agentName: null, closed: false, dead: false, updatedAt: "2026-12-01T18:00:00Z", ...over });
const partner = (id: string, owner: string, agentId: string, over: Partial<Partner> = {}): Partner => ({ id, ownerUserId: owner, agentContactId: agentId, partnerUserId: `u_${id}`, email: `${agentId}@realty.com`, status: "active", invitedAt: "2026-09-01T00:00:00Z", invitedBy: "lo1@x.com", joinedAt: "2026-09-02T00:00:00Z", lastSeenAt: null, inviteVersion: 1, settings: { textUpdates: false, icalVersion: 1 }, ...over });
const puOf = (id: string, name: string, brokerage: string | null = "Ruiz Realty"): PartnerUser => ({ id, email: `${id}@realty.com`, name, phone: null, licenseState: "WA", licenseNo: null, brokerage, createdAt: "", status: "active" });
const msg = (id: string, partnerId: string, from: PortalMessage["from"], at: string, loanId = "general", readAt: string | null = null): PortalMessage => ({ id, partnerId, loanId, from, by: from === "lo" ? "lo1@x.com" : "agent", body: "Quick question about timing.", at, readAt });
const fagent = (id: string, over: Partial<FinderAgent> = {}): FinderAgent => ({ id, ownerUserId: "lo1", firstName: "Ana", lastName: "Ruiz", firm: "Ruiz Realty", licenseState: "WA", licenseNumber: null, licenseKey: null, emailHashes: [], city: null, state: "WA", details: [], removed: [], closings: [], vendor: null, vendorPrev: null, vendorRaw: null, sources: ["own_loans"], contactId: null, hidden: false, createdAt: "", updatedAt: "", ...over });
const fevent = (id: string, agentId: string, kind: FinderEvent["kind"], at: string, detail: FinderEvent["detail"] = {}): FinderEvent => ({ id, ownerUserId: "lo1", agentId, subject: null, kind, at, source: "own_loans", origin: "derived", detail });
const facts = (over: Partial<HealthFacts>): HealthFacts => ({ partnerId: "p", name: "Agent", first: "Agent", status: "active", joinedAt: ago(10), lastSeenAt: ago(1), sharedOpen: 0, buyersSent: 0, buyersYes: 0, closedTogether: 0, lastContact: null, unreadOld: 0, waiting: 0, toSettle: 0, moved: null, quiet: null, finderAgentId: null, ...over });

describe("D113 partnership health: the pure rules", () => {
  it("not signed in for 30 days counts joined agents only", () => {
    expect(notSignedIn({ status: "active", joinedAt: ago(40), lastSeenAt: null }, NOW)).toBe(true);
    expect(notSignedIn({ status: "active", joinedAt: ago(90), lastSeenAt: ago(31) }, NOW)).toBe(true);
    expect(notSignedIn({ status: "active", joinedAt: ago(90), lastSeenAt: ago(5) }, NOW)).toBe(false);
    expect(notSignedIn({ status: "invited", joinedAt: null, lastSeenAt: null }, NOW)).toBe(false);
    expect(notSignedIn({ status: "paused", joinedAt: ago(90), lastSeenAt: null }, NOW)).toBe(false);
  });

  it("unread over a day, waiting on an answer and shares to settle", () => {
    const msgs = [msg("m1", "p", "agent", ago(2)), msg("m2", "p", "agent", ago(0.5)), msg("m3", "p", "agent", ago(3), "general", ago(1)), msg("m4", "p", "lo", ago(3))];
    expect(unreadOld(msgs, NOW)).toBe(1);
    const deal = [msg("d1", "p", "lo", ago(4), "L1"), msg("d2", "p", "agent", ago(3), "L1"), msg("d3", "p", "agent", ago(3), "L2"), msg("d4", "p", "lo", ago(1), "L2"), msg("d5", "p", "agent", ago(1), "L9")];
    // L1: their word last → waiting; L2: answered; L9: not an open shared deal; General never counts.
    expect(waitingOn([...deal, msg("g", "p", "agent", ago(1))], [], new Set(["L1", "L2"]))).toBe(1);
    expect(waitingOn([], [{ status: "waiting" } as LetterRequest, { status: "sent" } as LetterRequest], new Set())).toBe(1);
    expect(toSettle({ status: "agreed", paidBy: "lo_first", settledAt: null })).toBe(true);
    expect(toSettle({ status: "done", paidBy: "agent_first", settledAt: null })).toBe(true);
    expect(toSettle({ status: "agreed", paidBy: "each", settledAt: null })).toBe(false);
    expect(toSettle({ status: "agreed", paidBy: "lo_first", settledAt: ago(1) })).toBe(false);
    expect(toSettle({ status: "proposed", paidBy: "lo_first", settledAt: null })).toBe(false);
    expect(buyerFacts([{ answer: { yes: true } }, { answer: { yes: false } }, { answer: null }] as Referral[])).toEqual({ sent: 3, yes: 1 });
  });

  it("RESPA: every list is alphabetical, whatever the buyers, deals or closings; there is no score", () => {
    const rows = [
      facts({ partnerId: "z", name: "Zoe Hart", first: "Zoe", buyersSent: 40, closedTogether: 30, sharedOpen: 9, unreadOld: 1, joinedAt: ago(90), lastSeenAt: null }),
      facts({ partnerId: "a", name: "Amy Cho", first: "Amy", buyersSent: 0, unreadOld: 1, joinedAt: ago(90), lastSeenAt: null }),
      facts({ partnerId: "b", name: "bo Diaz", first: "bo", buyersSent: 7, unreadOld: 2, joinedAt: ago(90), lastSeenAt: null }),
    ];
    const n = healthNeeds(rows, NOW);
    expect(n.unread.map((r) => r.name)).toEqual(["Amy Cho", "bo Diaz", "Zoe Hart"]);
    expect(n.notSignedIn.map((r) => r.name)).toEqual(["Amy Cho", "bo Diaz", "Zoe Hart"]);
    // Swap every volume figure: the order doesn't move.
    const swapped = rows.map((r, i) => ({ ...r, buyersSent: [0, 40, 7][i], closedTogether: [0, 30, 1][i], sharedOpen: [1, 9, 0][i] }));
    expect(healthNeeds(swapped, NOW)).toEqual(n);
    expect(inNameOrder(swapped).map((r) => r.partnerId)).toEqual(["a", "b", "z"]);
    // No score, rank, tier or points anywhere in the facts or the needs.
    for (const k of [...Object.keys(rows[0]), ...Object.keys(n)]) expect(k).not.toMatch(/score|rank|tier|points|level|perk|reward/i);
    // A removed partner needs nothing.
    expect(healthNeeds([facts({ status: "removed", unreadOld: 3, waiting: 2, toSettle: 1 })], NOW).unread).toEqual([]);
  });

  it("the morning email line: first names and counts only, with the link; nothing when nothing needs you", () => {
    const n = healthNeeds([facts({ partnerId: "a", name: "Amy Cho", first: "Amy", unreadOld: 1, toSettle: 1, moved: { agentId: "fa_x", at: "", line: "Moved to Big Realty", how: "x" } }), facts({ partnerId: "b", name: "Bo Diaz", first: "Bo", waiting: 1 })], NOW);
    const line = healthDigestText(n, "https://example.com/mlo/partners#health");
    expect(line).toBe(`Agent M8: ${PP_HEALTH.need.unread} (1): Amy; ${PP_HEALTH.need.waiting} (1): Bo; ${PP_HEALTH.need.settle} (1): Amy. Open your partners: https://example.com/mlo/partners#health`);
    expect(line).not.toMatch(/Cho|Diaz|Big Realty|\$|%/);
    expect(healthDigestText(healthNeeds([facts({})], NOW), "u")).toBe("");
  });
});

describe("D113 partnership health in a book", () => {
  let contacts: MemoryContactStore;
  const saved = { ...process.env };

  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(new MemoryTouchStore());
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    setConciergeStoreForTests(new MemoryConciergeStore());
    setPipelineStoreForTests(new MemoryPipelineStore());
    setJourneyStoreForTests(new MemoryJourneyStore());
    setExpenseStoreForTests(new MemoryExpenseStore());
    setTeamStoreForTests(new MemoryTeamStore());
    setCampaignStoreForTests(new MemoryCampaignStore());
    setListStoreForTests(new MemoryListStore());
    setFinderStoreForTests(new MemoryFinderStore());
    setPartnerStoreForTests(newMemoryPartnerStore());
    setCompanyCountForTests(1);
    resetMemoryCounters();
    for (const u of [lo, lo2, assistant]) await accounts.putUser(u);
    delete process.env.PP_PORTAL;
    delete process.env.CC_FINDER;
    delete process.env.CC_TEAM;
    // Pat's partners: Ana (joined, quiet portal, a shared deal, buyers, a share to settle) and Bo (signed in today).
    await contacts.put(agentC("ag1", "lo1", "Ana", "Ruiz"));
    await contacts.put(agentC("ag2", "lo1", "Bo", "Fox", "Fox Homes"));
    await contacts.put(agentC("ag9", "lo2", "Zed", "Lu"));
    await contacts.put(client("b1", "lo1", "Ann", "ag1"));
    await contacts.put(client("c1", "lo1", "Cal", "ag1", { closedOn: "2025-04-01", amount: 1, noteRate: 6 } as Contact["loan"]));
    await contacts.put(client("c2", "lo1", "Cam", "ag2", { closedOn: "2025-05-01", amount: 1, noteRate: 6 } as Contact["loan"]));
    await contacts.put(client("z1", "lo2", "Zia", "ag9", { closedOn: "2025-05-01", amount: 1, noteRate: 6 } as Contact["loan"]));
    await pipelineStore().put(loanOf("L1", "b1"));
    const store = partnerStore();
    await store.putUser(puOf("u_pp1", "Ana Ruiz", "Big Realty"));
    await store.putUser(puOf("u_pp2", "Bo Fox", "Fox Homes"));
    await store.putUser(puOf("u_pp9", "Zed Lu"));
    await store.putPartner(partner("pp1", "lo1", "ag1"));
    await store.putPartner(partner("pp2", "lo1", "ag2", { lastSeenAt: ago(0) }));
    await store.putPartner(partner("pp9", "lo2", "ag9"));
    await store.putMessage(msg("m1", "pp1", "agent", ago(2), "L1"));
    await store.putMessage(msg("m2", "pp2", "lo", ago(3)));
    await store.putMessage(msg("m9", "pp9", "agent", ago(5)));
    await store.putReferral({ id: "r1", partnerId: "pp1", ownerUserId: "lo1", answer: { yes: true, channels: ["email"], shareUpdates: true, at: ago(9) }, at: ago(10) } as Referral);
    await store.putReferral({ id: "r2", partnerId: "pp1", ownerUserId: "lo1", answer: null, at: ago(8) } as Referral);
    await store.putPiece({ id: "x1", partnerId: "pp1", ownerUserId: "lo1", status: "agreed", paidBy: "lo_first", settledAt: null, lines: [], loPct: 50, log: [], createdAt: ago(5), updatedAt: ago(5) } as unknown as CoMarketing);
    // Agent Finder: Ana linked, a brokerage change and a quiet stretch; a producer not in the portal; Bo's producer card linked to his contact.
    await finderStore().putAgents([
      fagent("fa_ana00001", { contactId: "ag1", closings: [{ contactId: null, loanId: "OLD-1", closedOn: "2024-02-01", side: "buyer", firm: null, source: "own_loans" }, { contactId: "c1", loanId: null, closedOn: "2025-04-01", side: "buyer", firm: null, source: "own_loans" }, { contactId: null, loanId: "V-1", closedOn: "2025-01-01", side: "buyer", firm: null, source: "vendor_retr" }] }),
      fagent("fa_prod0001", { firstName: "Paz", lastName: "Gil", firm: "Gil Group", vendor: { vendor: "retr", at: "2026-11-01", firm: "Gil Group", buyerUnits: 25, sellerUnits: null, buyerVolume: null, sellerVolume: null, partnerLoanCount: null, partnerLos: [], loansByType: {} }, sources: ["vendor_retr"] }),
      fagent("fa_bofox001", { firstName: "Bo", lastName: "Fox", contactId: "ag2", vendor: { vendor: "retr", at: "2026-11-01", firm: "Fox Homes", buyerUnits: 30, sellerUnits: null, buyerVolume: null, sellerVolume: null, partnerLoanCount: null, partnerLos: [], loansByType: {} } }),
    ]);
    await finderStore().addEvents([fevent("fe_1", "fa_ana00001", "firm_change", "2026-11-01", { from: "Ruiz Realty", to: "Big Realty" }), fevent("fe_2", "fa_ana00001", "dormant_partner", "2026-10-01", { count: 2, days: 300 })]);
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setPipelineStoreForTests, setJourneyStoreForTests, setExpenseStoreForTests, setTeamStoreForTests, setCampaignStoreForTests, setListStoreForTests, setFinderStoreForTests, setPartnerStoreForTests]) f(null);
  });

  it("reads each partner's facts from the book, the portal and Agent Finder, in name order", async () => {
    await touchStore().add({ id: "t1", contactId: "ag2", ownerUserId: "lo1", channel: "email", purpose: "marketing", direction: "out", body: "Hi", status: "sent", providerId: null, note: null, at: ago(1), actor: "lo1@x.com" } as never);
    const v = await partnerHealth(lo, NOW, { producers: true });
    expect(v.rows.map((r) => r.name)).toEqual(["Ana Ruiz", "Bo Fox"]);
    const [ana, bo] = v.rows;
    expect(ana).toMatchObject({ sharedOpen: 1, buyersSent: 2, buyersYes: 1, unreadOld: 1, waiting: 1, toSettle: 1, finderAgentId: "fa_ana00001" });
    // Your own closings only: Cal (book + Finder, counted once) and OLD-1; never the vendor's V-1.
    expect(ana.closedTogether).toBe(2);
    expect(ana.lastContact).toBe(ago(2));
    expect(ana.moved?.line).toMatch(/Big Realty/);
    expect(ana.moved?.how).toMatch(/Your closed loans/);
    expect(ana.quiet?.line).toMatch(/quiet/);
    expect(bo).toMatchObject({ closedTogether: 1, unreadOld: 0, waiting: 0, toSettle: 0, lastContact: ago(1), moved: null, quiet: null });
    expect(v.needs.notSignedIn.map((r) => r.first)).toEqual(["Ana"]);
    expect(v.needs.moved.map((r) => r.first)).toEqual(["Ana"]);
    // A producer not in the portal; Bo is in it, so he isn't offered.
    expect(v.producers).toEqual([{ agentId: "fa_prod0001", name: "Paz Gil", tier: "top", firm: "Gil Group" }]);
    // Another loan officer's partners never show; nor do theirs see Pat's.
    expect(JSON.stringify(v)).not.toMatch(/Zed|pp9/);
    expect((await partnerHealth(lo2, NOW)).rows.map((r) => r.name)).toEqual(["Zed Lu"]);
  });

  it("an assistant sees their loan officer's health but no invite list; the switch off shows nothing", async () => {
    const v = await partnerHealth(assistant, NOW, { producers: true });
    expect(v.rows.map((r) => r.partnerId)).toEqual(["pp1", "pp2"]);
    expect(v.producers).toEqual([]);
    process.env.PP_PORTAL = "false";
    expect((await partnerHealth(lo, NOW)).rows).toEqual([]);
    expect(await partnerDigestLine(lo, "u", NOW)).toBe("");
  });

  it("the brokerage an agent gave on the portal, when Agent Finder has nothing, still shows as a change", async () => {
    await finderStore().deleteAgent("lo1", "fa_ana00001");
    const ana = (await partnerHealth(lo, NOW)).rows[0];
    expect(ana.moved).toMatchObject({ line: PP_HEALTH.portalFirm("Big Realty") });
    expect(ana.quiet).toBeNull();
  });

  it("the morning email line for Pat, and none for an assistant", async () => {
    const line = await partnerDigestLine(lo, "https://example.com/mlo/partners#health", NOW);
    expect(line).toContain(`${PP_HEALTH.need.notSignedIn} (1): Ana`);
    expect(line).toContain(`${PP_HEALTH.need.unread} (1): Ana`);
    expect(line).toContain(`${PP_HEALTH.need.settle} (1): Ana`);
    expect(line).not.toMatch(/Ruiz|Big Realty|quiet/i);
    expect(await partnerDigestLine(assistant, "u", NOW)).toBe("");
  });

  it("Agent Finder: portal status by contact, and a portal sign-up links to the agent's contact", async () => {
    expect(await portalStatusFor("lo1", "ag1")).toEqual({ id: "pp1", status: "active" });
    expect(await portalStatusFor("lo2", "ag1")).toBeNull();
    expect([...(await portalStatuses("lo1")).keys()].sort()).toEqual(["ag1", "ag2"]);
    expect(sourceById("agent_m8").reserved).toBe(false);
    // A new agent signs up: a new Finder agent, linked to their contact; signing up again updates the same one.
    await contacts.put(agentC("ag3", "lo1", "Cy", "Moss"));
    const id = await finderAgentFromPartner("lo1", { firstName: "Cy", lastName: "Moss", brokerage: "Moss Co", email: "cy@moss.example", contactId: "ag3" }, NOW);
    const again = await finderAgentFromPartner("lo1", { firstName: "Cy", lastName: "Moss", brokerage: "Moss Co", email: "cy@moss.example", contactId: "ag3" }, NOW);
    expect(again).toBe(id);
    const cy = await finderStore().agent("lo1", id!);
    expect(cy).toMatchObject({ contactId: "ag3", sources: ["agent_m8"] });
    // Ana is already linked to ag1: her portal details go to that same agent.
    expect(await finderAgentFromPartner("lo1", { firstName: "Ana", lastName: "Ruiz", contactId: "ag1" }, NOW)).toBe("fa_ana00001");
    // The join calls it (with what the agent typed, never sent to a model).
    expect(readFileSync(join(process.cwd(), "lib/partners/join.ts"), "utf8")).toMatch(/finderAgentFromPartner\(partner\.ownerUserId, \{[^}]*contactId: partner\.agentContactId \}/);
  });

  it("the Partner checks in with portal partners first, from the unapproved portal-check-in playbook", async () => {
    await saveTeamSettings(lo, { enabled: true, sources: ["partners"], area: "the Eastside", dailySends: 2, gifts: false, giftCapDollars: 0, goals: {} } as never, NOW);
    await runTeam(lo, NOW);
    const open = await teamStore().moves("lo1", { status: "open" });
    const portal = open.filter((m) => m.key.startsWith("portal:"));
    // Ana: joined in September, no message from Pat since. Bo: Pat wrote 3 days ago.
    expect(portal.map((m) => m.key)).toEqual(["portal:pp1"]);
    expect(portal[0]).toMatchObject({ agent: "partner", kind: "draft", channel: "email", playbookId: "portal-check-in", contactId: "ag1" });
    expect(portal[0].body).toMatch(/^Hi Ana,/);
    expect(reviewMessage(portal[0].body, portal[0].subject, "agent")).toEqual({ ok: true });
    // The general touch-base gives way for Ana.
    expect(open.some((m) => m.key === "partner:ag1")).toBe(false);
    // Never another loan officer's partner.
    expect(open.some((m) => m.contactId === "ag9")).toBe(false);
  });

  it("a snoozed partner waits; an approved playbook becomes a send (through the gate later)", async () => {
    await saveTeamSettings(lo, { enabled: true, sources: ["partners"], area: "the Eastside", dailySends: 2, gifts: false, giftCapDollars: 0, goals: {} } as never, NOW);
    const p = (await partnerStore().partner("pp1"))!;
    await partnerStore().putPartner({ ...p, settings: { ...p.settings, checkInAfter: new Date(NOW.getTime() + 5 * DAY).toISOString() } });
    await runTeam(lo, NOW);
    expect((await teamStore().moves("lo1", { status: "open" })).some((m) => m.key.startsWith("portal:"))).toBe(false);
    await partnerStore().putPartner({ ...p });
    await setPlaybook(lo, "portal-check-in", true, NOW);
    await runTeam(lo, new Date(NOW.getTime() + DAY));
    expect((await teamStore().moves("lo1", { status: "open" })).find((m) => m.key === "portal:pp1")).toMatchObject({ kind: "send", playbookId: "portal-check-in" });
  });

  it("Download everything: partners.csv (no score), partner-messages.csv and comarketing.csv, own book only", async () => {
    const files = unzipNames((await buildExport(lo, NOW)).file);
    const partners = files.get("partners.csv") ?? "";
    expect(partners.replace(/^﻿/, "").split(/\r?\n/)[0]).toMatch(/^agent,email,status,/);
    expect(partners).toContain("Ana Ruiz");
    expect(partners).not.toMatch(/score|rank|Zed/i);
    expect(files.get("comarketing.csv")).toContain("lo_first");
    expect(files.has("partner-messages.csv")).toBe(true);
    expect(files.get("README.txt")).toMatch(/partners\.csv: .*isn't a score/);
    expect(unzipNames((await buildExport(lo2, NOW)).file).get("partners.csv")).not.toContain("Ana");
  });
});

describe("D113 wiring", () => {
  it("health is on; the playbook is plain, offers nothing of value and starts unapproved", () => {
    expect(COMING.health).toBe(true);
    const pb = playbookById("portal-check-in")!;
    expect(pb).toMatchObject({ agent: "partner", to: "agent", channel: "email", purpose: "marketing" });
    expect(reviewMessage(pb.body, pb.subject, "agent")).toEqual({ ok: true });
    expect(pb.body).not.toMatch(/lunch|gift|coffee|thank you for (the )?(referral|business)|send (me|us)|\$|%/i);
  });

  it("agents never see health: nothing on their side imports it", () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
    const agentSide = [...walk(join(process.cwd(), "app/partner")), ...walk(join(process.cwd(), "app/api/partner"))].filter((f) => /\.(ts|tsx)$/.test(f));
    expect(agentSide.length).toBeGreaterThan(10);
    for (const f of agentSide) expect(readFileSync(f, "utf8"), f).not.toMatch(/partners\/health|HealthSection|PP_HEALTH/);
    // The agent-facing library files don't read it either (only the loan officer's pages, the email, the team and the export do).
    for (const f of ["service", "deals", "messages", "referrals", "letters", "comarketing", "notes", "learn", "m8", "notices", "checkins", "auth", "join"]) {
      expect(readFileSync(join(process.cwd(), `lib/partners/${f}.ts`), "utf8"), f).not.toMatch(/from "\.\/health/);
    }
  });

  it("nothing in health reaches a model", () => {
    for (const f of ["lib/partners/health.ts", "lib/partners/health-service.ts", "app/mlo/partners/HealthSection.tsx"]) {
      expect(readFileSync(join(process.cwd(), f), "utf8"), f).not.toMatch(/anthropic|messages\.create|modelFor|callModel|meter/i);
    }
  });
});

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
