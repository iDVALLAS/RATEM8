import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { birthdayLabel, cleanBirthday, daysToBirthday, isBirthdayHeader, isBirthdayOn, mmdd, readBirthday, validBirthday } from "./birthday";
import { autoMap, buildRecords, headerAllowed, type ImportRecord } from "./mapping";
import { parseCsv } from "./csv";
import { columnCards, dateNeeds, optionsFor, skippedCsv, skippedValueReason } from "./review";
import { readColumns, sendableColumns } from "./ai-safe";
import { readMessage } from "./ai-read";
import { applyImport, undoSnapshot } from "./reimport";
import { mergeFields } from "./merge";
import { importBatch } from "./service";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "./store";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { updateBirthday } from "./manage";

const me: User = { id: "lo1", email: "lo1@x.com", name: "Pat", role: "lo", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
const asst: User = { ...me, id: "as1", email: "as1@x.com", role: "assistant", assistsUserId: "lo1", mloId: null };
const other: User = { ...me, id: "lo2", email: "lo2@x.com" };
const NOW = new Date("2026-12-02T18:00:00Z");

describe("D102 birthdays: month and day only", () => {
  it("reads many formats to month and day, and drops the year", () => {
    const cases: [string, "mdy" | "dmy" | undefined, { month: number; day: number }][] = [
      ["1980-05-14", undefined, { month: 5, day: 14 }],
      ["1980-05-14T00:00:00Z", undefined, { month: 5, day: 14 }],
      ["5/14/1980", undefined, { month: 5, day: 14 }],
      ["05-14-80", undefined, { month: 5, day: 14 }],
      ["14/05/1980", "dmy", { month: 5, day: 14 }],
      ["03/04/1975", "dmy", { month: 4, day: 3 }],
      ["03/04/1975", "mdy", { month: 3, day: 4 }],
      ["5/14", undefined, { month: 5, day: 14 }],
      ["May 14", undefined, { month: 5, day: 14 }],
      ["May 14, 1980", undefined, { month: 5, day: 14 }],
      ["14 May 1980", undefined, { month: 5, day: 14 }],
      ["Sept. 3rd", undefined, { month: 9, day: 3 }],
      ["29355", undefined, { month: 5, day: 14 }], // Excel's serial for 1980-05-14
      ["Feb 29", undefined, { month: 2, day: 29 }],
      ["2/29/1984", undefined, { month: 2, day: 29 }],
    ];
    for (const [raw, order, want] of cases) {
      const r = readBirthday(raw, { order, now: NOW });
      expect(r, raw).toEqual({ ok: true, birthday: want });
      // Nothing but month and day comes back: no year, no cell.
      if (r.ok && r.birthday) expect(Object.keys(r.birthday).sort()).toEqual(["day", "month"]);
    }
  });

  it("refuses dates that aren't on the calendar, with a reason code and no value", () => {
    expect(readBirthday("4/31/1980")).toEqual({ ok: false, code: "birthday_day" });
    expect(readBirthday("April 31")).toEqual({ ok: false, code: "birthday_day" });
    expect(readBirthday("2/29/1981")).toEqual({ ok: false, code: "birthday_day" }); // 1981 had no Feb 29
    expect(readBirthday("14/05/1980", { order: "mdy" })).toEqual({ ok: false, code: "birthday_order" });
    expect(readBirthday("1980")).toEqual({ ok: false, code: "birthday_unreadable" });
    expect(readBirthday("sometime in spring")).toEqual({ ok: false, code: "birthday_unreadable" });
    for (const blank of ["", "N/A", "none", "-"]) expect(readBirthday(blank)).toEqual({ ok: true, birthday: null });
  });

  it("validates: Feb 29 is allowed, Apr 31 is not; only month and day survive cleaning", () => {
    expect(validBirthday(2, 29)).toBe(true);
    expect(validBirthday(4, 31)).toBe(false);
    expect(validBirthday(13, 1)).toBe(false);
    expect(validBirthday(1.5, 1)).toBe(false);
    expect(cleanBirthday({ month: 5, day: 14, year: 1980, raw: "5/14/1980" })).toEqual({ month: 5, day: 14 });
    expect(cleanBirthday({ month: 4, day: 31 })).toBeNull();
    expect(cleanBirthday("1980-05-14")).toBeNull();
    expect(mmdd({ month: 5, day: 4 })).toBe("05-04");
    expect(birthdayLabel({ month: 5, day: 14 })).toBe("May 14");
  });

  it("falls on the day, and Feb 29 on Feb 28 in a year without one", () => {
    expect(isBirthdayOn({ month: 12, day: 2 }, "2026-12-02")).toBe(true);
    expect(isBirthdayOn({ month: 12, day: 3 }, "2026-12-02")).toBe(false);
    expect(isBirthdayOn({ month: 2, day: 29 }, "2027-02-28")).toBe(true);
    expect(isBirthdayOn({ month: 2, day: 29 }, "2028-02-28")).toBe(false);
    expect(isBirthdayOn({ month: 2, day: 29 }, "2028-02-29")).toBe(true);
    expect(daysToBirthday({ month: 12, day: 8 }, "2026-12-02")).toBe(6);
    expect(daysToBirthday({ month: 12, day: 1 }, "2026-12-02")).toBe(364);
  });

  it("a birthday column only ever feeds Birthday (a co-borrower's never), and nothing else takes it", () => {
    for (const h of ["Birthday", "DOB", "D.O.B.", "Date of Birth", "Birth Date", "Birthdate"]) {
      expect(isBirthdayHeader(h), h).toBe(true);
      expect(optionsFor("contacts", h), h).toEqual(["birthday"]);
    }
    expect(headerAllowed("birthday", "Co-Borrower DOB")).toBe(false);
    expect(headerAllowed("notes", "DOB")).toBe(false);
    expect(headerAllowed("closedOn", "Date of Birth")).toBe(false);
    expect(headerAllowed("birthday", "Closing Date")).toBe(false);
    // SSN and account numbers stay blocked.
    expect(optionsFor("contacts", "SSN")).toEqual([]);
    expect(optionsFor("contacts", "Account Number")).toEqual([]);
  });

  it("an import keeps month and day only: the year and the cell never reach a record, its notes or the Skipped CSV", () => {
    const csv = parseCsv("First,Last,Email,DOB,SSN\nAnn,Lee,ann@x.com,05/14/1980,123-45-6789\nBo,Ray,bo@x.com,4/31/1972,\nCy,Ng,,02/29/1984,\n");
    const mapping = autoMap(csv.headers, "contacts");
    expect(mapping.birthday).toBe(3);
    const out = buildRecords(csv, mapping, "contacts", { fileName: "book.csv", columns: { notes: [3, 4], tags: [3], own: [3, 4] } });
    expect(out.records.map((r) => r.birthday ?? null)).toEqual([{ month: 5, day: 14 }, null]);
    const all = JSON.stringify(out.records);
    expect(all).not.toMatch(/1980|1972|1984|05\/14|4\/31|123-45/);
    // Bo's birthday couldn't be read: no value anywhere, only the reason code.
    expect(out.valueSkips).toEqual([{ row: 3, at: 1, field: "birthday", code: "birthday_day", name: "Bo Ray" }]);
    // Cy has no phone or email: skipped, and the skipped row's cells never carry the birth date or the SSN.
    expect(out.problems[0].cells).toEqual(["Cy", "Ng", "", "", ""]);
    const sk = skippedCsv([...out.problems.map((p) => ({ ...p, file: "book.csv", headers: csv.headers })), ...out.valueSkips.map((v) => ({ row: v.row, reason: skippedValueReason(v.code), name: v.name, cells: [], file: "book.csv", headers: csv.headers }))]);
    expect(sk).toMatch(/birthday_day/);
    expect(sk).not.toMatch(/1984|1972|02\/29|4\/31/);
  });

  it("asks the file's date-order question for a birthday column, showing month and day only", () => {
    const csv = parseCsv("Name,Email,Birthday\nAnn Lee,ann@x.com,03/04/1980\n");
    const q = dateNeeds(csv, autoMap(csv.headers, "contacts")).question!;
    expect(q.example).toBe("03/04");
    expect(q.readings).toEqual(["March 4", "3 April"]);
    expect(JSON.stringify(q)).not.toMatch(/1980/);
    const dmy = buildRecords(csv, autoMap(csv.headers, "contacts"), "contacts", { dateOrder: "dmy" });
    expect(dmy.records[0].birthday).toEqual({ month: 4, day: 3 });
    // A day over 12 answers it without asking.
    expect(dateNeeds(parseCsv("Name,Email,DOB\nA B,a@x.com,25/12/1990\n"), { email: 1, birthday: 2 } as never).order).toBe("dmy");
  });

  it("the column card is Birthday or not imported, with samples as month and day", () => {
    const csv = parseCsv("Name,Email,Date of Birth\nAnn Lee,ann@x.com,1980-05-14\n");
    const card = columnCards(csv, autoMap(csv.headers, "contacts"), "contacts", {}, {}).find((c) => c.header === "Date of Birth")!;
    expect(card).toMatchObject({ target: "birthday", status: "sure", note: "birthday", sensitive: false, options: ["birthday"] });
    expect(card.samples).toEqual(["May 14"]);
    const skipped = columnCards(csv, { email: 1 }, "contacts", { 2: "skip" }, {}).find((c) => c.header === "Date of Birth")!;
    expect(skipped).toMatchObject({ target: "skip", status: "none", sensitive: false });
  });

  it("never sends the birthday column to M8: not its header, not its values (checked again on the server)", () => {
    const csv = parseCsv("Name,Email,DOB,Notes\nAnn Lee,ann@x.com,05/14/1980,likes golf\n");
    expect(sendableColumns(csv)).toEqual([0, 1, 3]);
    expect(JSON.stringify(readColumns(csv, () => null))).not.toMatch(/DOB|1980|05\/14/);
    // A browser that sent it anyway: the server leaves it out.
    const { text, sent } = readMessage({ fileName: "book.csv", kind: "contacts", headers: csv.headers, columns: [{ col: 2, header: "DOB", values: ["05/14/1980"], now: "birthday" }, { col: 2, header: "Birthday", values: ["May 14"], now: null }, { col: 3, header: "Notes", values: ["likes golf"], now: null }] }, "n0nce");
    expect(sent).toEqual([3]);
    expect(text).not.toMatch(/DOB|Birthday|1980|May 14/);
  });
});

describe("D102 birthdays in the book: re-import, undo, merge, the edit", () => {
  let contacts: MemoryContactStore;
  const rec = (extra: Partial<ImportRecord> = {}): ImportRecord => ({ firstName: "Ann", lastName: "Lee", email: "ann@x.com", phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, relationship: "past_client", tags: [], notes: null, loan: null, agent: null, attestedOptIns: [], ...extra });
  beforeEach(async () => {
    contacts = new MemoryContactStore();
    setContactStoreForTests(contacts);
    setAccountStoreForTests(new MemoryAccountStore());
    setTouchStoreForTests(new MemoryTouchStore());
  });
  afterEach(() => {
    for (const f of [setContactStoreForTests, setAccountStoreForTests, setTouchStoreForTests]) f(null);
  });
  const ann = async () => (await contacts.list({})).contacts.find((c) => c.firstName === "Ann")!;

  it("the server keeps month and day only from a batch, whatever else rides along", async () => {
    await importBatch(me, "contacts", [rec({ birthday: { month: 5, day: 14, year: 1980 } as never })], "a.csv", "personal", NOW);
    expect((await ann()).birthday).toEqual({ month: 5, day: 14 });
    await importBatch(me, "contacts", [rec({ email: "bo@x.com", firstName: "Bo", birthday: { month: 4, day: 31 } })], "a.csv", "personal", NOW);
    expect((await contacts.list({})).contacts.find((c) => c.firstName === "Bo")!.birthday ?? null).toBeNull();
  });

  it("Only fill in blanks fills a blank birthday; Use the newer information replaces it; undo puts it back", async () => {
    await importBatch(me, "contacts", [rec()], "a.csv", "personal", NOW);
    const c0 = await ann();
    const fill = applyImport(c0, rec({ birthday: { month: 5, day: 14 } }), "fill", { importId: "imp_aaaaaaaa", at: NOW.toISOString() });
    expect(fill.next.birthday).toEqual({ month: 5, day: 14 });
    expect(fill.changed).toContain("birthday");
    const keep = applyImport(fill.next, rec({ birthday: { month: 6, day: 1 } }), "fill", { at: NOW.toISOString() });
    expect(keep.next.birthday).toEqual({ month: 5, day: 14 });
    const newer = applyImport(fill.next, rec({ birthday: { month: 6, day: 1 } }), "newer", { importId: "imp_bbbbbbbb", at: NOW.toISOString() });
    expect(newer.next.birthday).toEqual({ month: 6, day: 1 });
    expect(undoSnapshot(newer.next, "imp_bbbbbbbb", NOW.toISOString())!.next.birthday).toEqual({ month: 5, day: 14 });
    expect(undoSnapshot(fill.next, "imp_aaaaaaaa", NOW.toISOString())!.next.birthday ?? null).toBeNull();
  });

  it("a merge keeps the kept record's birthday, else the other's", () => {
    const base = { id: "c_a", ownerUserId: "lo1", kind: "contact", provenance: "personal", locked: false, source: "t", createdAt: "", updatedAt: "", ...rec() } as unknown as Contact;
    const a = { ...base, id: "c_keep000", birthday: null };
    const b = { ...base, id: "c_drop000", email: "x@x.com", birthday: { month: 7, day: 4 } };
    expect(mergeFields(a, b, NOW.toISOString()).birthday).toEqual({ month: 7, day: 4 });
    expect(mergeFields({ ...a, birthday: { month: 1, day: 2 } }, b, NOW.toISOString()).birthday).toEqual({ month: 1, day: 2 });
  });

  it("the Details edit: month and day from lists, a real day, clear; assistants in their loan officer's book only", async () => {
    await importBatch(me, "contacts", [rec()], "a.csv", "personal", NOW);
    const c = await ann();
    expect(await updateBirthday(me, c.id, { month: "4", day: "31" })).toEqual({ ok: false, errors: [expect.stringMatching(/isn't on the calendar/)] });
    expect(await updateBirthday(me, c.id, { month: "", day: "3" })).toMatchObject({ ok: false });
    expect(await updateBirthday(me, c.id, { month: "2", day: "29" })).toEqual({ ok: true, changed: true });
    expect((await ann()).birthday).toEqual({ month: 2, day: 29 });
    expect(await updateBirthday(asst, c.id, { month: "3", day: "1" })).toEqual({ ok: true, changed: true });
    expect(await updateBirthday(other, c.id, { month: "3", day: "2" })).toMatchObject({ ok: false });
    expect(await updateBirthday(me, c.id, null)).toEqual({ ok: true, changed: true });
    expect((await ann()).birthday ?? null).toBeNull();
  });
});
