/**
 * D96: permission recorded in the pop-up after an import (owner, 2026-11-30, "A with C").
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryCampaignStore, setCampaignStoreForTests } from "@/lib/campaigns/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { decide } from "@/lib/send-gate/gate";
import { contactsImportCopy } from "@/lib/content/contacts-import";
import { eventId, leadEventStore, MemoryLeadEventStore, setLeadEventStoreForTests } from "@/lib/leads/events";
import { syncLeadEvents } from "@/lib/leads/sync";
import { previewImportConsent, recordImportConsent, type ImportConsentInput } from "./bulk-consent";
import { allState, chunks, DEFAULT_KINDS, entriesFor, groupState, nameMatches, pairsFor, saidStop, selection, setAll, sortPeople, toggleAll, type Kinds } from "./import-consent";
import { MemoryImportStore, setImportStoreForTests, startImport, undoImport } from "./imports";
import type { ImportRecord } from "./mapping";
import { importBatch, summarize } from "./service";
import { CONSENT_BATCH, MemoryContactStore, NeonContactStore, PUT_BATCH, setContactStoreForTests, type ConsentEntry, type Contact } from "./store";

const NOW = new Date("2026-11-30T18:00:00Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const TAG = contactsImportCopy.done.dialog.checkTag;
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: id, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
let n = 0;
const rec = (first: string, over: Partial<ImportRecord> = {}): ImportRecord => ({
  firstName: first,
  lastName: "Lee",
  email: `${first.toLowerCase()}@x.com`,
  phone: `+1206555${String(1000 + n++).slice(-4)}`,
  phone2: null,
  street: null,
  city: null,
  state: "WA",
  zip: null,
  relationship: "past_client",
  tags: [],
  notes: null,
  loan: { closedOn: "2025-05-01", amount: 1, noteRate: 6 },
  agent: null,
  attestedOptIns: [],
  ...over,
});
const allow = (over: Partial<ImportConsentInput> = {}): ImportConsentInput => ({ past: true, others: false, unticked: [], kinds: DEFAULT_KINDS, proof: "Consent in our loan application", ...over });

describe("D96 pure rules", () => {
  it("Consent for all: ticked, unticked or mixed, and it never ticks recorded or AI-voice calls", () => {
    expect(allState(DEFAULT_KINDS)).toBe("all");
    expect(DEFAULT_KINDS.aiCall).toBe(false);
    const some: Kinds = { ...DEFAULT_KINDS, marketing: false };
    expect(allState(some)).toBe("mixed");
    expect(allState(setAll(DEFAULT_KINDS, false))).toBe("none");
    // From mixed or none, a click ticks all four; ai_call stays unticked.
    expect(toggleAll(some)).toEqual({ text: true, call: true, service: true, marketing: true, aiCall: false });
    expect(toggleAll(setAll(DEFAULT_KINDS, false)).aiCall).toBe(false);
    // From all, a click unticks the four; a ticked ai_call stays as the loan officer left it.
    expect(toggleAll({ ...DEFAULT_KINDS, aiCall: true })).toEqual({ text: false, call: false, service: false, marketing: false, aiCall: true });
    expect(allState({ ...setAll(DEFAULT_KINDS, false), aiCall: true })).toBe("none");
  });

  it("maps the boxes to the page's channel and purpose pairs; AI-voice only for past clients", () => {
    expect(pairsFor(DEFAULT_KINDS, "past")).toEqual([
      { channel: "text", purpose: "service" },
      { channel: "text", purpose: "marketing" },
      { channel: "call", purpose: "service" },
      { channel: "call", purpose: "marketing" },
    ]);
    expect(pairsFor({ ...DEFAULT_KINDS, aiCall: true }, "past").filter((p) => p.channel === "ai_call")).toHaveLength(2);
    expect(pairsFor({ ...DEFAULT_KINDS, aiCall: true }, "others").some((p) => p.channel === "ai_call")).toBe(false);
    expect(pairsFor({ ...DEFAULT_KINDS, service: false, marketing: false }, "past")).toEqual([]);
  });

  it("sorts people into the groups and counts who's left out, first reason only", () => {
    const p = (id: string, o: Partial<Contact> = {}) => ({ id, kind: "contact" as const, relationship: "past_client", locked: false, provenance: "personal", dnc: null, ...o });
    const people = [p("a"), p("b", { relationship: "lead" }), p("c", { kind: "agent", relationship: "agent" }), p("d", { locked: true }), p("e", { provenance: "prior_employer" }), p("f"), p("g", { dnc: { onList: true, checkedAt: "", source: "" } }), p("h", { relationship: "agent" })];
    const stop = { contactId: "f", channel: "call", purpose: "marketing", granted: false, evidence: "revoked", at: "2026-01-01" };
    const s = sortPeople(people, [stop]);
    expect(s.past.map((x) => x.id)).toEqual(["a"]);
    expect(s.others.map((x) => x.id)).toEqual(["b"]);
    expect(s.left).toEqual({ stopped: 1, held: 2, dnc: 1, agents: 2 });
    // A stop followed by a later yes (they texted back START) is no longer a stop; an email stop isn't a phone stop.
    expect(saidStop([stop, { ...stop, granted: true, evidence: "text_reply", at: "2026-02-01" }])).toBe(false);
    expect(saidStop([{ ...stop, channel: "email" }])).toBe(false);
  });

  it("selection: the ticked people per group and exactly the rest as not allowed", () => {
    const g = { past: [{ id: "p1" }, { id: "p2" }, { id: "p3" }], others: [{ id: "o1" }, { id: "o2" }] };
    const a = selection(g, { past: true, others: false, unticked: ["p2"] });
    expect(a.past.map((x) => x.id)).toEqual(["p1", "p3"]);
    expect(a.others).toEqual([]);
    expect(a.notAllowed.map((x) => x.id)).toEqual(["p2", "o1", "o2"]);
    const all = selection(g, { past: true, others: true, unticked: [] });
    expect(all.notAllowed).toEqual([]);
    expect(groupState(["p1", "p2"], true, new Set(["p2"]))).toBe("mixed");
    expect(groupState(["p1", "p2"], true, new Set(["p1", "p2"]))).toBe("none");
    expect(groupState(["p1"], false, new Set())).toBe("none");
    expect(groupState(["p1"], true, new Set())).toBe("all");
  });

  it("writes nothing new over a yes already on file, but signed consent replaces a yes on your word", () => {
    const base = { proof: "x", at: "2026-11-30T00:00:00Z", actor: "lo", importId: "imp_abcdefgh" };
    const had = (evidence: string) => [{ contactId: "c", channel: "text", purpose: "service", granted: true, evidence, at: "2026-01-01" }];
    expect(entriesFor("c", "past", DEFAULT_KINDS, had("web_form"), base).map((e) => `${e.channel}:${e.purpose}`)).not.toContain("text:service");
    expect(entriesFor("c", "past", DEFAULT_KINDS, had("attested"), base).map((e) => `${e.channel}:${e.purpose}`)).toContain("text:service");
    expect(entriesFor("c", "others", DEFAULT_KINDS, had("attested"), base).map((e) => `${e.channel}:${e.purpose}`)).not.toContain("text:service");
    expect(entriesFor("c", "others", DEFAULT_KINDS, [], base).every((e) => e.evidence === "attested" && e.importId === "imp_abcdefgh")).toBe(true);
  });

  it("batches, and the name search", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 500)).toEqual([]);
    expect(nameMatches("José Álvarez", "jose alv")).toBe(true);
    expect(nameMatches("Ann Lee", "bo")).toBe(false);
  });
});

describe("D96 recording from the pop-up", () => {
  let store: MemoryContactStore;
  const lo = user("lo1", "lo");
  beforeEach(() => {
    store = new MemoryContactStore();
    setContactStoreForTests(store);
    setAccountStoreForTests(new MemoryAccountStore());
    setTouchStoreForTests(new MemoryTouchStore());
    setImportStoreForTests(new MemoryImportStore());
    setCampaignStoreForTests(new MemoryCampaignStore());
    setLeadEventStoreForTests(new MemoryLeadEventStore());
  });
  afterEach(() => {
    setContactStoreForTests(null);
    setAccountStoreForTests(null);
    setTouchStoreForTests(null);
    setImportStoreForTests(null);
    setCampaignStoreForTests(null);
    setLeadEventStoreForTests(null);
  });

  /** A mixed import: 3 past clients, 2 others, an agent, a stop, someone on do-not-call. Plus a previous employer's list. */
  async function seed() {
    const run = await startImport(lo, { kind: "contacts", files: ["mix.csv"], provenance: "personal", mode: "fill", tags: [] }, NOW);
    const rows = [rec("Ann"), rec("Bo"), rec("Cy"), rec("Dee", { relationship: "lead", loan: null }), rec("Eve", { relationship: "sphere", loan: null }), rec("Fay", { relationship: "agent", loan: null }), rec("Gus", { optOuts: { text: "mix.csv column SMS Opt Out" } }), rec("Hal")];
    await importBatch(lo, "contacts", rows, "mix.csv", "personal", NOW, { importId: run.id });
    const hal = (await store.list({ q: "hal" })).contacts[0];
    await store.put({ ...hal, dnc: { onList: true, checkedAt: NOW.toISOString(), source: "Vendor" } });
    const old = await startImport(lo, { kind: "contacts", files: ["old.csv"], provenance: "prior_employer", mode: "fill", tags: [] }, NOW);
    await importBatch(lo, "contacts", [rec("Ida"), rec("Jo", { relationship: "lead", loan: null })], "old.csv", "prior_employer", NOW, { importId: old.id });
    const by = async (q: string) => (await store.list({ q: q.toLowerCase() })).contacts[0];
    return { run, old, by };
  }

  it("counts the groups on the server and leaves out agents, stops, do-not-call and held lists", async () => {
    const { run, old } = await seed();
    const p = await previewImportConsent(lo, run.id);
    if (!p.ok) throw new Error("preview");
    expect(p.counts).toEqual({ past: 3, others: 2 });
    expect(p.past.map((x) => x.name)).toEqual(["Ann Lee", "Bo Lee", "Cy Lee"]);
    expect(p.left).toEqual({ stopped: 1, held: 0, dnc: 1, agents: 1 });
    expect(p.canRecord).toBe(true);
    const held = await previewImportConsent(lo, old.id);
    expect(held).toMatchObject({ ok: true, counts: { past: 0, others: 0 }, left: { held: 2 } });
    // Another loan officer never sees this import.
    expect(await previewImportConsent(user("lo2", "lo"), run.id)).toEqual({ ok: false, error: "gone" });
  });

  it("“Not now” (and the preview itself) changes nothing", async () => {
    const { run } = await seed();
    const before = JSON.stringify({ c: (await store.list({ limit: 500 })).contacts, l: await store.consentsFor((await store.list({ limit: 500 })).contacts.map((c) => c.id)) });
    await previewImportConsent(lo, run.id);
    const after = JSON.stringify({ c: (await store.list({ limit: 500 })).contacts, l: await store.consentsFor((await store.list({ limit: 500 })).contacts.map((c) => c.id)) });
    expect(after).toBe(before);
    expect((await store.list({ tag: TAG })).total).toBe(0);
  });

  it("Allow records signed consent for past clients and tags exactly the people not allowed", async () => {
    const { run, by } = await seed();
    const bo = await by("Bo");
    const r = await recordImportConsent(lo, run.id, allow({ unticked: [bo.id] }), later(1));
    expect(r).toEqual({ ok: true, allowed: 2, entries: 8, already: 0, tagged: 3, tagFull: 0, left: { stopped: 1, held: 0, dnc: 1, agents: 1 }, tagOnly: false });
    const ann = await by("Ann");
    const s = summarize(await store.consents(ann.id));
    expect(s.text.marketing).toMatchObject({ granted: true, evidence: "written" });
    expect(s.call.service).toMatchObject({ granted: true, evidence: "written" });
    expect(s.ai_call.service.granted).toBe(false);
    expect(s.text.marketing.proof).toMatch(/^Consent in our loan application \(recorded by lo1@x\.com after import, 2026-11-30\)$/);
    expect((await store.consents(ann.id)).every((e) => e.importId === run.id)).toBe(true);
    // The gate reads it the same as the Record permission page's entries.
    const d = decide({ channel: "text", purpose: "marketing", manual: false, contact: { locked: false, state: "WA", hasPhone: true, hasEmail: true, relationship: "past_client", ebrClosedOn: null }, consent: s, licensedStates: ["WA"], dnc: { onList: false, checkedAt: "2026-11-29T00:00:00Z" }, sent: { callsLast24h: 0, textsLast24h: 0, textsLast7d: 0 }, now: later(2) });
    expect(d.allowed).toBe(true);
    // Tagged: Bo (unticked), Dee and Eve (others not included). Never the agent, the stop or do-not-call.
    const tagged = (await store.list({ tag: TAG })).contacts.map((c) => c.firstName).sort();
    expect(tagged).toEqual(["Bo", "Dee", "Eve"]);
    for (const name of ["Fay", "Gus", "Hal"]) {
      const c = await by(name);
      expect(c.tags).not.toContain(TAG);
      expect((await store.consents(c.id)).some((e) => e.granted && e.evidence === "written")).toBe(false);
    }
    // Gus's stop still wins.
    expect(summarize(await store.consents((await by("Gus")).id)).text.service.evidence).toBe("revoked");
  });

  it("including the others records them on the loan officer's word, and AI-voice only for past clients when ticked", async () => {
    const { run, by } = await seed();
    const r = await recordImportConsent(lo, run.id, allow({ others: true, kinds: { ...DEFAULT_KINDS, aiCall: true } }), later(1));
    expect(r).toMatchObject({ ok: true, allowed: 5, entries: 3 * 6 + 2 * 4, tagged: 0 });
    const dee = summarize(await store.consents((await by("Dee")).id));
    expect(dee.text.service).toMatchObject({ granted: true, evidence: "attested" });
    expect(dee.ai_call.service.granted).toBe(false);
    expect(summarize(await store.consents((await by("Ann")).id)).ai_call.marketing).toMatchObject({ granted: true, evidence: "written" });
    // A marketing text on your word alone is still refused by the gate.
    const g = decide({ channel: "text", purpose: "marketing", manual: false, contact: { locked: false, state: "WA", hasPhone: true, hasEmail: true, relationship: "lead", ebrClosedOn: null }, consent: dee, licensedStates: ["WA"], dnc: { onList: false, checkedAt: "2026-11-29T00:00:00Z" }, sent: { callsLast24h: 0, textsLast24h: 0, textsLast7d: 0 }, now: later(2) });
    expect(g.allowed).toBe(false);
    // Running it again adds nothing: everyone already has it on file.
    expect(await recordImportConsent(lo, run.id, allow({ others: true, kinds: { ...DEFAULT_KINDS, aiCall: true } }), later(3))).toMatchObject({ ok: true, entries: 0, already: 5 });
  });

  it("re-checks everything on the server: other books, unknown ids, empty picks, short proof, assistants", async () => {
    const { run, by } = await seed();
    // An id outside this import (here, another loan officer's person) refuses the whole request before anything changes.
    await importBatch(user("lo2", "lo"), "contacts", [rec("Zed")], "z.csv", "personal", NOW);
    const zed = (await store.list({ q: "zed" })).contacts[0];
    expect(await recordImportConsent(lo, run.id, allow({ unticked: [zed.id] }), later(1))).toMatchObject({ ok: false });
    expect(await recordImportConsent(user("lo2", "lo"), run.id, allow(), later(1))).toMatchObject({ ok: false });
    expect(await recordImportConsent(lo, run.id, allow({ past: false }), later(1))).toMatchObject({ ok: false });
    expect(await recordImportConsent(lo, run.id, allow({ kinds: { ...DEFAULT_KINDS, text: false, call: false } }), later(1))).toMatchObject({ ok: false });
    expect(await recordImportConsent(lo, run.id, allow({ proof: "yes" }), later(1))).toMatchObject({ ok: false });
    expect((await store.consentsFor([(await by("Ann")).id])).some((e) => e.granted && e.evidence === "written")).toBe(false);
    expect((await store.list({ tag: TAG })).total).toBe(0);
    // An assistant (in the officer's book) can only tag; nobody gets a yes.
    const asst = user("as1", "assistant", { assistsUserId: "lo1" });
    const r = await recordImportConsent(asst, run.id, allow({ others: true }), later(2));
    expect(r).toMatchObject({ ok: true, tagOnly: true, allowed: 0, entries: 0, tagged: 5 });
    expect((await store.consentsFor([(await by("Ann")).id])).some((e) => e.granted && e.evidence === "written")).toBe(false);
  });

  it("undoing the import takes the yeses back", async () => {
    const { run, by } = await seed();
    await recordImportConsent(lo, run.id, allow({ others: true }), later(1));
    const ann = await by("Ann");
    const dee = await by("Dee");
    // Dee was texted since, so the undo keeps her: her yes is taken back with a new entry.
    const { touchStore } = await import("@/lib/messaging/store");
    await touchStore().add({ id: "t1", contactId: dee.id, ownerUserId: "lo1", channel: "text", purpose: "service", direction: "out", body: "Hi", status: "sent", providerId: null, note: null, at: later(2).toISOString(), actor: "lo1@x.com" });
    const out = await undoImport(lo, run.id, later(5));
    expect(out.ok).toBe(true);
    // The import's own yes doesn't count as "touched": untouched people it created are gone; the log stays.
    expect(await store.get(ann.id)).toBeNull();
    expect((await store.consents(ann.id)).length).toBeGreaterThan(0);
    const kept = await store.get(dee.id);
    expect(kept).not.toBeNull();
    const s = summarize(await store.consents(dee.id));
    for (const ch of ["text", "call"] as const) for (const pu of ["service", "marketing"] as const) expect(s[ch][pu].granted).toBe(false);
  });

  it("an existing person the import touched gets the yes taken back too (signed consent included)", async () => {
    await importBatch(lo, "contacts", [rec("Kim", { email: "kim@x.com", phone: "+12065559999" })], "old.csv", "personal", NOW);
    const run = await startImport(lo, { kind: "contacts", files: ["new.csv"], provenance: "personal", mode: "newer", tags: [] }, later(1));
    await importBatch(lo, "contacts", [rec("Kim", { email: "kim@x.com", phone: "+12065559999", city: "Kent" })], "new.csv", "personal", later(1), { importId: run.id, mode: "newer" });
    expect(await recordImportConsent(lo, run.id, allow(), later(2))).toMatchObject({ ok: true, allowed: 1 });
    const kim = (await store.list({ q: "kim" })).contacts[0];
    expect(summarize(await store.consents(kim.id)).text.service.evidence).toBe("written");
    await undoImport(lo, run.id, later(3));
    expect(await store.get(kim.id)).not.toBeNull();
    expect(summarize(await store.consents(kim.id)).text.service.granted).toBe(false);
  });

  it("D87.3: an imported lead allowed here becomes one “you can call”, even if its event already exists", async () => {
    const run = await startImport(lo, { kind: "contacts", files: ["leads.csv"], provenance: "lead_vendor", mode: "fill", tags: [] }, NOW);
    await importBatch(lo, "contacts", [rec("Lu", { relationship: "lead", loan: null, leadSource: "Zillow" } as Partial<ImportRecord>)], "leads.csv", "lead_vendor", NOW, { importId: run.id });
    await syncLeadEvents(lo, { now: later(1) });
    const lu = (await store.list({ q: "lu" })).contacts[0];
    const id = eventId("lo1", lu.id, "import");
    expect((await leadEventStore().list("lo1")).find((e) => e.id === id)?.namesYou).toBe(false);
    await recordImportConsent(lo, run.id, allow({ past: false, others: true }), later(2));
    expect((await leadEventStore().list("lo1")).find((e) => e.id === id)?.namesYou).toBe(true);
  });

  it("a big import is written in batches", async () => {
    const run = await startImport(lo, { kind: "contacts", files: ["big.csv"], provenance: "personal", mode: "fill", tags: [] }, NOW);
    const rows = Array.from({ length: 1200 }, (_, i) => rec(`P${i}`, { email: `p${i}@x.com`, phone: `+1425${String(5000000 + i)}`, relationship: i % 3 ? "past_client" : "sphere" }));
    for (const part of chunks(rows, 500)) await importBatch(lo, "contacts", part, "big.csv", "personal", NOW, { importId: run.id });
    let calls = 0;
    let rows_ = 0;
    const real = store.addConsents.bind(store);
    store.addConsents = async (es: readonly ConsentEntry[]) => {
      calls++;
      rows_ += es.length;
      expect(es.length).toBeLessThanOrEqual(CONSENT_BATCH);
      return real(es);
    };
    let puts = 0;
    const realPut = store.putMany.bind(store);
    store.putMany = async (cs: readonly Contact[]) => {
      puts++;
      expect(cs.length).toBeLessThanOrEqual(PUT_BATCH);
      return realPut(cs);
    };
    const r = await recordImportConsent(lo, run.id, allow(), later(1));
    expect(r).toMatchObject({ ok: true, allowed: 800, entries: 3200, tagged: 400 });
    expect(rows_).toBe(3200);
    expect(calls).toBe(Math.ceil(3200 / CONSENT_BATCH));
    expect(puts).toBe(2);
    expect((await store.list({ tag: TAG })).total).toBe(400);
  });

  it("Neon writes many consent rows and people in one statement per batch", async () => {
    const seen: { text: string; params: unknown[] }[] = [];
    const neon = new NeonContactStore(async (text, params) => {
      seen.push({ text, params: params ?? [] });
      return [];
    });
    const e: ConsentEntry = { contactId: "c_1", channel: "text", purpose: "service", granted: true, evidence: "written", proof: "p", at: NOW.toISOString(), actor: "lo1@x.com", importId: "imp_abcdefgh" };
    await neon.addConsents(Array.from({ length: CONSENT_BATCH + 1 }, (_, i) => ({ ...e, contactId: `c_${i}` })));
    const ins = seen.filter((s) => s.text.startsWith("INSERT INTO cc_consents"));
    expect(ins).toHaveLength(2);
    expect(ins[0].params).toHaveLength(CONSENT_BATCH * 10);
    expect(ins[0].text).toContain(`($${CONSENT_BATCH * 10 - 9},`);
    expect(ins[1].params).toEqual(["c_500", "text", "service", true, "written", "p", NOW.toISOString(), "lo1@x.com", "imp_abcdefgh", null]);
    seen.length = 0;
    const c = { id: "c_x", ownerUserId: "lo1", kind: "contact", relationship: "lead", state: "WA", phone: null, email: null, firstName: "A", lastName: "B", tags: [], updatedAt: NOW.toISOString() } as unknown as Contact;
    await neon.putMany([c, { ...c, id: "c_y" }]);
    const up = seen.filter((s) => s.text.startsWith("INSERT INTO cc_contacts"));
    expect(up).toHaveLength(1);
    expect(up[0].params).toHaveLength(22);
    expect(up[0].text).toContain("ON CONFLICT (id) DO UPDATE");
  });
});
