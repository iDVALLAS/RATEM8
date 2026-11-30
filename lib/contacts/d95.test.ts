/**
 * D95: the subject property on the loan (never the mailing address), the "+"
 * that keeps a column as its own field, and Select all on "Needs a look".
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { autoMap, buildRecords, guardOptOuts, headerAllowed, type ImportRecord } from "./mapping";
import { smartMap, mergeRecords, toCleanCsv } from "./smart";
import { applyM8 } from "./guess";
import { aiReadColumns, type JsonCall } from "./ai-read";
import { columnCards, extraColumns, plusTarget } from "./review";
import { slotsOf } from "./reslot";
import { applyImport } from "./reimport";
import { mergeFields } from "./merge";
import { asWrittenLines } from "./editing";
import { addressLine, cleanAddress, detailIssue, detailsRecord, isSubjectHeader, mergeAddress, mergeDetails, mergeProperties, subjectFieldOf, type Property } from "./property";
import { BULK_AT, lookGroups, skipValues, suggestedFixes } from "./look-bulk";
import { importBatch } from "./service";
import { addProperty, removeProperty, updateDetails, updateLoan, updateSubject } from "./manage";
import { contactStore, MemoryContactStore, setContactStoreForTests, type Contact } from "./store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { gateFor } from "@/lib/messaging/service";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { toCsv } from "@/lib/export/csv";
import { contactsCsv } from "./sheet";
import { importIssueText } from "./issues";
import type { Csv } from "./csv";

const table = (headers: string[], rows: string[][]): Csv => ({ headers, rows });
const lo = (id: string): User => ({ id, email: `${id}@x.com`, name: id, role: "lo", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" });
const rec = (over: Partial<ImportRecord> = {}): ImportRecord => ({ firstName: "Ann", lastName: "Lee", email: "ann@x.com", phone: "+12065551234", phone2: null, street: null, city: null, state: "WA", zip: null, relationship: "past_client", tags: [], notes: null, loan: null, agent: null, attestedOptIns: [], ...over });
const contact = (over: Partial<Contact> = {}): Contact => ({ ...rec(), id: "c_keep000001", ownerUserId: "lo1", kind: "contact", provenance: "personal", locked: false, source: "import: a.csv", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", ...over });
const AT = "2026-11-30T00:00:00.000Z";

// Like the owner's file: Subject Property columns and no mailing address, "1" and (206) 123-1111 phones, past clients and others.
const OWNER = table(
  ["Borrower First Name", "Borrower Last Name", "Cell Phone", "Other Phone", "Email", "Subject Property Address", "Subject Property City", "Subject Property State", "Subject Property Zip Code", "Loan Type", "Lead Source", "Funded Date"],
  [
    ["Michael", "Loetscher", "(480) 555-2101", "1", "mike@x.com", "123 Desert Rd", "Scottsdale", "AZ", "85262", "Conventional", "Past client", "3/15/2021"],
    ["Ana", "Ruiz", "(206) 123-1111", "", "ana@x.com", "9 Pine St", "Seattle", "WA", "98101", "FHA", "Zillow", "4/2/2022"],
    ["Jo", "Park", "(503) 555-0211", "1", "jo@x.com", "77 Elm Ave", "Portland", "Oregon", "9720", "VA", "Sphere", ""],
  ],
);

describe("subject property columns (D95)", () => {
  it("knows subject headers and which box each one names", () => {
    expect(isSubjectHeader("Subject Property State")).toBe(true);
    expect(isSubjectHeader("Collateral Address")).toBe(true);
    expect(isSubjectHeader("Property Zip Code")).toBe(true);
    expect(isSubjectHeader("Property Type")).toBe(false);
    expect(isSubjectHeader("Mailing Address (if different from property)")).toBe(false);
    expect(isSubjectHeader("Subject Property Mailing City")).toBe(false);
    expect(subjectFieldOf("Subject Property Address")).toBe("subjectStreet");
    expect(subjectFieldOf("Subject Property City")).toBe("subjectCity");
    expect(subjectFieldOf("Subject Property State")).toBe("subjectState");
    expect(subjectFieldOf("Subject Property Zip Code")).toBe("subjectZip");
    expect(subjectFieldOf("Subject Property Type")).toBeNull();
    expect(subjectFieldOf("Subject Property County")).toBeNull();
  });

  it("maps them to the subject property by name, never to the mailing address", () => {
    const m = autoMap(OWNER.headers, "contacts");
    expect(m).toMatchObject({ subjectStreet: 5, subjectCity: 6, subjectState: 7, subjectZip: 8 });
    expect(m.street).toBeUndefined();
    expect(m.city).toBeUndefined();
    expect(m.state).toBeUndefined();
    expect(m.zip).toBeUndefined();
    // Contents matching (2-letter states, 5-digit ZIPs) can't put them in the mailing boxes either.
    const smart = smartMap(OWNER, "contacts");
    expect(smart.state).toBeUndefined();
    expect(smart.zip).toBeUndefined();
    for (const f of ["street", "city", "state", "zip"] as const) for (const h of ["Subject Property State", "Collateral City", "Property Address"]) expect(headerAllowed(f, h)).toBe(false);
    // Even when a hand-picked mapping tries it.
    expect(guardOptOuts(OWNER.headers, { state: 7, zip: 8 })).toEqual({});
  });

  it("keeps the mailing address and the subject property apart when a file has both", () => {
    const t = table(["Name", "Email", "Address", "City", "State", "Zip", "Property Address", "Property City", "Property State", "Property Zip"], [["Ann Lee", "a@x.com", "1 Home St", "Seattle", "WA", "98101", "50 Rental Ln", "Mesa", "AZ", "85201"]]);
    const m = autoMap(t.headers, "contacts");
    expect(m).toMatchObject({ street: 2, city: 3, state: 4, zip: 5, subjectStreet: 6, subjectCity: 7, subjectState: 8, subjectZip: 9 });
    const r = buildRecords(t, m, "contacts").records[0];
    expect([r.street, r.city, r.state, r.zip]).toEqual(["1 Home St", "Seattle", "WA", "98101"]);
    expect(r.loan?.subject).toEqual({ street: "50 Rental Ln", city: "Mesa", state: "AZ", zip: "85201" });
  });

  it("puts the subject property on the loan, leaves the mailing state blank, and keeps a bad state or ZIP in notes as written", () => {
    const { records, warnings } = buildRecords(OWNER, smartMap(OWNER, "contacts"), "contacts");
    expect(records[0]).toMatchObject({ street: null, city: null, state: null, zip: null });
    expect(records[0].loan?.subject).toEqual({ street: "123 Desert Rd", city: "Scottsdale", state: "AZ", zip: "85262" });
    expect(records[2].loan?.subject).toEqual({ street: "77 Elm Ave", city: "Portland", state: "OR", zip: null });
    expect(records[2].notes).toContain("Subject Property Zip Code (as written): 9720");
    // Subject boxes never land in "Needs a look" (information only).
    expect(warnings.some((w) => w.field === "state" || w.field === "zip")).toBe(false);
    // An agent row gets none.
    const agent = buildRecords(OWNER, smartMap(OWNER, "contacts"), "contacts", { agentRows: new Set([0]) }).records[0];
    expect(agent.loan).toBeNull();
  });

  it("uses the subject property as the mailing address only when the loan officer says so, and only for a row with none", () => {
    const m = smartMap(OWNER, "contacts");
    const r = buildRecords(OWNER, m, "contacts", { subjectAsMailing: true }).records[0];
    expect([r.street, r.city, r.state, r.zip]).toEqual(["123 Desert Rd", "Scottsdale", "AZ", "85262"]);
    expect(r.loan?.subject?.state).toBe("AZ");
    const t = table(["Email", "State", "Subject Property State"], [["a@x.com", "WA", "AZ"]]);
    expect(buildRecords(t, autoMap(t.headers, "contacts"), "contacts", { subjectAsMailing: true }).records[0].state).toBe("WA");
  });

  it("M8 can't put a subject column in the mailing address", async () => {
    const m = autoMap(OWNER.headers, "contacts");
    const out = applyM8(OWNER.headers, { ...m, subjectState: undefined }, {}, { columns: { 7: { field: "state", sure: true, why: "two-letter states" } }, nameOrder: null, nameWhy: "" });
    expect(out.mapping.state).toBeUndefined();
    const call: JsonCall = async () => ({ stop: "end_turn", json: JSON.stringify({ columns: [{ column: 0, field: "state", confidence: "sure", why: "states" }, { column: 1, field: "subjectCity", confidence: "sure", why: "cities" }], nameOrder: "unknown", nameWhy: "" }) });
    const r = await aiReadColumns(null, { fileName: "clients.xlsx", kind: "contacts", headers: ["Subject Property State", "Subject Property City"], columns: [{ col: 0, header: "Subject Property State", values: ["AZ", "WA"], now: null }, { col: 1, header: "Subject Property City", values: ["Mesa"], now: null }] }, { call });
    expect(r.ok && r.columns).toEqual({ 1: { field: "subjectCity", sure: true, why: "cities" } });
  });

  it("leaves the shifted-row boxes to the mailing address (D93.1)", () => {
    const m = smartMap(OWNER, "contacts");
    expect(slotsOf(OWNER.rows[0], m)).toEqual({ street: "", city: "", state: "", zip: "", closedOn: "3/15/2021" });
  });

  it("never offers a subject value as a mailing-address chip on Edit", () => {
    expect(asWrittenLines("Subject Property Zip Code (as written): 9720\nZIP (as written): 8526")).toEqual([{ line: 1, label: "ZIP", value: "8526" }]);
  });

  it("re-imports fill the subject property part by part, merges keep both, and the clean CSV and spreadsheet carry it", () => {
    const old = contact({ loan: { closedOn: "2021-03-15", amount: null, noteRate: null, subject: { street: "123 Desert Rd", city: null, state: "AZ", zip: null } } });
    const file = rec({ loan: { closedOn: null, amount: 400000, noteRate: null, subject: { street: "999 Other", city: "Scottsdale", state: "AZ", zip: "85262" } } });
    const { next, changed } = applyImport(old, file, "fill", { at: AT, importId: "imp_abcdef12" });
    expect(next.loan).toMatchObject({ closedOn: "2021-03-15", amount: 400000, subject: { street: "123 Desert Rd", city: "Scottsdale", state: "AZ", zip: "85262" } });
    expect(changed).toContain("loan");
    expect(next.state).toBe("WA");
    expect(applyImport(old, file, "newer", { at: AT }).next.loan?.subject?.street).toBe("999 Other");
    const merged = mergeFields(contact({ loan: { closedOn: "2020-01-01", amount: null, noteRate: null } }), contact({ id: "c_drop000001", loan: { closedOn: null, amount: null, noteRate: null, subject: { street: "1 A St", city: null, state: null, zip: null } } }), AT);
    expect(merged.loan).toMatchObject({ closedOn: "2020-01-01", subject: { street: "1 A St" } });
    const inFile = mergeRecords([[rec({ loan: { closedOn: "2020-01-01", amount: null, noteRate: null } })], [rec({ loan: { closedOn: null, amount: null, noteRate: null, subject: { street: "1 A St", city: "Mesa", state: "AZ", zip: null } } })]]).records[0];
    expect(inFile.loan?.subject?.city).toBe("Mesa");
    expect(toCleanCsv([inFile])).toContain("1 A St, Mesa, AZ");
    expect(contactsCsv([{ contact: contact({ loan: { closedOn: null, amount: null, noteRate: null, subject: { street: "1 A St", city: "Mesa", state: "AZ", zip: "85201" } } }), summary: { text: { service: { granted: false }, marketing: { granted: false } }, call: { service: { granted: false }, marketing: { granted: false } }, ai_call: { service: { granted: false }, marketing: { granted: false } }, email: { service: { granted: false }, marketing: { granted: false } } } as never }])).toContain("Subject property");
    expect(toCsv([contact({ loan: { closedOn: null, amount: null, noteRate: null, subject: { street: "1 A St", city: "Mesa", state: "AZ", zip: "85201" } } })])).toContain("loan.subject.city");
  });

  it("names the subject property in a batch error", () => {
    expect(importIssueText({ code: "invalid_format", path: ["records", 3, "loan", "subject", "state"] })).toBe("Row 4: Subject property isn't in a format we can read.");
  });

  it("small helpers: clean, merge and print an address", () => {
    expect(cleanAddress({ street: " 1  Main ", state: "arizona", zip: "8526" })).toEqual({ address: { street: "1 Main", city: null, state: "AZ", zip: null }, bad: ["zip"] });
    expect(cleanAddress({})).toEqual({ address: null, bad: [] });
    expect(mergeAddress({ street: "1 A", city: null, state: null, zip: null }, { street: "2 B", city: "Mesa", state: null, zip: null })).toEqual({ street: "1 A", city: "Mesa", state: null, zip: null });
    expect(addressLine({ street: "1 A", city: "Mesa", state: "AZ", zip: "85201" })).toBe("1 A, Mesa, AZ 85201");
    const p = (id: string, street: string): Property => ({ id, kind: "investment", street, city: null, state: null, zip: null });
    expect(mergeProperties([p("p1", "1 A")], [p("p2", "1 a"), p("p3", "2 B")]).map((x) => x.id)).toEqual(["p1", "p3"]);
  });
});

describe("the send gate reads the mailing state, never the subject property's (D95)", () => {
  beforeEach(() => {
    setContactStoreForTests(new MemoryContactStore());
    setTouchStoreForTests(new MemoryTouchStore());
    setAccountStoreForTests(new MemoryAccountStore());
  });
  afterEach(() => {
    setContactStoreForTests(null);
    setTouchStoreForTests(null);
    setAccountStoreForTests(null);
  });

  it("an Arizona subject property doesn't bring Arizona's rules to a Washington client, and import keeps the mailing state", async () => {
    const me = lo("lo1");
    const now = new Date("2026-11-17T18:00:00Z");
    await importBatch(me, "contacts", [rec({ loan: { closedOn: null, amount: null, noteRate: null, subject: { street: "1 A", city: "Mesa", state: "AZ", zip: "85201" } }, details: [{ label: "Loan Officer", value: "Pat" }] })], "a.csv", "personal");
    const c = (await contactStore().list({})).contacts[0];
    expect(c.state).toBe("WA");
    expect(c.loan?.subject?.state).toBe("AZ");
    expect(c.details).toEqual([{ label: "Loan Officer", value: "Pat" }]);
    const wa = await gateFor(me, c, "text", "marketing", now);
    expect(wa.reasons.join(" ")).not.toMatch(/Arizona/);
    const az = await gateFor(me, { ...c, state: "AZ" }, "text", "marketing", now);
    expect(az.reasons.join(" ")).toMatch(/Arizona/);
  });

  it("edits the subject property, other properties and own fields; a loan edit keeps the subject property", async () => {
    const me = lo("lo1");
    await contactStore().put(contact({ ownerUserId: "lo1", loan: { closedOn: "2021-03-15", amount: null, noteRate: null, appliedOn: "2021-01-02", subject: { street: "1 A", city: "Mesa", state: "AZ", zip: null } } }));
    expect(await updateLoan(me, "c_keep000001", { closedOn: "2021-03-16" })).toEqual({ ok: true, changed: true });
    let c = (await contactStore().get("c_keep000001"))!;
    expect(c.loan).toMatchObject({ closedOn: "2021-03-16", appliedOn: "2021-01-02", subject: { street: "1 A" } });
    expect(await updateSubject(me, c.id, { street: "1 A", city: "Mesa", state: "Nowhere" })).toMatchObject({ ok: false });
    expect(await updateSubject(me, c.id, { street: "2 B", city: "Tempe", state: "az", zip: "85281" })).toEqual({ ok: true, changed: true });
    c = (await contactStore().get(c.id))!;
    expect(c.loan?.subject).toEqual({ street: "2 B", city: "Tempe", state: "AZ", zip: "85281" });
    expect(c.state).toBe("WA");
    expect(await updateSubject(me, c.id, {})).toEqual({ ok: true, changed: true });
    expect((await contactStore().get(c.id))!.loan?.subject).toBeUndefined();
    expect(await addProperty(me, c.id, { kind: "investment", street: "50 Rental Ln", city: "Mesa", state: "AZ" })).toEqual({ ok: true, changed: true });
    expect(await addProperty(me, c.id, { kind: "castle", street: "x" })).toMatchObject({ ok: false });
    c = (await contactStore().get(c.id))!;
    expect(c.properties).toHaveLength(1);
    expect(await removeProperty(me, c.id, c.properties![0].id)).toEqual({ ok: true, changed: true });
    expect(await updateDetails(me, c.id, { values: [], label: "Loan Number Ref", value: "abc" })).toEqual({ ok: true, changed: true });
    expect(await updateDetails(me, c.id, { values: [], label: "SSN", value: "123-45-6789" })).toMatchObject({ ok: false });
    expect(await updateDetails(me, c.id, { values: [], label: "Race", value: "x" })).toMatchObject({ ok: false });
    expect(await updateDetails(me, c.id, { values: [""] })).toEqual({ ok: true, changed: true });
    expect((await contactStore().get(c.id))!.details).toEqual([]);
    // Another loan officer's person: refused.
    expect(await updateSubject(lo("lo2"), c.id, { street: "x" })).toMatchObject({ ok: false });
  });
});

describe('the "+": a column as its own field (D95)', () => {
  const T = table(["Email", "Subject Property City", "Loan Officer", "SSN", "Opt Out", "Branch"], [["a@x.com", "Mesa", "Pat", "123-45-6789", "", "North"], ["b@x.com", "Tempe", "", "987-65-4321", "yes", "South"]]);

  it("makes a subject header the subject property box, anything else its own field, and refuses private and opt-out columns", () => {
    const none = {};
    expect(plusTarget(T, {}, none, 1)).toBe("subjectCity");
    expect(plusTarget(T, { subjectCity: 1 }, none, 1)).toBeNull();
    // The subject box already taken by another column: its own field instead.
    expect(plusTarget(T, { subjectCity: 5 }, none, 1)).toBe("own");
    expect(plusTarget(T, {}, none, 2)).toBe("own");
    expect(plusTarget(T, {}, { 2: "own" }, 2)).toBeNull();
    expect(plusTarget(T, {}, none, 3)).toBeNull();
    expect(plusTarget(T, {}, none, 4)).toBeNull();
    expect(plusTarget(T, {}, none, 1, "agents")).toBe("own");
    // A column already in a field keeps it.
    expect(plusTarget(T, { email: 0 }, none, 0)).toBeNull();
  });

  it("builds own fields named by the column title, reads Sure, and never keeps private data", () => {
    const cards = columnCards(T, { email: 0 }, "contacts", { 2: "own", 5: "own" }, {});
    expect(cards[2]).toMatchObject({ target: "own", status: "sure", note: "own" });
    const cols = extraColumns(T, { email: 0 }, { 2: "own", 3: "own", 5: "own" });
    expect(cols.own).toEqual([2, 5]);
    const { records } = buildRecords(T, { email: 0 }, "contacts", { columns: { own: [2, 3, 4, 5] } });
    expect(records[0].details).toEqual([{ label: "Loan Officer", value: "Pat" }, { label: "Branch", value: "North" }]);
    expect(records[1].details).toEqual([{ label: "Branch", value: "South" }]);
    expect(JSON.stringify(records)).not.toContain("123-45-6789");
  });

  it("carries own fields through merging files, re-imports, merging people and the export", () => {
    const a = rec({ details: [{ label: "Branch", value: "North" }] });
    const b = rec({ details: [{ label: "branch", value: "South" }, { label: "Team", value: "Blue" }] });
    expect(mergeRecords([[a], [b]]).records[0].details).toEqual([{ label: "Branch", value: "North" }, { label: "Team", value: "Blue" }]);
    const old = contact({ details: [{ label: "Branch", value: "North" }] });
    const fill = applyImport(old, b, "fill", { at: AT, importId: "imp_abcdef12" });
    expect(fill.next.details).toEqual([{ label: "Branch", value: "North" }, { label: "Team", value: "Blue" }]);
    expect(fill.changed).toContain("details");
    expect(fill.next.imports?.[0].before.details).toEqual([{ label: "Branch", value: "North" }]);
    expect(applyImport(old, b, "newer", { at: AT }).next.details?.[0].value).toBe("South");
    const merged = mergeFields(contact({ details: [{ label: "Branch", value: "North" }] }), contact({ id: "c_drop000001", details: [{ label: "Team", value: "Blue" }], properties: [{ id: "p1", kind: "sold", street: "9 Old Rd", city: null, state: null, zip: null }] }), AT);
    expect(merged.details).toEqual([{ label: "Branch", value: "North" }, { label: "Team", value: "Blue" }]);
    expect(merged.properties).toHaveLength(1);
    const csv = toCsv([{ ...contact(), details: detailsRecord([{ label: "Branch", value: "=North" }]) }]);
    expect(csv).toContain("details.Branch");
    expect(csv).toContain("'=North");
  });

  it("refuses private and protected labels typed by hand", () => {
    const refuse = { sensitive: /\b(ssn|dob)\b/i, protectedTrait: /\b(race|religion)\b/i };
    expect(detailIssue("Branch", "North", refuse)).toBeNull();
    expect(detailIssue("SSN", "x", refuse)).toBe("private");
    expect(detailIssue("Notes", "SSN 123-45-6789", refuse)).toBe("private");
    expect(detailIssue("Religion", "x", refuse)).toBe("protected");
    expect(detailIssue(" ", "x", refuse)).toBe("label");
    expect(mergeDetails([], [{ label: "A", value: "" }])).toEqual([]);
  });
});

describe('Select all on "Needs a look" (D95)', () => {
  // The owner's view: Other phones of "1" and a (206) 123-1111 mobile, many times over.
  const many = table(["First", "Last", "Mobile", "Other Phone", "Email"], Array.from({ length: 14 }, (_, i) => [`P${i}`, "Lee", i < 4 ? "(206) 123-1111" : `(206) 555-${String(1000 + i)}`, "1", `p${i}@x.com`]));
  const looksOf = () => {
    const m = autoMap(many.headers, "contacts");
    return buildRecords(many, m, "contacts").warnings.map((w) => ({ ...w, itemId: "f1", file: "a.csv", key: `f1:${w.at}:${w.field}` }));
  };

  it("shows only past 10, and groups like problems", () => {
    const looks = looksOf();
    expect(looks.length).toBeGreaterThan(BULK_AT);
    const groups = lookGroups(looks);
    expect(groups.map((g) => [g.field, g.reason, g.keys.length])).toEqual([["phone2", "phone_short", 14], ["phone", "phone_invalid", 4]]);
    expect(lookGroups(looks.slice(0, 1))).toEqual([]);
  });

  it("Skip on many is the same as Skip on each: blank, and the value kept in notes as written", () => {
    const looks = looksOf();
    const skip = skipValues(looks.filter((l) => l.field === "phone2"));
    expect(skip.every((x) => x.value === "")).toBe(true);
    const fixes = Object.fromEntries(skip.map((x) => [x.look.at, { phone2: x.value }]));
    const m = autoMap(many.headers, "contacts");
    const after = buildRecords(many, m, "contacts", { fixes });
    expect(after.warnings.filter((w) => w.field === "phone2")).toEqual([]);
    expect(after.warnings.filter((w) => w.field === "phone")).toHaveLength(4);
    expect(after.records[0].phone2).toBeNull();
  });

  it("offers the suggested fix only where one can be worked out from what's written", () => {
    const looks = [
      { key: "a", itemId: "f", field: "phone" as const, code: "phone" as const, reason: "is 9 digits short", raw: "1" },
      { key: "b", itemId: "f", field: "email" as const, code: "email" as const, reason: "isn't complete", raw: "ann@gmial" },
      { key: "c", itemId: "f", field: "zip" as const, code: "zip" as const, reason: "isn't a 5-digit ZIP", raw: "8526" },
    ];
    expect(suggestedFixes(looks, () => undefined).map((x) => [x.look.key, x.value])).toEqual([["b", "ann@gmail.com"], ["c", "08526"]]);
  });
});
