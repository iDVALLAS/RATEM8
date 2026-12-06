import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { previewPicked, recordPickedConsent, type Who } from "./bulk-consent";
import { MemoryContactStore, setContactStoreForTests } from "./store";
import { importBatch, recordConsent, summarize } from "./service";
import { defaultSettings, withHow, type PickSettings } from "./pick-consent";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { decide } from "@/lib/send-gate/gate";
import { dncNeeded, recordDncBulk, recordRndBulk, rndNeeded } from "@/lib/messaging/service";

const NOW = new Date("2026-11-19T18:00:00Z");
const me: User = { id: "lo1", email: "lo1@x.com", name: "Pat", role: "lo", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
const rec = (over: Record<string, unknown> = {}) => ({ firstName: "Ann", lastName: "Lee", email: null, phone: "+12065551234", phone2: null, street: null, city: null, state: "WA", zip: null, relationship: "past_client", tags: [], notes: null, loan: { closedOn: "2023-05-01", amount: 1, noteRate: 6 }, agent: null, attestedOptIns: [] as ("text" | "call" | "email")[], ...over });
const BOOK: Who = { importId: null, scope: "", since: null };
const yes = { ours: true, aiVoice: false };
const pastOnly = (): PickSettings => defaultSettings({ past: 1, agents: 0, leads: 0, others: 0 });
const gateFor = (s: ReturnType<typeof summarize>, purpose: "service" | "marketing", relationship = "past_client") =>
  decide({ channel: "text", purpose, manual: false, contact: { locked: false, state: "WA", hasPhone: true, hasEmail: false, relationship, ebrClosedOn: null }, consent: s, licensedStates: ["WA"], dnc: { onList: false, checkedAt: "2026-11-15T00:00:00Z" }, sent: { callsLast24h: 0, textsLast24h: 0, textsLast7d: 0 }, now: NOW });

describe("Record permission for the people you picked (D116)", () => {
  let store: MemoryContactStore;
  beforeEach(() => {
    store = new MemoryContactStore();
    setContactStoreForTests(store);
    setAccountStoreForTests(new MemoryAccountStore());
  });
  afterEach(() => {
    setContactStoreForTests(null);
    setAccountStoreForTests(null);
  });

  it("with nobody picked: your own past clients only, never anyone who said stop or a previous employer's list", async () => {
    await importBatch(me, "contacts", [rec(), rec({ firstName: "Bo", phone: "+12065552222" }), rec({ firstName: "Cy", phone: "+12065553333", relationship: "lead", loan: null })], "a.csv", "personal", NOW);
    await importBatch(me, "contacts", [rec({ firstName: "Di", phone: "+12065554444" })], "old.csv", "prior_employer", NOW);
    await importBatch({ ...me, id: "lo2", email: "lo2@x.com" }, "contacts", [rec({ firstName: "Ed", phone: "+12065555555" })], "b.csv", "personal", NOW);
    const bo = (await store.list({ q: "Bo" })).contacts[0];
    await recordConsent(me, bo.id, { channel: "text", purpose: "marketing", granted: false, evidence: "revoked", proof: "STOP" }, new Date(NOW.getTime() - 1000));
    const p = await previewPicked(me, BOOK);
    expect(p).toMatchObject({ mode: "book", total: 3, counts: { past: 1, agents: 0, leads: 0, others: 0 }, left: { stopped: 1, held: 1, notYours: 0 }, canRecord: true });
    const r = await recordPickedConsent(me, BOOK, pastOnly(), yes, NOW);
    expect(r).toMatchObject({ ok: true, people: 1, entries: 4, already: 0, byGroup: { past: 1 } });
    const ann = (await store.list({ q: "Ann" })).contacts[0];
    const s = summarize(await store.consents(ann.id));
    expect(s.text.marketing).toMatchObject({ granted: true, evidence: "written" });
    expect(s.call.service).toMatchObject({ granted: true, evidence: "written" });
    expect(s.text.marketing.proof).toMatch(/loan application, e-signed at application \(recorded for past clients by lo1@x\.com, 2026-11-19\)/);
    // Bo's stop still wins, and the lead was never touched.
    expect(summarize(await store.consents(bo.id)).text.marketing.evidence).toBe("revoked");
    const cy = (await store.list({ q: "Cy" })).contacts[0];
    expect(await store.consents(cy.id)).toEqual([]);
    expect(gateFor(s, "marketing").allowed).toBe(true);
    // A second run changes nothing.
    expect(await recordPickedConsent(me, BOOK, pastOnly(), yes, NOW)).toMatchObject({ ok: true, people: 1, entries: 0, already: 1 });
  });

  it("573 agents picked from a list: one setting covers them all; on your word, deal-update texts can go and check-in texts can't", async () => {
    const agents = Array.from({ length: 573 }, (_, i) => rec({ firstName: `Agent${i}`, lastName: "Realty", phone: `+1206${String(5_000_000 + i).padStart(7, "0")}`, relationship: "agent", loan: null }));
    // The browser sends a file in batches of up to 500.
    await importBatch(me, "agents", agents.slice(0, 500), "agents.csv", "personal", NOW);
    await importBatch(me, "agents", agents.slice(500), "agents.csv", "personal", NOW);
    const who: Who = { importId: null, scope: "scope=list&kind=agent", since: null };
    const p = await previewPicked(me, who);
    expect(p).toMatchObject({ mode: "picked", total: 573, counts: { past: 0, agents: 573, leads: 0, others: 0 } });
    const s = defaultSettings(p.counts);
    expect(s.agents).toMatchObject({ on: true, how: "attested" });
    expect(s.past.on).toBe(false);
    const r = await recordPickedConsent(me, who, s, yes, NOW);
    expect(r).toMatchObject({ ok: true, people: 573, byGroup: { agents: 573 } });
    const one = (await store.list({ q: "Agent7" })).contacts[0];
    const sum = summarize(await store.consents(one.id));
    expect(sum.text.service).toMatchObject({ granted: true, evidence: "attested" });
    expect(sum.text.service.proof).toMatch(/\(recorded by lo1@x\.com, 2026-11-19\)$/);
    expect(sum.text.service.proof).not.toMatch(/past clients/);
    expect(gateFor(sum, "service", "agent").allowed).toBe(true);
    expect(gateFor(sum, "marketing", "agent").allowed).toBe(false);
    // Upgrading to a signed yes later replaces your word.
    const signed = { ...s, agents: withHow(s.agents, "agents", "written") };
    expect(await recordPickedConsent(me, who, signed, yes, NOW)).toMatchObject({ ok: true, people: 573, already: 0 });
    expect(summarize(await store.consents(one.id)).text.marketing).toMatchObject({ granted: true, evidence: "written" });
  });

  it("a mixed pick: only the ticked rows get it, each with its own way of knowing", async () => {
    await importBatch(me, "contacts", [rec(), rec({ firstName: "Cy", phone: "+12065553333", relationship: "lead", loan: null })], "a.csv", "personal", NOW);
    await importBatch(me, "agents", [rec({ firstName: "Al", phone: "+12065559999", relationship: "agent", loan: null })], "b.csv", "personal", NOW);
    const ids = (await store.list({})).contacts.map((c) => c.id);
    const who: Who = { importId: null, scope: `ids=${ids.join(",")}`, since: null };
    const p = await previewPicked(me, who);
    expect(p.counts).toEqual({ past: 1, agents: 1, leads: 1, others: 0 });
    const s = defaultSettings(p.counts);
    expect([s.past.on, s.agents.on, s.leads.on]).toEqual([true, true, false]);
    expect(await recordPickedConsent(me, who, s, yes, NOW)).toMatchObject({ ok: true, people: 2, byGroup: { past: 1, agents: 1, leads: 0 } });
    const cy = (await store.list({ q: "Cy" })).contacts[0];
    expect(await store.consents(cy.id)).toEqual([]);
  });

  it("needs a group, something ticked, proof, the confirmation, and a separate yes for AI voice; never an assistant", async () => {
    await importBatch(me, "contacts", [rec()], "a.csv", "personal", NOW);
    const s = pastOnly();
    expect(await recordPickedConsent(me, BOOK, { ...s, past: { ...s.past, on: false } }, yes, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/at least one group/) });
    expect(await recordPickedConsent(me, BOOK, { ...s, past: { ...s.past, kinds: { textService: false, textMarketing: false, callService: false, callMarketing: false, aiCall: false } } }, yes, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/covers/) });
    expect(await recordPickedConsent(me, BOOK, { ...s, past: { ...s.past, proof: "yes" } }, yes, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/proof/) });
    expect(await recordPickedConsent(me, BOOK, s, { ours: false, aiVoice: false }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/current company/) });
    const ai = { ...s, past: { ...s.past, kinds: { ...s.past.kinds, aiCall: true } } };
    expect(await recordPickedConsent(me, BOOK, ai, yes, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/AI voice/) });
    expect(await recordPickedConsent(me, BOOK, { ...s, extra: 1 }, yes, NOW)).toMatchObject({ ok: false });
    expect(await recordPickedConsent({ ...me, role: "assistant" }, BOOK, s, yes, NOW)).toMatchObject({ ok: false });
    expect(await recordPickedConsent(me, BOOK, ai, { ours: true, aiVoice: true }, NOW)).toMatchObject({ ok: true, people: 1, entries: 6 });
  });

  it("D21: lists the numbers that need a reassigned-number check (only the picked people when picked), and takes the results in bulk", async () => {
    await importBatch(me, "contacts", [rec(), rec({ firstName: "Bo", phone: "+12065552222" })], "a.csv", "personal", NOW);
    await recordPickedConsent(me, BOOK, pastOnly(), yes, NOW);
    const need = await rndNeeded(me, NOW);
    expect(need.map((x) => x.name).sort()).toEqual(["Ann Lee", "Bo Lee"]);
    expect(need.find((x) => x.name === "Ann Lee")).toEqual({ phone: "+12065551234", since: "2023-05-01", name: "Ann Lee" });
    const ann = (await store.list({ q: "Ann" })).contacts[0];
    expect(await rndNeeded(me, NOW, [ann])).toEqual([{ phone: "+12065551234", since: "2023-05-01", name: "Ann Lee" }]);
    const r = await recordRndBulk(me, "(206) 555-1234, 2023-05-01, no\n(999) 555-0000, 2023-05-01, no\nnot a line", "FCC RND", NOW);
    expect(r).toEqual({ updated: 1, skipped: 2 });
    const fresh = (await store.list({ q: "Ann" })).contacts[0];
    expect(await rndNeeded(me, NOW, [fresh])).toEqual([]);
  });

  it("D29: lists numbers needing a do-not-call check and takes the results in bulk", async () => {
    await importBatch(me, "contacts", [rec(), rec({ firstName: "Bo", phone: "+12065552222" })], "a.csv", "personal", NOW);
    expect((await dncNeeded(me, NOW)).map((x) => x.phone).sort()).toEqual(["+12065551234", "+12065552222"]);
    const r = await recordDncBulk(me, "(206) 555-1234, no\n206-555-2222, yes\n(999) 555-0000, no\n(206) 555-1234, maybe", "Vendor", NOW);
    expect(r).toEqual({ updated: 2, skipped: 2 });
    expect(await dncNeeded(me, NOW)).toEqual([]);
    const bo = (await store.list({ q: "Bo" })).contacts[0];
    expect(bo.dnc).toMatchObject({ onList: true, source: "Vendor" });
  });
});
