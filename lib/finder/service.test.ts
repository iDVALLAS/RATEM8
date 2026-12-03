import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryContactStore, setContactStoreForTests, contactStore } from "@/lib/contacts/store";
import { MemoryPipelineStore, setPipelineStoreForTests } from "@/lib/pipeline/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { ingest, readPayload } from "@/lib/pipeline/intake";
import { recordConsent } from "@/lib/contacts/service";
import { writeForContact, type WriteCall } from "@/lib/concierge/write";
import { retrAgent } from "@/lib/agents/lists";
import { writeCopy } from "@/lib/content/write-with-m8";
import { POST } from "@/app/api/finder/inbound/route";
import { MemoryFinderStore, finderStore, setFinderStoreForTests } from "./store";
import { addToContacts, canManageFinder, detailsOf, finderAgentFromPartner, finderBook, ingestVendor, readAgent, readBook, removeAgent, removeDetail, setHidden, syncBook } from "./service";
import { connectionLink, createFinderKey } from "./keys";
import { requestRemoval, reviewRemoval, confirmRemoval } from "./suppress";
import { applyStateFile } from "./state-run";
import { caDreMloAdapter } from "./adapters/ca-dre-mlo";

/** D106 Agent Finder with its stores: own loans, the vendor connection link, removals across books, and vendor data kept from AI. */

const user = (id: string, role: User["role"] = "lo", extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: id, role, mloId: "mlo-001", status: "active", createdAt: "2026-11-01T00:00:00Z", createdBy: "t", ...extra });
const lo = user("lo1");
const other = user("lo2");
const helper = user("as1", "assistant", { assistsUserId: "lo1" });
const NOW = new Date("2026-12-02T18:00:00Z");
const fixture = (n: string) => new Uint8Array(readFileSync(join(process.cwd(), "fixtures", "finder", n)));
const retr = (over: Record<string, unknown> = {}) => ({ "Agent Name": "Dana Whitfield", Company: "Summit Realty", Email: "dana@summit.example.com", Mobile: "(425) 321-0123", "License Number": "123456", "License State": "WA", "Buyer Count": "31", "Partner LOs Used": "Alex Rivera (800001) - Harbor Example Mortgage: 9; Kim Ng: 3", ...over });
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => POST(new Request(url, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } }));

let accounts: MemoryAccountStore;
const saved = { ...process.env };
beforeEach(async () => {
  accounts = new MemoryAccountStore();
  setAccountStoreForTests(accounts);
  for (const u of [lo, other, helper]) await accounts.putUser(u);
  setContactStoreForTests(new MemoryContactStore());
  setPipelineStoreForTests(new MemoryPipelineStore());
  setTouchStoreForTests(new MemoryTouchStore());
  setConciergeStoreForTests(new MemoryConciergeStore());
  setFinderStoreForTests(new MemoryFinderStore());
  for (const k of Object.keys(process.env)) if (k.startsWith("TWILIO_") || k === "ANTHROPIC_API_KEY" || k === "CC_ANTHROPIC_API_KEY" || k === "RESEND_API_KEY" || k === "CC_FINDER") delete process.env[k];
});
afterEach(() => {
  process.env = { ...saved };
  for (const f of [setAccountStoreForTests, setContactStoreForTests, setPipelineStoreForTests, setTouchStoreForTests, setConciergeStoreForTests, setFinderStoreForTests]) f(null);
  vi.restoreAllMocks();
});

describe("D106 your own closed loans", () => {
  it("a funded loan's agents (from the loan system) become your agents, with the closing as 'a client of yours'", async () => {
    const u = readPayload({ "Loan Number": "A-1", "Loan Status": "Funded", "Borrower Name": "Ann Lee", "Closing Date": "2026-10-21", "Buyer Agent Name": "Pat Jones", "Buyer Agent Brokerage": "Harbor Realty", "Buyer Agent Email": "pat@harbor.example.com", "Seller Agent Name": "Sam Ortiz" })!;
    await ingest("lo1", u, "encompass", NOW);
    const r = await syncBook("lo1", NOW);
    expect(r.agents).toBe(2);
    const { agents, events } = await readBook("lo1");
    const pat = agents.find((a) => a.lastName === "Jones")!;
    expect(pat).toMatchObject({ firstName: "Pat", firm: "Harbor Realty", sources: ["own_loans"] });
    expect(pat.closings).toHaveLength(1);
    expect(JSON.stringify(pat)).not.toMatch(/Ann|Lee/);
    expect(events.get(pat.id)?.map((e) => e.kind)).toEqual(["new_partner"]);
    // Another loan officer's book has none of it.
    expect((await readBook("lo2")).agents).toEqual([]);
  });

  it("an agent already in Contacts is the same agent (matched by email); a second sync changes nothing", async () => {
    const u = readPayload({ "Loan Number": "A-2", "Loan Status": "Closed", "Borrower Name": "Bo Park", "Closing Date": "2026-09-01", "Buyer Agent Name": "Pat Jones", "Buyer Agent Email": "pat@harbor.example.com" })!;
    await ingest("lo1", u, "arive", NOW);
    await contactStore().put({ id: "c_agent00001", ownerUserId: "lo1", kind: "agent", provenance: "agent_partner", locked: false, source: "manual", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", firstName: "Pat", lastName: "Jones", email: "pat@harbor.example.com", phone: null, phone2: null, street: null, city: "Seattle", state: "WA", zip: null, relationship: "agent", tags: [], notes: null, loan: null, agent: { brokerage: "Harbor Realty" } as never });
    await syncBook("lo1", NOW);
    const first = (await readBook("lo1")).agents;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ contactId: "c_agent00001", sources: ["own_loans", "own_contacts"] });
    await syncBook("lo1", NOW);
    expect((await readBook("lo1")).agents.map((a) => a.id)).toEqual(first.map((a) => a.id));
  });
});

describe("D106 the connection link (webhook auth and books)", () => {
  it("no key or a wrong key is 401; a key writes only to its own loan officer's book, whatever the body says", async () => {
    const key = await createFinderKey("lo2", "retr", NOW);
    expect(connectionLink("https://x.test", key, "retr")).toBe(`https://x.test/api/finder/inbound?source=retr&key=${key}`);
    expect((await post("http://x.test/api/finder/inbound", retr())).status).toBe(401);
    expect((await post("http://x.test/api/finder/inbound?key=cfk_wrongwrongwrongwrongwrongwrongwr", retr())).status).toBe(401);
    expect((await post("http://x.test/api/finder/inbound?key=nonsense", retr())).status).toBe(401);
    const res = await post(`http://x.test/api/finder/inbound?key=${key}`, { agents: [retr({ ownerUserId: "lo1", owner: "lo1" })] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, received: 1, saved: 1 });
    expect((await readBook("lo1")).agents).toEqual([]);
    const mine = (await readBook("lo2")).agents;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ ownerUserId: "lo2", sources: ["vendor_retr"], vendorRaw: { ownerUserId: "lo1", owner: "lo1" } });
    // The header works too, and an answer never echoes what was sent.
    const viaHeader = await post("http://x.test/api/finder/inbound", [retr({ "Agent Name": "Kim Ng", Email: "kim@x.example.com", "License Number": "777777" })], { "X-CC-Key": key });
    expect(JSON.stringify(await viaHeader.json())).not.toContain("Kim");
    // A loan officer who's no longer active: the key stops working. Off: not found.
    await accounts.putUser({ ...other, status: "disabled" });
    expect((await post(`http://x.test/api/finder/inbound?key=${key}`, retr())).status).toBe(401);
    process.env.CC_FINDER = "false";
    expect((await post(`http://x.test/api/finder/inbound?key=${key}`, retr())).status).toBe(404);
  });

  it("a later delivery that shows a new top loan officer makes a 'loan partner changed' event that survives the next sync", async () => {
    await ingestVendor("lo1", "retr", retr(), new Date("2026-11-01T12:00:00Z"));
    await ingestVendor("lo1", "retr", retr({ "Partner LOs Used": "Kim Ng (800009): 6; Alex Rivera (800001): 1" }), new Date("2026-11-20T12:00:00Z"));
    await syncBook("lo1", NOW);
    const { agents, events } = await readBook("lo1");
    expect(events.get(agents[0].id)?.map((e) => [e.kind, e.origin])).toEqual([["loyalty_shift", "delivery"]]);
  });

  it("two deliveries on the same day: the newer brokerage is the one shown", async () => {
    await ingestVendor("lo1", "retr", retr({ Company: "Lakeline Realty" }), new Date("2026-12-02T09:00:00Z"));
    await ingestVendor("lo1", "retr", retr({ Company: "Summit Realty" }), new Date("2026-12-02T09:05:00Z"));
    await syncBook("lo1", NOW);
    const { agents } = await readBook("lo1");
    expect(agents).toHaveLength(1);
    expect(agents[0].firm).toBe("Summit Realty");
    expect(detailsOf(agents[0], "firm").map((d) => d.value)).toEqual(["Summit Realty", "Lakeline Realty"]);
  });
});

describe("D106 public loan officer files join your feed by NMLS ID", () => {
  it("California's day 2 file: your agent's usual loan officer moved companies", async () => {
    await applyStateFile(caDreMloAdapter, fixture("ca-dre-mlo-day1.xls"), new Date("2026-11-30T14:00:00Z"));
    expect((await applyStateFile(caDreMloAdapter, fixture("ca-dre-mlo-day2.xls"), new Date("2026-12-01T14:00:00Z"))).status).toBe("ran");
    await ingestVendor("lo1", "retr", retr(), new Date("2026-11-20T12:00:00Z"));
    await syncBook("lo1", NOW);
    const { agents, events } = await readBook("lo1");
    const ev = events.get(agents[0].id)!;
    expect(ev.map((e) => e.kind)).toEqual(["lo_company_change"]);
    expect(ev[0]).toMatchObject({ source: "ca_dre_mlo", origin: "platform", detail: { loName: "Alex Rivera", count: 9, to: "Summit Sample Lending" } });
  });
});

describe("D106 agents can ask to be removed: across every book, and kept out", () => {
  it("removes them from every book at once, keeps them out of syncs and deliveries, and only 'Not genuine' lets them back", async () => {
    await ingestVendor("lo1", "retr", retr(), NOW);
    await ingestVendor("lo2", "mmi", retr({ "License Number": "", Email: "DANA@summit.example.com" }), NOW);
    const u = readPayload({ "Loan Number": "A-3", "Loan Status": "Funded", "Borrower Name": "Cy Do", "Closing Date": "2026-10-01", "Buyer Agent Name": "Dana Whitfield", "Buyer Agent License": "123456", "Buyer Agent Email": "dana@summit.example.com" })!;
    await ingest("lo2", u, "lendingpad", NOW);
    await syncBook("lo2", NOW);
    expect((await readBook("lo1")).agents).toHaveLength(1);
    expect((await readBook("lo2")).agents).toHaveLength(1);
    const mails: { to: string; text: string }[] = [];
    const r = await requestRemoval({ state: "wa", license: "123 456", email: "dana@summit.example.com" }, "https://x.test", NOW, async (m) => (mails.push(m), true));
    expect(r).toMatchObject({ ok: true, emailed: true });
    expect((await readBook("lo1")).agents).toEqual([]);
    expect((await readBook("lo2")).agents).toEqual([]);
    expect(mails[0].text).toMatch(/https:\/\/x\.test\/agents\/remove\/confirm\?t=/);
    // Kept out: the next delivery, and the next sync of a loan that names them.
    expect(await ingestVendor("lo1", "retr", retr(), NOW)).toMatchObject({ saved: 0, skipped: 1 });
    await syncBook("lo2", NOW);
    expect((await readBook("lo2")).agents).toEqual([]);
    expect(await finderAgentFromPartner("lo1", { firstName: "Dana", lastName: "Whitfield", email: "dana@summit.example.com" }, NOW)).toBeNull();
    // The emailed link confirms (once).
    const token = decodeURIComponent(mails[0].text.match(/t=([^\s]+)/)![1]);
    expect(await confirmRemoval(token, NOW)).toBe(true);
    expect(await confirmRemoval(token, NOW)).toBe(false);
    // The removal list keeps no address.
    expect(JSON.stringify(await finderStore().removals())).not.toContain("summit.example.com");
    // Not genuine: they come back on the next delivery.
    const [req] = await finderStore().removals();
    await reviewRemoval("owner@x.com", req.id, "rejected", NOW);
    expect(await ingestVendor("lo1", "retr", retr(), NOW)).toMatchObject({ saved: 1 });
  });

  it("without email it waits for the owner's review but suppresses at once; bad input is refused", async () => {
    expect(await requestRemoval({ state: "ZZ", license: "123456", email: "a@b.com" }, "https://x.test", NOW, undefined)).toEqual({ ok: false, error: "state" });
    expect(await requestRemoval({ state: "WA", license: "abc", email: "a@b.com" }, "https://x.test", NOW)).toEqual({ ok: false, error: "license" });
    expect(await requestRemoval({ state: "WA", license: "123456", email: "nope" }, "https://x.test", NOW)).toEqual({ ok: false, error: "email" });
    await ingestVendor("lo1", "retr", retr(), NOW);
    expect(await requestRemoval({ state: "WA", license: "123456", email: "someone@else.example.com" }, "https://x.test", NOW)).toMatchObject({ ok: true, emailed: false });
    expect((await finderStore().removals())[0].status).toBe("review");
    expect((await readBook("lo1")).agents).toEqual([]);
  });
});

describe("D106 vendor data never goes to AI", () => {
  it("an agent added from your vendor feed gets a plain template from Write it with M8, and the team run treats them like a RETR agent", async () => {
    await ingestVendor("lo1", "retr", retr(), NOW);
    const [a] = (await readBook("lo1")).agents;
    const added = await addToContacts(lo, a.id, NOW);
    expect(added).toMatchObject({ ok: true, existed: false });
    const c = (await contactStore().get((added as { contactId: string }).contactId))!;
    expect(c).toMatchObject({ kind: "agent", source: "finder:vendor:retr", tags: ["Agent Finder"], agent: { brokerage: "Summit Realty", volume: null, buyerUnits: null } });
    expect(await contactStore().consentsFor([c.id])).toEqual([]);
    expect(retrAgent(c)).toBe(true);
    for (const purpose of ["service", "marketing"] as const) await recordConsent(lo, c.id, { channel: "email", purpose, granted: true, evidence: "written", proof: "business card" }, new Date(NOW.getTime() - 3_600_000));
    const call = vi.fn<WriteCall>(async () => ({ json: JSON.stringify({ subject: "Hi", body: "Hi Dana" }), stop: "end_turn" }));
    const r = await writeForContact(lo, c.id, "email", { topic: "listing_help", ask: "" }, { now: NOW, call });
    expect(call).not.toHaveBeenCalled();
    expect(r).toMatchObject({ kind: "draft", by: "template" });
    expect(JSON.stringify(r)).toContain(writeCopy.vendorWhy);
    // Adding again finds the same contact.
    expect(await addToContacts(lo, a.id, NOW)).toMatchObject({ ok: true, existed: true, contactId: c.id });
  });
});

describe("D106 the loan officer's own changes", () => {
  it("Wrong? Remove keeps a detail out of later deliveries; Not a fit hides; Remove keeps them off after a sync; assistants work their loan officer's book", async () => {
    await ingestVendor("lo1", "retr", retr(), NOW);
    const [a] = (await readBook("lo1")).agents;
    expect(await removeDetail(lo, a.id, "phone", "+14253210123", NOW)).toBe(true);
    await ingestVendor("lo1", "retr", retr(), NOW);
    expect((await readAgent("lo1", a.id))!.agent.details.some((d) => d.field === "phone")).toBe(false);
    expect(finderBook(helper)).toBe("lo1");
    expect(canManageFinder(helper)).toBe(false);
    expect(await setHidden(helper, a.id, true, NOW)).toBe(true);
    expect((await readAgent("lo1", a.id))!.agent.hidden).toBe(true);
    expect(await removeAgent(helper, a.id, NOW)).toBe(false);
    expect(await removeAgent(lo, a.id, NOW)).toBe(true);
    await syncBook("lo1", NOW);
    expect((await readAgent("lo1", a.id))!.agent).toMatchObject({ hidden: true, vendorRaw: null });
    // Another loan officer can't touch this book's agent.
    expect(await setHidden(other, a.id, false, NOW)).toBe(false);
    expect(await readAgent("lo2", a.id)).toBeNull();
  });
});
