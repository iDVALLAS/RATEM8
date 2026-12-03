import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { loanAgentFieldOf, loanAgentsFromCells, loanAgentsFromContacts, loanAgentsFromFields, loanAgentsFromPayload, type LoanAgentField } from "./cd-fields";
import { readPartnerLos, readVendorAgent, vendorRecords } from "./vendor";
import { deriveEvents, joinedEvents, ownEvents, producerTier, vendorEvents } from "./signals";
import { RANK, decay, headlineCounts, rankAgents, scoreAgent, stillLicensed } from "./rank";
import { coverageFor, coverageMap, ROSTER } from "./coverage";
import { SOURCES, sourceSwitchOn } from "./sources";
import { readXls } from "./xls";
import { caMloSnapshot, parseCaMloRows } from "./adapters/ca-dre-mlo";
import { diffSnapshots } from "./engine";
import { finderMode } from "./mode";
import { licenseKeyOf } from "./keys-pure";
import { isVendorSourced } from "./vendor-guard";
import { autoMap, buildRecords } from "@/lib/contacts/mapping";
import { parseCsv } from "@/lib/contacts/csv";
import { readPayload } from "@/lib/pipeline/intake";
import { AGENT_FINDER, howWeKnow, reasonLine } from "@/lib/content/agent-finder";
import type { FinderAgent, FinderEvent, VendorStats } from "./types";

/** D106 Agent Finder, the pure parts: the Closing Disclosure's agents, vendor records, signals, ranking, coverage and the CA file. */

const NOW = new Date("2026-12-02T18:00:00Z");
const ROOT = process.cwd();
const fixture = (n: string) => new Uint8Array(readFileSync(join(ROOT, "fixtures", "finder", n)));

const agent = (over: Partial<FinderAgent> = {}): FinderAgent => ({
  id: "fa_test000001",
  ownerUserId: "lo1",
  firstName: "Pat",
  lastName: "Jones",
  firm: "Harbor Realty",
  licenseState: "WA",
  licenseNumber: "123456",
  licenseKey: "WA:123456",
  emailHashes: [],
  city: "Seattle",
  state: "WA",
  details: [],
  removed: [],
  closings: [],
  vendor: null,
  vendorPrev: null,
  vendorRaw: null,
  sources: ["own_loans"],
  contactId: null,
  hidden: false,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});
const stats = (over: Partial<VendorStats> = {}): VendorStats => ({ vendor: "retr", at: "2026-11-20T00:00:00Z", firm: "Harbor Realty", buyerUnits: 12, sellerUnits: 4, buyerVolume: 6_000_000, sellerVolume: null, partnerLoanCount: 8, partnerLos: [{ name: "Lee Park", nmls: "555001", company: "Lakeline Mortgage", loans: 8 }], loansByType: {}, ...over });
const closing = (closedOn: string, firm: string | null = "Harbor Realty", n = closedOn) => ({ contactId: `c_${n}`, loanId: null, closedOn, side: "buyer" as const, firm, source: "own_loans" as const });
const platformLo = (kind: "lo_company_change" | "lo_inactive", nmls: string, at: string): FinderEvent => ({ id: `pf_${kind}_${nmls}`, ownerUserId: "platform", agentId: null, subject: { kind: "lo", key: nmls }, kind, at, source: "ca_dre_mlo", origin: "platform", detail: { from: "Lakeline Mortgage", to: kind === "lo_inactive" ? "inactive" : "Summit Lending" } });

describe("D106 the Closing Disclosure's agents (one mapping for imports, loan systems and file contacts)", () => {
  it("reads import headers by side and part; a bare Realtor column is the buyer's; other columns aren't touched", () => {
    const cases: [string, LoanAgentField | null][] = [
      ["Buyer's Agent", "buyerAgentName"],
      ["Buyer Agent Email", "buyerAgentEmail"],
      ["Selling Agent", null],
      ["Listing Agent", "sellerAgentName"],
      ["Listing Agent Phone", "sellerAgentPhone"],
      ["Seller's Agent License #", "sellerAgentLicense"],
      ["Real Estate Broker (B)", "buyerAgentFirm"],
      ["Real Estate Broker (S) Contact", "sellerAgentName"],
      ["Buyer Agent Brokerage", "buyerAgentFirm"],
      ["Realtor", "buyerAgentName"],
      ["Buyer Name", null],
      ["Seller Phone", null],
      ["Email", null],
      ["Referred By", null],
    ];
    for (const [h, f] of cases) expect([h, loanAgentFieldOf(h)]).toEqual([h, f]);
  });

  it("an import file of closed loans puts both agents on the client's loan, never in the client's own name, phone or email", () => {
    const t = parseCsv("Borrower,Mobile,Email,State,Closed,Buyer Agent,Buyer Agent Email,Buyer Agent Phone,Buyer Agent License,Listing Agent,Listing Brokerage\nAnn Lee,2065551234,ann@x.com,WA,2026-03-14,Pat Jones,pat@harbor.example.com,4253217788,123456,Sam Ortiz,Lakeview Realty\n");
    const m = autoMap(t.headers, "contacts");
    expect(m).toMatchObject({ buyerAgentName: 5, buyerAgentEmail: 6, buyerAgentPhone: 7, buyerAgentLicense: 8, sellerAgentName: 9, sellerAgentFirm: 10 });
    const r = buildRecords(t, m, "contacts").records[0];
    expect(r).toMatchObject({ firstName: "Ann", lastName: "Lee", email: "ann@x.com", phone: "+12065551234" });
    expect(r.loan?.agents).toEqual([
      { side: "buyer", name: "Pat Jones", firm: null, license: "123456", licenseState: "WA", email: "pat@harbor.example.com", phone: "+14253217788" },
      { side: "seller", name: "Sam Ortiz", firm: "Lakeview Realty", license: null, licenseState: "WA", email: null, phone: null },
    ]);
    // The row's own email and phone are the client's.
    expect(JSON.stringify(r.loan?.agents)).not.toContain("ann@x.com");
  });

  it("CD page 5 fields, Encompass file contacts and a whole loan update all read the same way", () => {
    expect(loanAgentsFromFields({ "Real Estate Broker (B)": "Harbor Realty", "Real Estate Broker (B) Contact": "Pat Jones", "Real Estate Broker (B) Contact ST License ID": "123456", "Real Estate Broker (B) Contact Email": "PAT@harbor.example.com", "Real Estate Broker (S)": "Lakeview Realty" })).toEqual([
      { side: "buyer", name: "Pat Jones", firm: "Harbor Realty", license: "123456", licenseState: null, email: "pat@harbor.example.com", phone: null },
      { side: "seller", name: "", firm: "Lakeview Realty", license: null, licenseState: null, email: null, phone: null },
    ]);
    expect(loanAgentsFromContacts([{ contactType: "BUYERS_AGENT", name: "Harbor Realty", contactName: "Pat Jones", email: "pat@harbor.example.com", phone: "425-321-7788", license: { licenseNumber: "123456", licenseState: "WA" } }, { contactType: "LENDER", name: "Someone" }, { contactType: "SELLERS_AGENT", contactName: "Sam Ortiz" }])).toEqual([
      { side: "buyer", name: "Pat Jones", firm: "Harbor Realty", license: "123456", licenseState: "WA", email: "pat@harbor.example.com", phone: "+14253217788" },
      { side: "seller", name: "Sam Ortiz", firm: null, license: null, licenseState: null, email: null, phone: null },
    ]);
    const u = readPayload({ "Loan Number": "A-9", "Loan Status": "Funded", "Borrower Name": "Ann Lee", "Closing Date": "2026-03-14", contacts: [{ contactType: "BUYERS_AGENT", contactName: "Pat Jones", name: "Harbor Realty" }], buyer_agent_email: "pat@harbor.example.com", "Seller Agent Name": "Sam Ortiz" })!;
    expect(u.agentName).toBe("Pat Jones");
    expect(u.agents).toEqual([
      { side: "buyer", name: "Pat Jones", firm: "Harbor Realty", license: null, licenseState: null, email: "pat@harbor.example.com", phone: null },
      { side: "seller", name: "Sam Ortiz", firm: null, license: null, licenseState: null, email: null, phone: null },
    ]);
    expect(loanAgentsFromPayload({}, {})).toEqual([]);
    expect(loanAgentsFromCells(() => "", "WA")).toEqual([]);
  });
});

describe("D106 vendor records (RETR, MMI, Modex)", () => {
  it("reads one agent, the loan officers their buyers used, and keeps unknown fields apart", () => {
    const v = readVendorAgent({ "Agent Name": "Dana Whitfield", Company: "Summit Realty", Email: "dana@summit.example.com", Mobile: "(425) 321-0123", "Buyer Count": "31", "Buyer Volume": "$22,400,000", "Partner LOs Used": "Lee Park (555001) - Lakeline Mortgage: 9; Kim Ng - Cedar Home Loans: 4", FHA: "8", "Favorite Sport": "golf" }, "retr", "2026-11-20T00:00:00Z")!;
    expect(v).toMatchObject({ firstName: "Dana", lastName: "Whitfield", firm: "Summit Realty", email: "dana@summit.example.com", phone: "+14253210123" });
    expect(v.stats).toMatchObject({ buyerUnits: 31, buyerVolume: 22_400_000, loansByType: { fha: 8 } });
    expect(v.stats.partnerLos).toEqual([{ name: "Lee Park", nmls: "555001", company: "Lakeline Mortgage", loans: 9 }, { name: "Kim Ng", nmls: null, company: "Cedar Home Loans", loans: 4 }]);
    expect(v.raw).toEqual({ "Favorite Sport": "golf" });
    expect(readVendorAgent({ Company: "No Name Realty" }, "mmi", "x")).toBeNull();
    expect(readPartnerLos([{ name: "A", nmls: "12345", loans: 2 }, { name: "B", loans: 5 }]).map((l) => l.name)).toEqual(["B", "A"]);
    expect(vendorRecords({ agents: Array.from({ length: 150 }, () => ({})) })).toHaveLength(100);
    expect(vendorRecords({ name: "One" })).toHaveLength(1);
  });
});

describe("D106 signals: each one, and how we know", () => {
  it("a partner who went quiet: two or more closings, then six months of nothing", () => {
    const a = agent({ closings: [closing("2025-01-10"), closing("2025-04-02")] });
    const e = ownEvents(a, NOW);
    expect(e.map((x) => x.kind)).toEqual(["dormant_partner"]);
    expect(e[0].detail).toMatchObject({ count: 2 });
    expect(ownEvents(agent({ closings: [closing("2025-01-10")] }), NOW)).toEqual([]);
    expect(ownEvents(agent({ closings: [closing("2026-08-01"), closing("2026-09-01")] }), NOW).map((x) => x.kind)).not.toContain("dormant_partner");
  });

  it("a new partner: the first closing together in the last four months", () => {
    const e = ownEvents(agent({ closings: [closing("2026-10-21")] }), NOW);
    expect(e.map((x) => x.kind)).toEqual(["new_partner"]);
    expect(reasonLine(e[0], NOW)).toContain("first closing together");
  });

  it("a brokerage change on your own files is dated by the first closing at the new firm", () => {
    const e = ownEvents(agent({ closings: [closing("2025-08-02", "Spokane Hills Realty"), closing("2026-09-30", "Cascade Key Realty, Inc.")] }), NOW).find((x) => x.kind === "firm_change")!;
    expect(e).toMatchObject({ at: "2026-09-30", detail: { from: "Spokane Hills Realty", to: "Cascade Key Realty, Inc." } });
    expect(howWeKnow(e, NOW)).toContain("Your closed loans");
    // Same firm written two ways is not a move.
    expect(ownEvents(agent({ closings: [closing("2025-08-02", "COMPASS"), closing("2026-09-30", "Compass, Inc.")] }), NOW).some((x) => x.kind === "firm_change")).toBe(false);
  });

  it("their loan partner changed, from your own vendor feed (top loan officer, or loans with them falling)", () => {
    const switched = vendorEvents(agent({ vendorPrev: stats(), vendor: stats({ at: "2026-11-30T00:00:00Z", partnerLos: [{ name: "Kim Ng", nmls: "555002", company: "Cedar", loans: 5 }] }) }));
    expect(switched).toMatchObject([{ kind: "loyalty_shift", origin: "delivery", source: "vendor_retr", detail: { from: "Lee Park", to: "Kim Ng" } }]);
    const fell = vendorEvents(agent({ vendorPrev: stats({ partnerLoanCount: 10 }), vendor: stats({ partnerLoanCount: 3 }) }));
    expect(fell).toMatchObject([{ kind: "loyalty_shift", detail: { from: "10", to: "3" } }]);
    expect(vendorEvents(agent({ vendorPrev: stats({ partnerLoanCount: 10 }), vendor: stats({ partnerLoanCount: 9 }) }))).toEqual([]);
    expect(vendorEvents(agent({ vendorPrev: stats(), vendor: stats({ firm: "Summit Realty" }) })).map((x) => x.kind)).toEqual(["firm_change"]);
    expect(vendorEvents(agent({ vendor: stats() }))).toEqual([]);
  });

  it("their usual loan officer left or moved (a public file joined to your own feed by NMLS ID); the agent's own license events join by license", () => {
    const a = agent({ vendor: stats() });
    const got = joinedEvents(a, [platformLo("lo_inactive", "555001", "2026-11-17"), platformLo("lo_company_change", "999999", "2026-11-17")]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: "lo_inactive", agentId: a.id, origin: "platform", detail: { loName: "Lee Park", count: 8 } });
    expect(howWeKnow(got[0], NOW)).toContain("California loan officer list");
    const own: FinderEvent = { ...platformLo("lo_inactive", "x", "2026-11-01"), kind: "firm_change", subject: { kind: "agent", key: "WA:123456" } };
    expect(joinedEvents(a, [own]).map((e) => e.kind)).toEqual(["firm_change"]);
    // A loan officer with no NMLS ID in the feed can't be joined.
    expect(joinedEvents(agent({ vendor: stats({ partnerLos: [{ name: "Lee Park", nmls: null, company: null, loans: 8 }] }) }), [platformLo("lo_inactive", "555001", "2026-11-17")])).toEqual([]);
  });

  it("producers come only from the feed: top, strong, rising", () => {
    expect(producerTier(agent({ vendor: stats({ buyerUnits: 25 }) }))).toBe("top");
    expect(producerTier(agent({ vendor: stats({ buyerUnits: 12 }) }))).toBe("strong");
    expect(producerTier(agent({ vendor: stats({ buyerUnits: 9 }), vendorPrev: stats({ buyerUnits: 4 }) }))).toBe("rising");
    expect(producerTier(agent({ vendor: stats({ buyerUnits: 4 }) }))).toBeNull();
    expect(producerTier(agent({ closings: Array.from({ length: 30 }, (_, i) => closing("2026-01-01", null, String(i))) }))).toBeNull();
  });
});

describe("D106 ranking", () => {
  it("their loan partner left outranks a move, which outranks a quiet partner; newer counts more; producers and an opening add up", () => {
    const left = agent({ id: "fa_left000001", lastName: "A", vendor: stats() });
    const moved = agent({ id: "fa_move000001", lastName: "B", closings: [closing("2025-08-02", "Old Realty"), closing("2026-11-20", "New Realty")] });
    // Quiet since March: it went quiet (six months on) at the end of August.
    const quiet = agent({ id: "fa_quie000001", lastName: "C", closings: [closing("2025-09-10"), closing("2026-03-02")] });
    const nothing = agent({ id: "fa_none000001", lastName: "D" });
    const platform = [platformLo("lo_inactive", "555001", "2026-11-17")];
    const ev = new Map([left, moved, quiet, nothing].map((a) => [a.id, deriveEvents(a, platform, NOW)]));
    const { list, rest } = rankAgents([left, moved, quiet, nothing], ev, NOW);
    expect(list.map((r) => r.agent.id)).toEqual(["fa_left000001", "fa_move000001", "fa_quie000001"]);
    expect(rest.map((r) => r.agent.id)).toEqual(["fa_none000001"]);
    expect(list[0]).toMatchObject({ tier: "strong", pairing: true, groups: ["partner", "prod"] });
    expect(list[0].top?.kind).toBe("lo_inactive");
    expect(decay(0)).toBe(1);
    expect(decay(RANK.halfLifeDays)).toBeCloseTo(0.5);
    expect(decay(RANK.maxAgeDays + 1)).toBe(0);
    const fresh = scoreAgent(left, [platformLo("lo_inactive", "555001", "2026-12-01")], NOW).score;
    const stale = scoreAgent(left, [platformLo("lo_inactive", "555001", "2026-06-01")], NOW).score;
    expect(fresh).toBeGreaterThan(stale);
    expect(headlineCounts(list)).toMatchObject({ partner: 1, reloc: 1, prod: 1, pairing: 1, dormant: 1 });
  });

  it("hidden agents and agents whose own license went inactive are left out", () => {
    const a = agent({ id: "fa_hide000001", hidden: true, vendor: stats({ buyerUnits: 30 }) });
    const b = agent({ id: "fa_gone000001", vendor: stats({ buyerUnits: 30 }) });
    const gone: FinderEvent = { ...platformLo("lo_inactive", "x", "2026-11-01"), kind: "status_change", subject: { kind: "agent", key: "WA:123456" } };
    expect(stillLicensed([gone])).toBe(false);
    const { list, rest } = rankAgents([a, b], new Map([[b.id, [gone]]]), NOW);
    expect([...list, ...rest]).toEqual([]);
  });
});

describe("D106 coverage: all 51, never blank, Washington partial", () => {
  it("lists every state and DC, with Washington partial even with no vendor feed", () => {
    const all = coverageMap("all", { vendorConnected: false, env: {} });
    expect(all).toHaveLength(51);
    expect(Object.keys(ROSTER)).toHaveLength(51);
    expect(coverageFor("WA", { vendorConnected: false, env: {} })).toMatchObject({ level: "partial", roster: "barred", rosterOn: false });
    expect(coverageFor("WA", { vendorConnected: true, env: { FINDER_CA_MLO: "true" } }).level).toBe("partial");
    expect(coverageFor("OR", { vendorConnected: false, env: {} }).level).toBe("own");
    expect(coverageFor("OR", { vendorConnected: true, env: {} }).level).toBe("partial");
    expect(coverageFor("CA", { vendorConnected: false, env: {} })).toMatchObject({ level: "own", loFileOn: false });
    expect(coverageFor("CA", { vendorConnected: false, env: { FINDER_CA_MLO: "true" } })).toMatchObject({ level: "partial", loFileOn: true });
    // Every row says something in each column.
    for (const c of all) {
      expect(AGENT_FINDER.data.level[c.level]).toBeTruthy();
      expect(AGENT_FINDER.data.roster[c.roster]).toBeTruthy();
    }
    expect(coverageMap(["wa", "OR", "WA"], { vendorConnected: false, env: {} }).map((c) => c.state)).toEqual(["WA", "OR"]);
  });

  it("reserved sources stay off; the California file is off until its switch says true", () => {
    for (const s of SOURCES.filter((x) => x.reserved)) expect(sourceSwitchOn(s, { FINDER_CA_MLO: "true" })).toBe(false);
    const ca = SOURCES.find((s) => s.id === "ca_dre_mlo")!;
    expect(sourceSwitchOn(ca, {})).toBe(false);
    expect(sourceSwitchOn(ca, { FINDER_CA_MLO: "1" })).toBe(false);
    expect(sourceSwitchOn(ca, { FINDER_CA_MLO: "true" })).toBe(true);
  });
});

describe("D106 California's loan officer list (a fixture of invented people; nothing is fetched)", () => {
  it("reads the .xls (mini stream and ordinary sectors) by its header names", () => {
    const d1 = readXls(fixture("ca-dre-mlo-day1.xls"))!;
    expect(d1[0]).toContain("nmls_id");
    const rows = parseCaMloRows(fixture("ca-dre-mlo-day1.xls"))!;
    expect(rows.filter((r) => r.individual)).toHaveLength(5);
    expect(rows.find((r) => r.nmls === "800001")).toMatchObject({ individual: true, nmlsStatus: "APPROVED", sponsorNmls: "900001" });
    expect(parseCaMloRows(fixture("ca-dre-mlo-day2.xls"))!.length).toBeGreaterThan(30);
    expect(parseCaMloRows(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("day 1 to day 2: a company change, an inactive license, one gone, one new", () => {
    const s1 = caMloSnapshot(parseCaMloRows(fixture("ca-dre-mlo-day1.xls"))!, "2026-11-30T14:00:00Z");
    const s2 = caMloSnapshot(parseCaMloRows(fixture("ca-dre-mlo-day2.xls"))!, "2026-12-01T14:00:00Z");
    expect(s1.entries["800001"]).toMatchObject({ kind: "lo", firm: "Harbor Example Mortgage Inc", active: true, state: "CA" });
    expect(diffSnapshots(null, s1)).toEqual({ events: [], broken: false });
    const { events, broken } = diffSnapshots(s1, s2);
    expect(broken).toBe(false);
    const by = Object.fromEntries(events.map((e) => [`${e.kind}:${e.subject?.key}`, e]));
    expect(Object.keys(by).sort()).toEqual(["lo_company_change:800001", "lo_inactive:800002", "lo_inactive:800003", "new_licensee:800006"]);
    expect(by["lo_company_change:800001"]).toMatchObject({ at: "2026-12-01", source: "ca_dre_mlo", ownerUserId: "platform", agentId: null, detail: { from: "Harbor Example Mortgage Inc", to: "Summit Sample Lending" } });
    // A file that lost half its people is set aside.
    const big = { ...s1, entries: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`7${i}`, { ...s1.entries["800001"] }])) };
    expect(diffSnapshots(big, s2).broken).toBe(true);
  });
});

describe("D106 example mode is never mixed with real agents", () => {
  it("only FinderSections imports the examples, and a real agent or a vendor feed switches the page to real", () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? (n === "node_modules" || n.startsWith(".") ? [] : walk(p)) : /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
    });
    const importers = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib")), ...walk(join(ROOT, "components"))]
      .filter((f) => /from "(@\/lib\/finder\/examples|\.\/examples|\.\.\/examples)"/.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f).split("\\").join("/"));
    expect(importers).toEqual(["app/mlo/finder/FinderSections.tsx"]);
    expect(finderMode({ agents: [], vendorConnected: false })).toBe("example");
    expect(finderMode({ agents: [agent()], vendorConnected: false })).toBe("real");
    expect(finderMode({ agents: [], vendorConnected: true })).toBe("real");
  });
});

describe("D106 keys and guards", () => {
  it("license keys match across spellings; vendor-sourced contacts are recognized", () => {
    expect(licenseKeyOf("wa", "00123 456")).toBe("WA:123456");
    expect(licenseKeyOf(null, "123")).toBeNull();
    expect(isVendorSourced({ source: "finder:vendor:retr" })).toBe(true);
    expect(isVendorSourced({ source: "finder:own" })).toBe(false);
    expect(isVendorSourced({ source: null })).toBe(false);
  });

  it("no Agent Finder module calls an AI model", () => {
    const dir = join(ROOT, "lib", "finder");
    const files = readdirSync(dir, { recursive: true }).map(String).filter((n) => /\.ts$/.test(n) && !/\.test\./.test(n));
    for (const f of files) expect([f, /@anthropic-ai|@\/lib\/ai\/|aiCall|\/concierge\//.test(readFileSync(join(dir, f), "utf8"))]).toEqual([f, false]);
  });
});
