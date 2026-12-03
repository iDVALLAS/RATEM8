import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryContactStore, contactStore, setContactStoreForTests } from "@/lib/contacts/store";
import { MemoryPipelineStore, setPipelineStoreForTests } from "@/lib/pipeline/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { book, cfb, xlsx, zip } from "@/fixtures/finder/files.mjs";
import { csvRows, fromLastFirst, isoDate, nameMatch, nameParts } from "./table";
import { licenseCoreKey } from "./keys-pure";
import { unzipFiles } from "./fetch-files";
import { txAppsSnapshot, txHoldersSnapshot, txTrecAdapter, txTrecAppsAdapter } from "./adapters/tx-trec";
import { caDreNewAdapter, caLicenseesSnapshot, caNewSnapshot } from "./adapters/ca-dre";
import { coDreAdapter, coSnapshot, ctSnapshot, deSnapshot, nyDosAdapter, nyName, nySnapshot } from "./adapters/open-data";
import { flDbprAdapter, flSnapshot } from "./adapters/fl-dbpr";
import { ctDobMloAdapter, ctMloSnapshot, flMloSnapshot, flOfrMloAdapter, latestBulletin, nyDfsMloAdapter, nyDfsSnapshot } from "./adapters/lo-files";
import { diffSnapshots } from "./engine";
import { coverageFor } from "./coverage";
import { SOURCES, STATE_FILES, sourceById, sourceSwitchOn } from "./sources";
import { ADAPTERS, applyStateFile, fileStatus, isDue, runStateFiles } from "./state-run";
import { MemoryFinderStore, finderStore, setFinderStoreForTests } from "./store";
import { addToContacts, ingestVendor, readBook, syncBook } from "./service";
import { requestRemoval } from "./suppress";
import { isVendorSourced } from "./vendor-guard";
import { scoreAgent } from "./rank";
import { howWeKnow, reasonLine } from "@/lib/content/agent-finder";
import type { FinderEvent } from "./types";

/**
 * D106.1 Agent Finder's public state files: each parser on a small INVENTED file (never a live fetch),
 * the day-to-day diff, "new to this state" across lists, Florida's addresses never kept, coverage,
 * the switches and the morning run, and how a book picks the events up.
 */

const enc = (s: string) => new TextEncoder().encode(s);
const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (head: string[], rows: string[][]) => enc([head, ...rows].map((r) => r.map(q).join(",")).join("\r\n") + "\r\n");
const at = (day: string) => new Date(`${day}T14:00:00Z`);
const NOW = new Date("2026-12-02T18:00:00Z");
const ALL = { since: "2000-01-01" };
const platform = (state: string) => finderStore().platformEventsFor({ ...ALL, states: [state] });

const user = (id: string): User => ({ id, email: `${id}@x.com`, name: id, role: "lo", mloId: "mlo-001", status: "active", createdAt: "2026-11-01T00:00:00Z", createdBy: "t" });
const lo = user("lo1");

const saved = { ...process.env };
beforeEach(async () => {
  const accounts = new MemoryAccountStore();
  setAccountStoreForTests(accounts);
  await accounts.putUser(lo);
  setContactStoreForTests(new MemoryContactStore());
  setPipelineStoreForTests(new MemoryPipelineStore());
  setTouchStoreForTests(new MemoryTouchStore());
  setConciergeStoreForTests(new MemoryConciergeStore());
  setFinderStoreForTests(new MemoryFinderStore());
  for (const k of Object.keys(process.env)) if (k.startsWith("FINDER_") || k === "CC_FINDER") delete process.env[k];
});
afterEach(() => {
  process.env = { ...saved };
  for (const f of [setAccountStoreForTests, setContactStoreForTests, setPipelineStoreForTests, setTouchStoreForTests, setConciergeStoreForTests, setFinderStoreForTests]) f(null);
  vi.restoreAllMocks();
});

// ---------- Texas ----------
const TX_HEAD = ["license_type", "license_number", "full_name", "first_name", "middle_name", "last_name", "suffix", "status", "original_license_date", "related_license_number", "related_license_full_name", "related_license_start_date"];
const tx = (num: string, first: string, last: string, opts: { status?: string; issued?: string; rel?: string; relName?: string; relStart?: string; type?: string; middle?: string } = {}) => [
  opts.type ?? "Sales Agent",
  num,
  `${last}, ${first}`,
  first,
  opts.middle ?? "",
  last,
  "",
  opts.status ?? "Active",
  `${opts.issued ?? "2015-03-01"}T00:00:00.000`,
  opts.rel ?? "0400001",
  opts.relName ?? "HARBOR SAMPLE REALTY",
  `${opts.relStart ?? "2019-05-01"}T00:00:00.000`,
];
const TX_DAY1 = [tx("0654321-SA", "Jordan", "Example", { middle: "Q" }), tx("0654322", "Casey", "Sample"), tx("0654323", "Drew", "Placeholder", { type: "Broker Individual", rel: "", relName: "", relStart: "" }), tx("0999001", "Ivy", "Inspector", { type: "Professional Inspector" })];
const TX_DAY2 = [
  tx("0654321-SA", "Jordan", "Example", { middle: "Q", rel: "0400002", relName: "SUMMIT SAMPLE REALTY", relStart: "2026-11-25" }),
  tx("0654322", "Casey", "Sample", { status: "Inactive" }),
  tx("0654323", "Drew", "Placeholder", { type: "Broker Individual", rel: "", relName: "", relStart: "" }),
  tx("0654330", "Riley", "Newperson", { issued: "2026-11-20", relStart: "2026-11-20" }),
];

describe("D106.1 table helpers", () => {
  it("reads quoted CSV, every date format the files use, last-name-first names and license cores", () => {
    expect([...csvRows('a,"b, c","d ""e"""\r\n1,2,3\n')]).toEqual([["a", "b, c", 'd "e"'], ["1", "2", "3"]]);
    expect(["20261125", "2026-11-25T00:00:00.000", "11/25/2026", "25-NOV-26", "November 25, 2026"].map(isoDate)).toEqual(Array(5).fill("2026-11-25"));
    expect(isoDate("2026-02-30")).toBeNull();
    expect(fromLastFirst("EXAMPLE, JORDAN Q")).toBe("Jordan Q Example");
    expect(nyName("EXAMPLE JORDAN Q")).toBe("Jordan Q Example");
    expect(["0654321-SA", "654321", "SA 654321"].map((n) => licenseCoreKey("tx", n))).toEqual(Array(3).fill("TX:654321"));
    expect(licenseCoreKey("CT", "RES.0833540")).toBe("CT:833540");
    expect(nameMatch(nameParts("Jordan Q Example Jr"), nameParts("JORDAN EXAMPLE"))).toBe(true);
    expect(nameMatch(nameParts("Jordan Q Example"), nameParts("Jordan R Example"))).toBe(false);
  });
});

describe("D106.1 Texas (TREC license holders and applications)", () => {
  it("keeps agents and individual brokers with their sponsoring broker; no contact fields exist", () => {
    const s = txHoldersSnapshot([csv(TX_HEAD, TX_DAY1)], "2026-11-30T14:00:00Z");
    expect(Object.keys(s.entries).sort()).toEqual(["TX:654321", "TX:654322", "TX:654323"]);
    expect(s.entries["TX:654321"]).toMatchObject({ kind: "agent", name: "Jordan Q Example", firmKey: "TX:400001", firm: "Harbor Sample Realty", active: true, state: "TX", issued: "2015-03-01" });
    expect(s.entries["TX:654323"].firmKey).toBeNull();
  });

  it("day 2: a brokerage move dated by the sponsorship start, a new licensee dated by the license, a license gone inactive", () => {
    const prev = txHoldersSnapshot([csv(TX_HEAD, TX_DAY1)], "2026-11-30T14:00:00Z");
    const next = txHoldersSnapshot([csv(TX_HEAD, TX_DAY2)], "2026-12-02T14:00:00Z");
    const { events, broken } = diffSnapshots(prev, next);
    expect(broken).toBe(false);
    const by = Object.fromEntries(events.map((e) => [`${e.kind}:${e.subject!.key}`, e]));
    expect(by["firm_change:TX:654321"]).toMatchObject({ at: "2026-11-25", source: "tx_trec", ownerUserId: "platform", detail: { from: "Harbor Sample Realty", to: "Summit Sample Realty", name: "Jordan Q Example", state: "TX" } });
    expect(by["new_licensee:TX:654330"]).toMatchObject({ at: "2026-11-20", detail: { name: "Riley Newperson", to: "Harbor Sample Realty" } });
    expect(by["status_change:TX:654322"]).toMatchObject({ at: "2026-12-02", detail: { from: "active", to: "inactive" } });
    expect(events).toHaveLength(3);
    // The same day again makes the same ids (a re-run never doubles them).
    expect(diffSnapshots(prev, next).events.map((e) => e.id)).toEqual(events.map((e) => e.id));
  });

  it("a file missing a column it needs is refused, never read by position", () => {
    expect(() => txHoldersSnapshot([csv(TX_HEAD.filter((h) => h !== "related_license_number"), [])], "2026-12-02T00:00:00Z")).toThrow(/layout changed/);
  });

  it("applications: a feed whose first run only reports the last 14 days, and a row seen again is not new", async () => {
    const head = ["license_type", "date_application_received", "first_name", "middle_name", "last_name", "suffix", "application_id"];
    const day1 = [["Sales Agent", "2026-11-28T00:00:00.000", "Morgan", "", "Applicant", "", "7001"], ["Sales Agent", "2026-10-01T00:00:00.000", "Old", "", "Applicant", "", "7002"], ["Professional Inspector", "2026-11-28T00:00:00.000", "Ivy", "", "Inspector", "", "7003"]];
    const s = txAppsSnapshot([csv(head, day1)], "2026-11-30T14:00:00Z");
    expect(Object.keys(s.entries).sort()).toEqual(["TX:app:7001", "TX:app:7002"]);
    const r1 = await applyStateFile(txTrecAppsAdapter, csv(head, day1), at("2026-11-30"));
    expect(r1).toMatchObject({ status: "ran", events: 1 });
    const evs = await platform("TX");
    expect(evs[0]).toMatchObject({ kind: "new_licensee", at: "2026-11-28", subject: { kind: "agent", key: "TX:app:7001" }, detail: { note: "applied", name: "Morgan Applicant" } });
    const r2 = await applyStateFile(txTrecAppsAdapter, csv(head, [...day1, ["Sales Agent", "2026-12-01T00:00:00.000", "Nia", "", "Second", "", "7004"]]), at("2026-12-02"));
    expect(r2.events).toBe(1);
    expect((await platform("TX")).map((e) => e.detail.name).sort()).toEqual(["Morgan Applicant", "Nia Second"]);
    expect(reasonLine(evs[0], NOW)).toMatch(/^Applied for a Texas license/);
  });
});

// ---------- California ----------
const CA_HEAD = ["lastname_primary", "firstname_secondary", "name_suffix", "lic_number", "lic_type", "lic_status", "lic_effective_date", "address_1", "city", "zip_code", "original_date_of_license", "related_lic_number", "related_lastname_primary", "related_firstname_secondary", "related_lic_type"];
const ca = (num: string, first: string, last: string, rel = "01900001", relLast = "BROKER", relFirst = "BETTY", status = "Licensed", issued = "20120301") => [last, first, "", num, "Salesperson", status, "20240301", "77 PRIVATE HOME LN", "HOMECITY", "90001", issued, rel, relLast, relFirst, "Broker"];

describe("D106.1 California (DRE licensee file and new licensees)", () => {
  it("reads CurrList from its zip; the mailing address is never kept; 'Licensed NBA' is not working", async () => {
    const z = zip({ "CurrList.csv": csv(CA_HEAD, [ca("01234567", "PAT", "SAMPLE"), ca("01234568", "LEE", "EXAMPLE", "01900001", "BROKER", "BETTY", "Licensed NBA")]), "readme.txt": "x" });
    const files = await unzipFiles(z, (n) => /\.csv$/i.test(n));
    expect(files).toHaveLength(1);
    const s = caLicenseesSnapshot(files, "2026-12-02T00:00:00Z");
    expect(s.entries["CA:1234567"]).toMatchObject({ name: "Pat Sample", firmKey: "CA:1900001", firm: "Betty Broker", active: true, issued: "2012-03-01" });
    expect(s.entries["CA:1234568"].active).toBe(false);
    expect(JSON.stringify(s)).not.toMatch(/PRIVATE|HOMECITY|90001/i);
  });

  it("new_licensees.xls (an Excel 5 workbook) becomes new-licensee events from the feed", async () => {
    const head = ["licensee_last_primary_name", "licensee_first_secondary_name", "license_number", "license_type", "license_status", "original_date_of_license", "address_line_1", "related_license_number", "related_last_name", "related_first_name"];
    const rows = [
      ["NEWCOMB", "AVA", "02200001", "Salesperson", "Licensed", "2026-11-24", "1 PRIVATE WAY", "01900001", "BROKER", "BETTY"],
      ["OLDHAM", "BEN", "02200002", "Salesperson", "Licensed", "2026-08-01", "2 PRIVATE WAY", "01900001", "BROKER", "BETTY"],
      ["LAPSED", "CY", "02200003", "Salesperson", "Licensed NBA", "2026-11-24", "3 PRIVATE WAY", "", "", ""],
    ];
    const xls = cfb(book(head, rows, "new_licensees"));
    const s = caNewSnapshot(xls, "2026-12-02T00:00:00Z");
    expect(Object.keys(s.entries).sort()).toEqual(["CA:2200001", "CA:2200002"]);
    expect(JSON.stringify(s)).not.toMatch(/PRIVATE/);
    const r = await applyStateFile(caDreNewAdapter, xls, NOW);
    expect(r).toMatchObject({ status: "ran", events: 1 });
    expect((await platform("CA"))[0]).toMatchObject({ kind: "new_licensee", at: "2026-11-24", source: "ca_dre_new", detail: { name: "Ava Newcomb", to: "Betty Broker" } });
  });
});

// ---------- New York, Colorado, Connecticut, Delaware ----------
describe("D106.1 open-data rosters (NY, CO, CT, DE)", () => {
  const NY_HEAD = ["license_holder_name", "license_number", "license_type", "business_name", "business_city"];
  it("New York: business name and city kept; a new firm is a move; someone gone from the active list disappeared", () => {
    const d1 = nySnapshot([csv(NY_HEAD, [["EXAMPLE JORDAN Q", "10401234567", "REAL ESTATE SALESPERSON", "HARBOR SAMPLE REALTY LLC", "ALBANY"], ["SAMPLE CASEY", "10401234568", "ASSOCIATE BROKER", "HARBOR SAMPLE REALTY LLC", "ALBANY"], ["APPRAISER AL", "10401234569", "APPRAISER", "X", "Y"]])], "2026-11-30T00:00:00Z");
    expect(d1.entries["NY:10401234567"]).toMatchObject({ name: "Jordan Q Example", firm: "Harbor Sample Realty Llc", city: "Albany", active: true });
    expect(Object.keys(d1.entries)).toHaveLength(2);
    const d2 = nySnapshot([csv(NY_HEAD, [["EXAMPLE JORDAN Q", "10401234567", "REAL ESTATE SALESPERSON", "Summit Sample Realty, Inc.", "TROY"]])], "2026-12-02T00:00:00Z");
    const ev = diffSnapshots(d1, d2).events.map((e) => [e.kind, e.subject!.key, e.detail.to ?? null]);
    expect(ev).toEqual([
      ["firm_change", "NY:10401234567", "Summit Sample Realty, Inc."],
      ["disappeared", "NY:10401234568", null],
    ]);
  });

  it("Colorado: brokers with first-issue date and status; the licensee's own city isn't read", () => {
    const s = coSnapshot([csv(["lastname", "firstname", "middlename", "suffix", "licensenumber", "licensetype", "licensefirstissuedate", "licensestatus", "city"], [["EXAMPLE", "JORDAN", "Q", "", "FA.100012345", "Real Estate Broker Associate", "2012-06-01T00:00:00.000", "Active", "PRIVATETOWN"], ["X", "Y", "", "", "EI.1", "Engineer", "", "Active", "Z"]])], "2026-12-02T00:00:00Z");
    expect(s.entries["CO:100012345"]).toMatchObject({ name: "Jordan Q Example", firm: null, active: true, issued: "2012-06-01", state: "CO" });
    expect(Object.keys(s.entries)).toHaveLength(1);
    expect(JSON.stringify(s)).not.toMatch(/PRIVATETOWN/i);
  });

  it("Connecticut: supervising broker by license, dated by the latest change; the street isn't read", () => {
    const head = ["name", "type", "credentialnumber", "status", "issuedate", "recordrefreshedon", "supervising_broker", "broker_license", "address"];
    const d1 = ctSnapshot([csv(head, [["JORDAN EXAMPLE", "INDIVIDUAL", "RES.0833540", "ACTIVE", "2014-02-01", "2020-01-01", "HARBOR SAMPLE REALTY", "REB.0700001", "9 PRIVATE ST"]])], "2026-11-30T00:00:00Z");
    expect(d1.entries["CT:833540"]).toMatchObject({ name: "Jordan Example", firmKey: "CT:700001", firm: "Harbor Sample Realty", active: true });
    expect(JSON.stringify(d1)).not.toMatch(/PRIVATE/);
    const d2 = ctSnapshot([csv(head, [["JORDAN EXAMPLE", "INDIVIDUAL", "RES.0833540", "ACTIVE", "2014-02-01", "2026-11-29", "SUMMIT SAMPLE REALTY", "REB.0700002", "9 PRIVATE ST"]])], "2026-12-02T00:00:00Z");
    expect(diffSnapshots(d1, d2).events[0]).toMatchObject({ kind: "firm_change", at: "2026-11-29", detail: { to: "Summit Sample Realty" } });
  });

  it("Delaware: real estate salespersons and brokers only; other professions skipped", () => {
    const s = deSnapshot([csv(["last_name", "first_name", "license_no", "license_type", "issue_date", "license_status", "profession_id", "city", "zip"], [["EXAMPLE", "JORDAN", "RS-0037427", "Salesperson", "2016-04-01", "Active", "Real Estate", "PRIVATEVILLE", "19901"], ["NURSE", "NED", "RN-1", "Registered Nurse", "2016-04-01", "Active", "Nursing", "A", "1"], ["EXAMPLE", "JO", "RB-0001234", "Nonresident Broker", "2010-01-01", "Inactive", "Real Estate", "B", "2"]])], "2026-12-02T00:00:00Z");
    expect(Object.keys(s.entries).sort()).toEqual(["DE:1234", "DE:37427"]);
    expect(s.entries["DE:37427"]).toMatchObject({ name: "Jordan Example", active: true });
    expect(s.entries["DE:1234"].active).toBe(false);
    expect(JSON.stringify(s)).not.toMatch(/PRIVATEVILLE|19901/);
  });
});

// ---------- Florida DBPR ----------
const fl = (num: string, name: string, opts: { primary?: string; secondary?: string; statusAt?: string; employer?: string; empLic?: string; rank?: string } = {}) => [
  "2501 Real Estate",
  name,
  "",
  opts.rank ?? "SL Sales Associate",
  "123 PRIVATE HOME ST",
  "APT 4",
  "",
  "SECRETCITY",
  "FL",
  "33999",
  "SECRETCOUNTY",
  num,
  opts.primary ?? "Current",
  opts.secondary ?? "Active",
  "01/15/2016",
  opts.statusAt ?? "01/15/2016",
  "03/31/2027",
  "",
  "",
  opts.employer ?? "SUNSHINE SAMPLE REALTY",
  opts.empLic ?? "BK3000001",
];
const flFile = (rows: string[][]) => enc(rows.map((r) => r.map(q).join(",")).join("\r\n"));
const FL_PRIVATE = /PRIVATE|SECRETCITY|33999|SECRETCOUNTY|APT 4/i;

describe("D106.1 Florida (DBPR, no header row)", () => {
  it("reads by DBPR's column order: name, license, rank, status and employer; FL addresses are never kept", async () => {
    const d1 = [fl("SL3001234", "EXAMPLE, JORDAN Q"), fl("SL3001235", "SAMPLE, CASEY"), fl("BK3000001", "BROKER, BETTY", { rank: "BK Broker", employer: "", empLic: "" }), fl("CQ1", "SAMPLE REALTY INC", { rank: "CQ Corporation" })];
    const s = flSnapshot([flFile(d1)], "2026-11-25T00:00:00Z");
    expect(Object.keys(s.entries).sort()).toEqual(["FL:3000001", "FL:3001234", "FL:3001235"]);
    expect(s.entries["FL:3001234"]).toMatchObject({ name: "Jordan Q Example", firmKey: "FL:3000001", firm: "Sunshine Sample Realty", active: true, issued: "2016-01-15" });
    expect(JSON.stringify(s)).not.toMatch(FL_PRIVATE);

    await applyStateFile(flDbprAdapter, flFile(d1), at("2026-11-25"));
    const d2 = [fl("SL3001234", "EXAMPLE, JORDAN Q", { employer: "PALM SAMPLE REALTY", empLic: "BK3000002" }), fl("SL3001235", "SAMPLE, CASEY", { secondary: "Inactive", statusAt: "11/28/2026" }), fl("BK3000001", "BROKER, BETTY", { rank: "BK Broker", employer: "", empLic: "" })];
    const r = await applyStateFile(flDbprAdapter, flFile(d2), at("2026-12-02"));
    expect(r).toMatchObject({ status: "ran", events: 2 });
    const evs = await platform("FL");
    expect(evs.map((e) => [e.kind, e.at]).sort()).toEqual([["firm_change", "2026-12-02"], ["status_change", "2026-11-28"]]);
    // Nothing kept anywhere (snapshot or events) carries the mailing address, city, ZIP or county.
    expect(JSON.stringify(await finderStore().snapshot("fl_dbpr"))).not.toMatch(FL_PRIVATE);
    expect(JSON.stringify(evs)).not.toMatch(FL_PRIVATE);
  });

  it("a file that isn't the DBPR layout is refused", () => {
    const wrong = flFile(Array.from({ length: 10 }, (_, i) => ["Name", "License", String(i)]));
    expect(() => flSnapshot([wrong], "2026-12-02T00:00:00Z")).toThrow(/layout changed/);
  });
});

// ---------- Loan officer files ----------
describe("D106.1 loan officer files (CT, FL, NY DFS)", () => {
  const CT_HEAD = ["Individual Last Name", "Individual First Name", "Individual Middle Name", "Individual Suffix", "License Number", "License Name", "License Status", "Sponsoring Company", "Report Current As Of"];
  const ctRow = (last: string, first: string, nmls: string, status: string, sponsor: string) => [last, first, "", "", `LO-${nmls}`, "CT Mortgage Loan Originator License", status, sponsor, "12/01/2026"];

  it("Connecticut .xlsx after a title row: a new sponsoring company and an inactive license", async () => {
    const title = ["Mortgage Loan Originator Licensees as of November 30, 2026"];
    const d1 = xlsx([title, CT_HEAD, ctRow("RIVERA", "ALEX", "800001", "Approved", "HARBOR EXAMPLE MORTGAGE INC"), ctRow("NGUYEN", "BAO", "800002", "Approved", "HARBOR EXAMPLE MORTGAGE INC")]);
    const s = await ctMloSnapshot(d1, "2026-11-30T00:00:00Z");
    expect(s.entries["800001"]).toMatchObject({ kind: "lo", name: "Alex Rivera", firm: "Harbor Example Mortgage Inc", active: true, state: "CT" });
    await applyStateFile(ctDobMloAdapter, d1, at("2026-11-30"));
    const d2 = xlsx([title, CT_HEAD, ctRow("RIVERA", "ALEX", "800001", "Approved", "SUMMIT SAMPLE LENDING LLC"), ctRow("NGUYEN", "BAO", "800002", "Approved - Inactive", "HARBOR EXAMPLE MORTGAGE INC")]);
    expect((await applyStateFile(ctDobMloAdapter, d2, at("2026-12-01"))).events).toBe(2);
    const evs = await finderStore().platformEventsFor({ ...ALL, keys: ["800001", "800002"] });
    expect(evs.map((e) => [e.kind, e.subject!.key]).sort()).toEqual([["lo_company_change", "800001"], ["lo_inactive", "800002"]]);
    expect(evs.find((e) => e.kind === "lo_company_change")!.detail).toMatchObject({ loName: "Alex Rivera", from: "Harbor Example Mortgage Inc", to: "Summit Sample Lending Llc" });
    await expect(ctMloSnapshot(xlsx([["Something else"], ["A", "B"]]), "2026-12-01T00:00:00Z")).rejects.toThrow(/layout changed/);
  });

  it("Florida: three zipped CSVs; status and its date only; FL home addresses and phones are never kept", async () => {
    const head = ["NMLS ID", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "PRIM ADDRESS1", "PRIM CITY", "PRIM STATE", "PRIM ZIP", "MAIL ADDRESS1", "PHONE", "STATUS", "STATUS EFFECTIVE DATE", "INTIAL APPROVAL"];
    const row = (nmls: string, first: string, last: string, status = "Approved", statusAt = "01/05/2020") => [nmls, first, "", last, "55 PRIVATE HOME RD", "SECRETCITY", "FL", "33999", "PO BOX 1 PRIVATE", "(555) 555-0123", status, statusAt, "01/05/2020"];
    const files = async (rows: string[][]) => {
      const z = zip({ "LoanOriginators_AI_Monthly.csv": csv(head, rows.filter((r) => r[3] < "J")), "LoanOriginators_JR_Monthly.csv": csv(head, rows.filter((r) => r[3] >= "J" && r[3] < "S")), "LoanOriginators_SZ_Monthly.csv": csv(head, rows.filter((r) => r[3] >= "S")) });
      return unzipFiles(z, (n) => /\.csv$/i.test(n));
    };
    const d1 = await files([row("800001", "ALEX", "RIVERA"), row("800002", "BAO", "NGUYEN"), row("800003", "CHI", "ABLE")]);
    expect(d1).toHaveLength(3);
    const s = flMloSnapshot(d1, "2026-11-01T00:00:00Z");
    expect(Object.keys(s.entries).sort()).toEqual(["800001", "800002", "800003"]);
    expect(s.entries["800001"]).toMatchObject({ kind: "lo", name: "Alex Rivera", firm: null, active: true, state: "FL" });
    await applyStateFile(flOfrMloAdapter, d1, at("2026-11-01"));
    const d2 = await files([row("800001", "ALEX", "RIVERA", "Terminated", "11/20/2026"), row("800002", "BAO", "NGUYEN"), row("800003", "CHI", "ABLE")]);
    expect((await applyStateFile(flOfrMloAdapter, d2, at("2026-12-01"))).events).toBe(1);
    const evs = await finderStore().platformEventsFor({ ...ALL, keys: ["800001"] });
    expect(evs[0]).toMatchObject({ kind: "lo_inactive", at: "2026-11-20", source: "fl_ofr_mlo" });
    const kept = JSON.stringify([s, await finderStore().snapshot("fl_ofr_mlo"), evs]);
    expect(kept).not.toMatch(/PRIVATE|SECRETCITY|33999|PO BOX|555-0123/i);
  });

  const dfs = (applied: string[][], withdrawn: string[][]) => `<html><head><title>Weekly Bulletin</title></head><body><h1>Weekly Bulletin</h1>
<p><strong>Article 12-E Applications Received. The following applications for licensing as a Mortgage Loan Originator were received.</strong></p>
<div style="width:85%;"><table class="table"><thead><tr><th>Date of Application</th><th>NMLS #</th><th>Applicant Name</th><th>City</th><th>State</th></tr></thead><tbody>
${applied.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n")}
</tbody></table></div>
<p><strong>Applications for licensing as a Mortgage Loan Originator under Article 12-E of the New York Banking Law, WITHDRAWN. The following were withdrawn.</strong></p>
<div style="width:85%;"><table class="table"><thead><tr><th>Date Application Withdrawn</th><th>NMLS #</th><th>Applicant Name</th><th>City</th><th>State</th></tr></thead><tbody>
${withdrawn.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n")}
</tbody></table></div></body></html>`;

  it("New York DFS bulletin: applications and withdrawals by NMLS ID; the newest bulletin; the applicant's city isn't kept", async () => {
    expect(latestBulletin(`<a href="/reports-and-publications/weekly-bulletins/wb20261120">a</a><a href="/reports-and-publications/weekly-bulletins/wb20261127">b</a>`)).toBe("https://www.dfs.ny.gov/reports-and-publications/weekly-bulletins/wb20261127");
    expect(latestBulletin("<p>nothing</p>")).toBeNull();
    const html = dfs([["November 24, 2026", "800201", "Riley Sample", "Sampletown", "NJ"], ["October 1, 2026", "800202", "Old Applicant", "Sampletown", "NY"]], [["November 27, 2026", "800001", "Alex Rivera", "Sampletown", "NY"]]);
    const s = nyDfsSnapshot(html, "2026-12-02T00:00:00Z");
    expect(s.feed).toBe(true);
    expect(s.entries["800001|withdrawn"]).toMatchObject({ kind: "lo", event: "lo_inactive", at: "2026-11-27", note: "withdrawn", active: false });
    expect(s.entries["800201|applied"]).toMatchObject({ event: "new_licensee", note: "applied" });
    expect(JSON.stringify(s)).not.toMatch(/Sampletown|NJ/);
    const r = await applyStateFile(nyDfsMloAdapter, enc(html), NOW);
    expect(r).toMatchObject({ status: "ran", events: 2 });
    const [w] = await finderStore().platformEventsFor({ ...ALL, keys: ["800001"] });
    expect(w).toMatchObject({ kind: "lo_inactive", subject: { kind: "lo", key: "800001" }, detail: { note: "withdrawn", loName: "Alex Rivera", state: "NY" } });
    expect(() => nyDfsSnapshot("<html>a different page</html>", "2026-12-02T00:00:00Z")).toThrow(/layout changed/);
  });
});

// ---------- New to this state ----------
const CO_HEAD = ["lastname", "firstname", "middlename", "suffix", "licensenumber", "licensetype", "licensefirstissuedate", "licensestatus"];
const co = (last: string, first: string, num: string, issued = "2012-06-01", status = "Active", middle = "") => [last, first, middle, "", num, "Real Estate Broker Associate", `${issued}T00:00:00.000`, status];
const coFiller = Array.from({ length: 3 }, (_, i) => co("FILLER", `PERSON${i}`, `FA.10000${i}`));

describe("D106.1 new to this state (the same person on two states' lists)", () => {
  const txWith = (extra: string[][]) => csv(TX_HEAD, [...TX_DAY1, ...extra]);

  it("a new Texas license plus an older Colorado one with the same name: new_in_state, matched by name", async () => {
    await applyStateFile(coDreAdapter, csv(CO_HEAD, [co("EXAMPLE", "MORGAN", "FA.100099999", "2012-06-01", "Active", "L"), ...coFiller]), at("2026-11-29"));
    await applyStateFile(txTrecAdapter, txWith([]), at("2026-11-30"));
    const r = await applyStateFile(txTrecAdapter, txWith([tx("0700100", "Morgan", "Example", { middle: "L", issued: "2026-11-24" })]), at("2026-12-01"));
    expect(r.events).toBe(2);
    const evs = await platform("TX");
    const move = evs.find((e) => e.kind === "new_in_state")!;
    expect(move).toMatchObject({ at: "2026-11-24", source: "tx_trec", subject: { key: "TX:700100" }, detail: { from: "CO", fromKey: "CO:100099999", name: "Morgan L Example", state: "TX" } });
    expect(reasonLine(move, NOW)).toMatch(/^Moved to Texas from Colorado/);
    expect(howWeKnow(move, NOW)).toMatch(/Matched by name/);
  });

  it("no event when the name is on two other lists, or when the other license is just as new", async () => {
    await applyStateFile(coDreAdapter, csv(CO_HEAD, [co("EXAMPLE", "MORGAN", "FA.100099999"), co("TWIN", "TAYLOR", "FA.100088888", "2026-10-15"), ...coFiller]), at("2026-11-29"));
    await applyStateFile(nyDosAdapter, csv(["license_holder_name", "license_number", "license_type", "business_name", "business_city"], [["EXAMPLE MORGAN", "10401111111", "REAL ESTATE SALESPERSON", "X REALTY", "ALBANY"]]), at("2026-11-29"));
    await applyStateFile(txTrecAdapter, txWith([]), at("2026-11-30"));
    await applyStateFile(txTrecAdapter, txWith([tx("0700100", "Morgan", "Example", { issued: "2026-11-24" }), tx("0700101", "Taylor", "Twin", { issued: "2026-11-24" })]), at("2026-12-01"));
    const kinds = (await platform("TX")).map((e) => e.kind);
    expect(kinds.filter((k) => k === "new_licensee")).toHaveLength(2);
    expect(kinds).not.toContain("new_in_state");
  });
});

// ---------- Sources, switches and coverage ----------
describe("D106.1 sources, switches and coverage", () => {
  it("every state file has its own FINDER_<STATE>_<KIND> switch, off by default, and file details; PDFs are reserved", () => {
    const files = STATE_FILES.filter((s) => !s.reserved);
    const switches = files.map((s) => s.envSwitch);
    expect(new Set(switches).size).toBe(switches.length);
    for (const s of files) {
      expect(s.envSwitch).toMatch(new RegExp(`^FINDER_${(s.states as readonly string[])[0]}_(RE|NEW|MLO)$`));
      expect(sourceSwitchOn(s, {})).toBe(false);
      expect(sourceSwitchOn(s, { [s.envSwitch!]: "true" })).toBe(true);
      expect(s.file!.everyDays).toBeGreaterThanOrEqual(1);
      expect(s.file!.page).toMatch(/^https:\/\//);
    }
    for (const id of ["de_osbc_mlo", "hi_dfi_mlo", "state_re_files"] as const) {
      expect(sourceById(id).reserved).toBe(true);
      expect(sourceSwitchOn(sourceById(id), { FINDER_DE_MLO: "true", FINDER_HI_MLO: "true" })).toBe(false);
    }
    // Every built adapter is a listed, unreserved state file, and the morning run has one for each.
    expect(ADAPTERS.map((a) => a.source).sort()).toEqual(files.map((s) => s.id).sort());
    // Contact fields: none of the files is used for a phone, email or address.
    for (const s of files.filter((x) => x.file!.role.startsWith("re_"))) expect(s.terms.contactFields).toMatch(/No phone or email|No phone, email or address is kept/);
    expect(sourceById("fl_ofr_mlo").terms.contactFields).toMatch(/addresses and phones are never read, kept or shown/);
    expect(SOURCES.length).toBeGreaterThan(files.length);
  });

  it("a state is good only with a real estate roster on; a feed or loan officer list alone is partial; Washington stays partial", () => {
    const cov = (st: string, env: Record<string, string>, vendorConnected = false) => coverageFor(st, { vendorConnected, env });
    expect(cov("CA", {})).toMatchObject({ level: "own", rosterReady: true, loReady: true, rosterOn: false });
    expect(cov("CA", { FINDER_CA_RE: "true" }).level).toBe("good");
    expect(cov("CA", { FINDER_CA_NEW: "true" }).level).toBe("partial");
    expect(cov("CA", { FINDER_CA_MLO: "true" })).toMatchObject({ level: "partial", loFileOn: true });
    expect(cov("TX", { FINDER_TX_RE: "true", FINDER_TX_NEW: "true" }).level).toBe("good");
    expect(cov("FL", { FINDER_FL_MLO: "true" })).toMatchObject({ level: "partial", rosterReady: true });
    expect(cov("FL", { FINDER_FL_RE: "true" }).level).toBe("good");
    expect(cov("WA", { FINDER_TX_RE: "true" }, true)).toMatchObject({ level: "partial", rosterReady: false });
    expect(cov("HI", { FINDER_HI_MLO: "true" })).toMatchObject({ level: "own", loReady: false });
    expect(cov("AZ", {}).rosterReady).toBe(false);
  });
});

// ---------- The morning run ----------
describe("D106.1 the morning run of state files", () => {
  const coCsv = csv(CO_HEAD, [co("EXAMPLE", "MORGAN", "FA.100099999"), ...coFiller]);
  const fake = (body: Uint8Array) => vi.fn<typeof fetch>(async () => new Response(new TextDecoder().decode(body), { status: 200 }));

  it("with every switch off nothing is fetched", async () => {
    const f = fake(coCsv);
    const r = await runStateFiles(NOW, { fetcher: f, env: {} });
    expect(r.every((x) => x.status === "off")).toBe(true);
    expect(r).toHaveLength(ADAPTERS.length);
    expect(f).not.toHaveBeenCalled();
  });

  it("first read is a baseline, the next day's runs; a weekly file waits its week; the data page reads the status", async () => {
    const f = fake(coCsv);
    expect((await runStateFiles(at("2026-11-30"), { fetcher: f, env: { FINDER_CO_RE: "true" } })).find((x) => x.source === "co_dre")).toMatchObject({ status: "baseline", people: 4 });
    expect(String(f.mock.calls[0][0])).toMatch(/^https:\/\/data\.colorado\.gov\/resource\/4zse-6bnw\.csv\?/);
    expect((await runStateFiles(at("2026-11-30"), { fetcher: f, env: { FINDER_CO_RE: "true" } })).find((x) => x.source === "co_dre")!.status).toBe("not_due");
    expect((await runStateFiles(at("2026-12-01"), { fetcher: f, env: { FINDER_CO_RE: "true" } })).find((x) => x.source === "co_dre")!.status).toBe("ran");
    expect(await fileStatus("co_dre")).toMatchObject({ tried: "2026-12-01", rows: 4, status: "ran" });
    expect(isDue("2026-11-28", 7, at("2026-12-04"))).toBe(false);
    expect(isDue("2026-11-28", 7, at("2026-12-05"))).toBe(true);
    expect(isDue(null, 30, NOW)).toBe(true);
  });

  it("a failed download changes nothing; past the time budget a file waits for tomorrow", async () => {
    const bad = vi.fn<typeof fetch>(async () => new Response("no", { status: 503 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runStateFiles(NOW, { fetcher: bad, env: { FINDER_CO_RE: "true" } });
    expect(r.find((x) => x.source === "co_dre")!.status).toBe("failed");
    expect(await finderStore().snapshot("co_dre")).toBeNull();
    let t = 0;
    const r2 = await runStateFiles(at("2026-12-03"), { fetcher: fake(coCsv), env: { FINDER_CO_RE: "true", FINDER_DE_RE: "true" }, budgetMs: 10, clock: () => (t += 100) });
    expect(r2.filter((x) => x.status === "no_time").length).toBeGreaterThan(0);
  });
});

// ---------- A book picks them up ----------
describe("D106.1 your book: public leads, joins by license, name and company", () => {
  const retr = (over: Record<string, unknown> = {}) => ({ "Agent Name": "Jordan Example", Company: "Harbor Sample Realty", Email: "jordan@harbor.example.com", "License Number": "654321", "License State": "TX", State: "TX", "Buyer Count": "12", ...over });
  const txRun = async () => {
    await applyStateFile(txTrecAdapter, csv(TX_HEAD, TX_DAY1), at("2026-11-30"));
    await applyStateFile(txTrecAdapter, csv(TX_HEAD, TX_DAY2), at("2026-12-02"));
  };

  it("a Texas move in your licensed state becomes an agent from the state file, with no phone or email, kept from AI once added", async () => {
    await txRun();
    await syncBook("lo1", NOW);
    const { agents, events } = await readBook("lo1");
    const jordan = agents.find((a) => a.lastName === "Example")!;
    expect(jordan).toMatchObject({ firstName: "Jordan Q", firm: "Summit Sample Realty", sources: ["tx_trec"] });
    expect(jordan.emailHashes).toEqual([]);
    expect(jordan.details.filter((d) => d.field === "email" || d.field === "phone")).toEqual([]);
    expect(events.get(jordan.id)!.map((e) => e.kind)).toEqual(["firm_change"]);
    // Riley's new license is a lead too; Casey's inactive license isn't.
    expect(agents.map((a) => a.lastName).sort()).toEqual(["Example", "Newperson"]);
    const added = await addToContacts(lo, jordan.id, NOW);
    const c = (await contactStore().get((added as { contactId: string }).contactId))!;
    expect(c.source).toBe("finder:state:tx_trec");
    expect(isVendorSourced(c)).toBe(true);
    // A second sync rebuilds the same agents.
    await syncBook("lo1", NOW);
    expect((await readBook("lo1")).agents.map((a) => a.id).sort()).toEqual(agents.map((a) => a.id).sort());
  });

  it("your own vendor agent joins the file by license core ('654321' and '0654321-SA' are one license)", async () => {
    await txRun();
    await ingestVendor("lo1", "retr", retr(), new Date("2026-11-20T12:00:00Z"));
    await syncBook("lo1", NOW);
    const { agents, events } = await readBook("lo1");
    const jordan = agents.filter((a) => a.lastName === "Example");
    expect(jordan).toHaveLength(1);
    const ev = events.get(jordan[0].id)!.find((e) => e.kind === "firm_change")!;
    expect(ev).toMatchObject({ source: "tx_trec", origin: "platform", detail: { to: "Summit Sample Realty" } });
    expect(ev.detail.matched).toBeUndefined();
  });

  it("without a license number: the same name, state and brokerage joins, marked as a name match; another brokerage doesn't", async () => {
    await txRun();
    await ingestVendor("lo1", "retr", retr({ "License Number": "", Email: "j1@harbor.example.com" }), new Date("2026-11-20T12:00:00Z"));
    await syncBook("lo1", NOW);
    let book = await readBook("lo1");
    const mine = book.agents.find((a) => a.sources.includes("vendor_retr"))!;
    const ev = book.events.get(mine.id)!.find((e) => e.kind === "firm_change")!;
    expect(ev.detail.matched).toBe("name");
    expect(howWeKnow(ev, NOW)).toMatch(/Matched by name, state and brokerage/);
    // The public lead joined your agent (one card, sourced from both); a name match never adds a license number.
    expect(book.agents.filter((a) => a.lastName === "Example")).toHaveLength(1);
    expect(mine.sources.sort()).toEqual(["tx_trec", "vendor_retr"]);
    expect(mine.licenseKey).toBeNull();

    setFinderStoreForTests(new MemoryFinderStore());
    await txRun();
    await ingestVendor("lo1", "retr", retr({ "License Number": "", Company: "Other Sample Brokers", Email: "j2@other.example.com" }), new Date("2026-11-20T12:00:00Z"));
    await syncBook("lo1", NOW);
    book = await readBook("lo1");
    const other = book.agents.find((a) => a.sources.includes("vendor_retr"))!;
    expect((book.events.get(other.id) ?? []).some((e) => e.kind === "firm_change")).toBe(false);
  });

  it("a partner loan officer with no NMLS ID joins a loan officer file by name and company; a NY withdrawal ranks at half weight", async () => {
    const title = ["Mortgage Loan Originator Licensees"];
    const head = ["Individual Last Name", "Individual First Name", "Individual Middle Name", "Individual Suffix", "License Number", "License Name", "License Status", "Sponsoring Company", "Report Current As Of"];
    await applyStateFile(ctDobMloAdapter, xlsx([title, head, ["NG", "KIM", "", "", "LO-800050", "CT MLO", "Approved", "COASTAL SAMPLE LENDING", "x"]]), at("2026-11-30"));
    await applyStateFile(ctDobMloAdapter, xlsx([title, head, ["NG", "KIM", "", "", "LO-800050", "CT MLO", "Approved", "HARBOR EXAMPLE MORTGAGE", "x"]]), at("2026-12-01"));
    await ingestVendor("lo1", "retr", retr({ "License State": "WA", "License Number": "123456", "Partner LOs Used": "Kim Ng - Coastal Sample Lending: 4" }), new Date("2026-11-20T12:00:00Z"));
    await syncBook("lo1", NOW);
    const { agents, events } = await readBook("lo1");
    const ev = events.get(agents[0].id)!.find((e) => e.kind === "lo_company_change")!;
    expect(ev).toMatchObject({ source: "ct_dob_mlo", detail: { loName: "Kim Ng", count: 4, matched: "name" } });
    expect(howWeKnow(ev, NOW)).toMatch(/Matched by name and company/);

    const strong: FinderEvent = { ...ev, kind: "lo_inactive", detail: { ...ev.detail, note: undefined } };
    const weak: FinderEvent = { ...strong, detail: { ...strong.detail, note: "withdrawn", state: "NY" } };
    const s1 = scoreAgent(agents[0], [strong], NOW).score;
    const s2 = scoreAgent(agents[0], [weak], NOW).score;
    expect(s2).toBeLessThan(s1);
    expect(reasonLine(weak, NOW)).toMatch(/withdrew a New York license application/);
  });

  it("an agent who asked to be left out stays out of public leads, by any way their license is written", async () => {
    await txRun();
    expect(await requestRemoval({ state: "tx", license: "0654321-SA", email: "jordan@harbor.example.com" }, "https://x.test", NOW, async () => true)).toMatchObject({ ok: true });
    await syncBook("lo1", NOW);
    expect((await readBook("lo1")).agents.map((a) => a.lastName)).toEqual(["Newperson"]);
  });
});
