/**
 * D120: every detail on a contact can be searched. Words in Referred by, Notes, the mailing address, the subject
 * property, the co-borrower's name and the loan officer's own fields; "has a referrer" yes/no. The memory filter
 * (`matches`) and the Neon filter (`ruleSql`) read the same parts; the AI keeps words only when the request has
 * them; the no-AI reading finds the common asks; and a test fails if a field on the contact page's Details tab
 * can't be searched.
 */
import { describe, expect, it } from "vitest";
import { contactListsCopy as lc } from "@/lib/content/contact-lists";
import { contactPageCopy as cp } from "@/lib/content/contact-page";
import { RELATIONSHIP_LABELS } from "./mapping";
import { EDIT_FIELDS } from "./editing";
import { cleanRule, describeRule, ListRuleSchema, matches, ruleFromParams, ruleSql, ruleToParams, searchWords, WORD_RULES, type ListRule, type RuleContact } from "./filter";
import { AskOut, ASK_TOOL, RULE_FIELD_GUIDE, ruleFromAnswer, type AskAnswer } from "./ask";
import { listRefusal, parseListRequest } from "./ask-words";
import { GROUP_OF, groupsFor, without } from "@/app/mlo/contacts/AskList";

const NOW = new Date("2026-12-08T19:00:00Z");
const person = (over: Partial<RuleContact> = {}): RuleContact => ({
  ownerUserId: "lo1", kind: "contact", relationship: "past_client", state: "WA", tags: [], createdAt: "2026-11-29T00:00:00Z", locked: false,
  firstName: "Dana", lastName: "Ortiz", email: null, phone: null, city: "Bothell", street: "100 Main St", zip: "98011",
  referredBy: "MIKE JONES (Windermere)", notes: "Filename: 2020122902\nSubject Property Address: 17300 91st Ave NE",
  coBorrower: { firstName: "Sam", lastName: "Ortiz" }, details: [{ label: "Builder", value: "Toll Brothers" }],
  loan: { closedOn: "2021-03-08", amount: 224731, noteRate: 2.875, subject: { street: "17300 91st Ave NE", city: "Bothell", state: "WA", zip: "98011" } },
  ...over,
});
const fits = (c: RuleContact, r: ListRule) => matches(c, r, {}, NOW);

describe("D120 word rules: memory", () => {
  it("finds words in each detail, any case, and nothing else", () => {
    const c = person();
    expect(fits(c, { referredBy: "mike jones" })).toBe(true);
    expect(fits(c, { referredBy: "Michael Jones" })).toBe(false);
    expect(fits(c, { notes: "91ST AVE" })).toBe(true);
    expect(fits(c, { notes: "Bothell" })).toBe(false);
    expect(fits(c, { address: "98011" })).toBe(true);
    expect(fits(c, { address: "Main St" })).toBe(true);
    expect(fits(c, { subject: "91st Ave" })).toBe(true);
    expect(fits(c, { subject: "Main St" })).toBe(false);
    expect(fits(c, { coBorrower: "sam ortiz" })).toBe(true);
    expect(fits(c, { coBorrower: "Dana" })).toBe(false);
    expect(fits(c, { ownField: "toll" })).toBe(true);
    expect(fits(c, { ownField: "builder" })).toBe(true);
    expect(fits(c, { ownField: "HOA" })).toBe(false);
  });

  it("D120.1: each word on its own: any order, extra spaces, commas, periods and curly quotes", () => {
    const c = person({ referredBy: "Morgan,\u00a0 Pat  Lee.", notes: "Call O\u2019Brien re: the Smith file" });
    expect(fits(c, { referredBy: "pat lee morgan" })).toBe(true);
    expect(fits(c, { referredBy: "Pat Morgan" })).toBe(true);
    expect(fits(c, { referredBy: "\"Pat, Morgan.\"" })).toBe(true);
    expect(fits(c, { referredBy: "Pat Jones" })).toBe(false);
    expect(fits(c, { notes: "o'brien smith" })).toBe(true);
    expect(searchWords(" Pat,  Lee  Morgan. ")).toEqual(["pat", "lee", "morgan"]);
    expect(searchWords("...")).toEqual([]);
    expect(cleanRule({ referredBy: "...", notes: " , " })).toEqual({});
    // an own field's words must all be in the same field
    const d = person({ details: [{ label: "Builder", value: "Toll" }, { label: "HOA", value: "Brothers" }] });
    expect(fits(d, { ownField: "toll brothers" })).toBe(false);
    expect(fits(d, { ownField: "builder toll" })).toBe(true);
  });

  it("has a referrer: yes, no, and words win over it", () => {
    const has = person();
    const none = person({ referredBy: "  " });
    expect(fits(has, { hasReferrer: true })).toBe(true);
    expect(fits(none, { hasReferrer: true })).toBe(false);
    expect(fits(none, { hasReferrer: false })).toBe(true);
    expect(cleanRule({ referredBy: "Mike", hasReferrer: false })).toEqual({ referredBy: "Mike" });
  });

  it("people's details only; notes for agents too", () => {
    expect(cleanRule({ kind: "agent", referredBy: "x", subject: "y", coBorrower: "z", ownField: "w", address: "v", hasReferrer: true, notes: "n" })).toEqual({ kind: "agent", notes: "n" });
    const agent = person({ kind: "agent", relationship: "agent", notes: "Met at the open house" });
    expect(fits(agent, { kind: "agent", notes: "open house" })).toBe(true);
  });

  it("missing details never match words", () => {
    const bare = person({ referredBy: null, notes: null, street: null, zip: null, city: null, state: null, coBorrower: null, details: null, loan: null });
    for (const [k] of WORD_RULES) expect(fits(bare, { [k]: "a" } as ListRule)).toBe(false);
  });
});

describe("D120 word rules: Neon", () => {
  it("binds the words (never in the SQL text) and escapes % _ \\", () => {
    for (const [k] of WORD_RULES) {
      const params: unknown[] = [];
      const sql = ruleSql({ [k]: "Ann 50%_off\\x" } as ListRule, NOW, params).join(" AND ");
      expect(sql).not.toContain("Ann");
      expect(sql).not.toContain("50");
      expect(params).toContain("%ann%");
      expect(params).toContain("%50\\%\\_off\\\\x%");
      expect(sql).toMatch(/LIKE \$\d+ ESCAPE/);
    }
  });
  it("reads the same parts as memory", () => {
    const sql = (r: ListRule) => ruleSql(r, NOW, []).join(" AND ");
    expect(sql({ referredBy: "x" })).toContain("body->>'referredBy'");
    expect(sql({ notes: "x" })).toContain("body->>'notes'");
    expect(sql({ address: "x" })).toContain("body->>'zip'");
    expect(sql({ subject: "x" })).toContain("body->'loan'->'subject'->>'street'");
    expect(sql({ coBorrower: "x" })).toContain("body->'coBorrower'->>'lastName'");
    expect(sql({ ownField: "x" })).toContain("jsonb_array_elements");
    expect(sql({ hasReferrer: true })).toContain("trim(coalesce(body->>'referredBy', '')) <> ''");
    expect(sql({ hasReferrer: false })).toContain("trim(coalesce(body->>'referredBy', '')) = ''");
  });
});

describe("D120 the page address, chips and saved lists", () => {
  const rule: ListRule = { relationship: "past_client", referredBy: "Mike Jones", notes: "91st Ave", address: "98011", subject: "Bothell", coBorrower: "Sam", ownField: "Toll" };
  it("round-trips through the address", () => {
    expect(ruleFromParams(ruleToParams(rule))).toEqual(cleanRule(rule));
    expect(ruleFromParams(ruleToParams({ hasReferrer: false }))).toEqual({ hasReferrer: false });
    expect(ruleToParams({ referredBy: "Mike Jones" })).toEqual({ ref: "Mike Jones" });
  });
  it("a saved list with them passes the saved-list schema", () => {
    expect(ListRuleSchema.safeParse(cleanRule(rule)).success).toBe(true);
    expect(ListRuleSchema.safeParse({ notes: "x".repeat(81) }).success).toBe(false);
  });
  it("shows a chip for each, each opens its editor and × removes only it", () => {
    const chips = describeRule({ ...rule }, { relationship: RELATIONSHIP_LABELS, permission: lc.permissionLabels, chip: lc.chip });
    const labels = chips.map((c) => c.label);
    expect(labels).toEqual(expect.arrayContaining(["Referred by: has “Mike Jones”", "Notes: has “91st Ave”", "Address: has “98011”", "Subject property: has “Bothell”", "Co-borrower: has “Sam”", "Your own fields: has “Toll”"]));
    for (const c of chips) if (c.key !== "rel") expect(GROUP_OF[c.key]).toBeTruthy();
    const ref = chips.find((c) => c.key === "ref")!;
    expect(without(rule, ref.key, ref.label)).toEqual(cleanRule({ ...rule, referredBy: undefined }));
    const none = describeRule({ hasReferrer: false }, { relationship: RELATIONSHIP_LABELS, permission: lc.permissionLabels, chip: lc.chip });
    expect(none).toEqual([{ key: "hasref", label: "No referrer on file" }]);
    expect(GROUP_OF.hasref).toBe("referredBy");
  });
  it("+ Add a rule offers them (agents: notes only)", () => {
    expect(groupsFor("contact")).toEqual(expect.arrayContaining(WORD_RULES.map(([k]) => k)));
    expect(groupsFor("agent")).toContain("notes");
    expect(groupsFor("agent")).not.toContain("referredBy");
    for (const [k] of WORD_RULES) expect(lc.ask.fields[k]).toBeTruthy();
  });
});

describe("D120 Ask M8 for a list", () => {
  const none: AskAnswer = { protectedTrait: false, kind: "people", relationship: "any", tags: [], state: "", closedFrom: "", closedTo: "", hasClosedDate: "any", rateMin: 0, rateMax: 0, amountMin: 0, amountMax: 0, programs: [], rateType: "any", armChangeWithinDays: 0, purpose: "any", lender: "", addedWithinDays: 0, quietDays: 0, neverContacted: false, neverReplied: false, permission: "any", city: "", leadSource: "", workedLoan: false, workedFrom: "", workedTo: "", referredBy: "", hasReferrer: "any", notes: "", address: "", subject: "", coBorrower: "", ownField: "" };
  it("the tool and the guide name every field, and the strict answer reads", () => {
    const props = Object.keys((ASK_TOOL.input_schema as { properties: Record<string, unknown> }).properties);
    for (const k of [...WORD_RULES.map(([k]) => k), "hasReferrer"]) {
      expect(props).toContain(k);
      expect(RULE_FIELD_GUIDE).toContain(`${k}:`);
    }
    expect(AskOut.safeParse(none).success).toBe(true);
  });
  it("keeps words only when the request has them", () => {
    const ask = "past clients referred by Mike Jones";
    expect(ruleFromAnswer({ ...none, relationship: "past_client", referredBy: "Mike Jones" }, ask)).toEqual({ relationship: "past_client", referredBy: "Mike Jones" });
    expect(ruleFromAnswer({ ...none, referredBy: "Ann Lee", notes: "VIP" }, ask)).toEqual({});
    expect(ruleFromAnswer({ ...none, hasReferrer: "no" }, "clients with no referrer")).toEqual({ hasReferrer: false });
  });
  it("reads the common asks without the AI", () => {
    const read = (s: string) => parseListRequest(s, NOW).rule;
    expect(read("past clients referred by Mike Jones")).toEqual({ relationship: "past_client", referredBy: "Mike Jones" });
    expect(read("past clients referred by Mike Jones in Bothell")).toEqual({ relationship: "past_client", referredBy: "Mike Jones", city: "Bothell" });
    expect(read("clients referred by an agent")).toEqual({ hasReferrer: true });
    expect(read("past clients with no referrer who closed in 2021")).toEqual({ relationship: "past_client", hasReferrer: false, closedFrom: "2021-01-01", closedTo: "2021-12-31" });
    expect(read("clients who were referred")).toEqual({ hasReferrer: true });
    expect(read("anyone with 91st Ave in their notes")).toEqual({ notes: "91st Ave" });
    // Words read as notes are not read again as a loan type.
    expect(read("notes that say FHA streamline")).toEqual({ notes: "FHA streamline" });
    expect(read("loans where the house was in Bothell")).toEqual({ subject: "Bothell" });
    expect(read("homes in Texas")).toEqual({ subject: "TX" });
    expect(read("co-borrower Smith")).toEqual({ coBorrower: "Smith" });
    expect(read("my own field says Toll Brothers")).toEqual({ ownField: "Toll Brothers" });
    expect(read("zip 98011")).toEqual({ address: "98011" });
    expect(read('people referred by "Ann Lee"')).toEqual({ referredBy: "Ann Lee" });
    // Unchanged asks read as before.
    expect(read("past clients in Bothell")).toEqual({ relationship: "past_client", city: "Bothell" });
    expect(read("agents in WA")).toEqual({ kind: "agent", state: "WA" });
  });
  it("birthdays stay refused before any model call (fair lending)", () => {
    expect(listRefusal("birthdays in March")).toBeTruthy();
  });
});

/**
 * Every row on a contact's Details tab can be found by some rule. A new field must be added here with the rule
 * that finds it (and that rule built), or listed as never searchable with the reason.
 */
const SEARCHED_BY: Record<(typeof EDIT_FIELDS)[number], keyof ListRule | null> = {
  firstName: "q", lastName: "q", phone: "q", email: "q", street: "address", city: "city", state: "state", zip: "address",
  relationship: "relationship", leadSource: "leadSource", referredBy: "referredBy", notes: "notes",
  coFirstName: "coBorrower", coLastName: "coBorrower",
  // The other phone and the co-borrower's phone and email: Search reads the main phone and email only.
  phone2: null, coPhone: null, coEmail: null,
};
/** Rows that aren't in EDIT_FIELDS: their own rules. Birthday is never a list rule (fair lending: a birth date is a protected-trait proxy). */
const OTHER_ROWS: Record<string, keyof ListRule | null> = { loan: "closedFrom", subjectProperty: "subject", ownFields: "ownField", tags: "tagsAny", birthday: null };

describe("D120 every Details field is searchable", () => {
  it("each editable field maps to a rule the schema has (or a stated reason)", () => {
    const keys = Object.keys(ListRuleSchema.shape);
    for (const f of EDIT_FIELDS) {
      expect(f in SEARCHED_BY, `${f}: add it to SEARCHED_BY`).toBe(true);
      const k = SEARCHED_BY[f];
      if (k) expect(keys).toContain(k);
    }
    for (const k of Object.values(OTHER_ROWS)) if (k) expect(keys).toContain(k);
    expect(cp.edit.referredBy).toBeTruthy();
  });
});

describe("D120.2 the Ask result line", () => {
  it("says how many match and how many of them can be texted", () => {
    const a = lc.ask;
    expect(a.found(1, false)).toBe("1 person");
    expect(a.found(1200, false)).toBe("1,200 people");
    expect(a.found(2, true)).toBe("2 agents");
    expect(a.foundTextable(3, 4, 4)).toBe("3 can be texted today");
    expect(a.foundTextable(3, 25, 80)).toBe("3 of the first 25 can be texted today");
    expect(a.hint).toMatch(/Tap a chip to change it/);
    expect(a.foundNone).toMatch(/Tap the chip/);
  });
});
