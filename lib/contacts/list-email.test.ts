import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, accountStore, type User } from "@/lib/accounts/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { recordConsent } from "@/lib/contacts/service";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import type { sendEmail } from "@/lib/messaging/email";
import { addMailPhoto, newMemoryMailPhotoStore, setMailPhotoStoreForTests } from "@/lib/mail/photo";
import {
  audienceOf,
  checkListWords,
  DAILY_LIST_EMAILS,
  fillFor,
  firstFor,
  LIST_TOPICS,
  listEmailStore,
  MemoryListEmailStore,
  progressOf,
  runListEmail,
  setListEmailStoreForTests,
  startListEmail,
  stopListEmail,
  whoGetsIt,
  writeListEmail,
  type ListWriteCall,
} from "./list-email";

const user = (id: string, role: User["role"] = "lo"): User => ({ id, email: `${id}@x.com`, name: `Pat ${id}`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" });
const person = (id: string, owner: string, over: Partial<Contact> = {}): Contact => ({
  firstName: "Ann", lastName: "Lee", email: `${id}@x.com`, phone: null, phone2: null, street: "1 Main St", city: "Seattle", state: "WA", zip: "98101",
  relationship: "past_client", tags: [], notes: null, loan: null, agent: null,
  id, ownerUserId: owner, kind: "contact", provenance: "personal", locked: false, source: "import: a.csv",
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", ...over,
});
const NOW = new Date("2026-11-17T18:00:00Z");
const ids = (...xs: string[]) => `ids=${xs.join(",")}`;
type Send = typeof sendEmail;

let contacts: MemoryContactStore;
const saved = { ...process.env };
beforeEach(() => {
  contacts = new MemoryContactStore();
  setContactStoreForTests(contacts);
  setTouchStoreForTests(new MemoryTouchStore());
  setAccountStoreForTests(new MemoryAccountStore());
  setConciergeStoreForTests(new MemoryConciergeStore());
  setListEmailStoreForTests(new MemoryListEmailStore());
  process.env.RESEND_API_KEY = "re_test";
  process.env.LOANM8_FROM_EMAIL = "hello@example.com";
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.CC_ANTHROPIC_API_KEY;
});
afterEach(() => {
  process.env = { ...saved };
  for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setListEmailStoreForTests]) f(null);
  vi.restoreAllMocks();
});

async function seed(lo: User, n: number, allowed: number, over: Partial<Contact> = {}) {
  await accountStore().putUser?.(lo);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `c_${lo.id}x${String(i).padStart(4, "0")}`;
    await contacts.put(person(id, lo.id, { firstName: i % 2 ? "Ann" : "", ...over }));
    // Email offers need no prior yes (an unsubscribe link is enough); the ones past `allowed` unsubscribed.
    if (i >= allowed) await recordConsent(lo, id, { channel: "email", purpose: "marketing", granted: false, evidence: "revoked", proof: "unsubscribed" }, new Date(NOW.getTime() - 3_600_000));
    out.push(id);
  }
  return out;
}

const WORDS = { subject: "A quick hello", body: "Hi {first},\n\nI hope the season is treating you well. If anything about your home or plans comes up, I'm glad to help." };

describe("D121 Email a list: the words", () => {
  const lo = user("lw1");
  it("fills {first} per person and says 'there' without a first name", () => {
    expect(firstFor({ firstName: "  Maya " })).toBe("Maya");
    expect(firstFor({ firstName: "" })).toBe("there");
    expect(fillFor(lo, "", WORDS, { firstName: "Maya" }).body.startsWith("Hi Maya,")).toBe(true);
    expect(fillFor(lo, "", WORDS, { firstName: "" }).body.startsWith("Hi there,")).toBe(true);
  });
  it("checks as a send would: rates, promises, unknown fields; agents' rules for any agent on the list", () => {
    expect(checkListWords(lo, "", "client", WORDS.subject, WORDS.body).ok).toBe(true);
    expect(checkListWords(lo, "", "client", "Rates are down", "Hi {first}, rates just hit 5.99%.").ok).toBe(false);
    expect(checkListWords(lo, "", "client", "Good news", "Hi {first}, you'll be approved in a week.").ok).toBe(false);
    expect(checkListWords(lo, "", "client", "Hello", "Hi {name}, hello.").ok).toBe(false);
    const lunch = "Hi {first},\n\nLunch is on me next week if you'd like to catch up.";
    expect(checkListWords(lo, "", "client", "Catch up", lunch).ok).toBe(true);
    expect(checkListWords(lo, "", "mixed", "Catch up", lunch).ok).toBe(false);
    expect(checkListWords(lo, "", "agent", "Catch up", lunch).ok).toBe(false);
  });
  it("audience: clients, agents or both", () => {
    expect(audienceOf([{ kind: "contact" }])).toBe("client");
    expect(audienceOf([{ kind: "agent" }])).toBe("agent");
    expect(audienceOf([{ kind: "agent" }, { kind: "contact" }])).toBe("mixed");
  });
  it("the list quick picks never include a birthday, anniversary or loan update", () => {
    expect([...LIST_TOPICS.client, ...LIST_TOPICS.agent]).not.toEqual(expect.arrayContaining(["birthday"]));
    for (const t of ["birthday", "home_anniversary", "loan_update"]) expect([...LIST_TOPICS.client, ...LIST_TOPICS.agent]).not.toContain(t);
  });
});

describe("D121 Email a list: who gets it", () => {
  it("only the people the gate allows; the rest counted with their reason", async () => {
    const lo = user("lw2");
    const all = await seed(lo, 4, 2);
    await contacts.put(person("c_lw2noemail", "lo_other_x", {}));
    await contacts.put({ ...(await contacts.get(all[3]))!, email: null });
    const w = await whoGetsIt(lo, ids(...all), NOW);
    expect(w?.total).toBe(4);
    expect(w?.can).toEqual(all.slice(0, 2));
    expect(w?.left.map((x) => x.n).reduce((a, b) => a + b, 0)).toBe(2);
    expect(w?.left.some((x) => x.reason === "No email address on file")).toBe(true);
  });
  it("someone from another book means nobody", async () => {
    const lo = user("lw3");
    const all = await seed(lo, 2, 2);
    await contacts.put(person("c_otherbook01", "someone_else"));
    expect(await whoGetsIt(lo, ids(...all, "c_otherbook01"), NOW)).toBeNull();
  });
});

describe("D121 Email a list: sending", () => {
  it("sends each allowed person once, in their own words, then marks it done; a second run sends nothing", async () => {
    const lo = user("lw4");
    const all = await seed(lo, 5, 3);
    const r = await startListEmail(lo, ids(...all), "Test list", WORDS.subject, WORDS.body, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.job.people).toHaveLength(3);
    const sent: { id: string; body: string; purpose: string }[] = [];
    const send = vi.fn(async (_a: User, id: string, _s: string, body: string, purpose: string) => (sent.push({ id, body, purpose }), { ok: true as const })) as unknown as Send;
    expect(await runListEmail(r.job.id, NOW, { send })).toBe(3);
    expect(sent.map((x) => x.id)).toEqual(all.slice(0, 3));
    expect(sent.every((x) => x.purpose === "marketing")).toBe(true);
    expect(sent[0].body.startsWith("Hi there,")).toBe(true);
    expect(sent[1].body.startsWith("Hi Ann,")).toBe(true);
    const job = await listEmailStore().get(r.job.id);
    expect(job?.status).toBe("done");
    expect(progressOf(job!)).toMatchObject({ sent: 3, skip: 0, wait: 0 });
    expect(await runListEmail(r.job.id, NOW, { send })).toBe(0);
    expect(sent).toHaveLength(3);
  });
  it("a refusal at send time skips that person with the reason; 'try later' pauses the whole job", async () => {
    const lo = user("lw5");
    const all = await seed(lo, 3, 3);
    const r = await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW);
    if (!r.ok) throw new Error(r.error);
    let k = 0;
    const send = (async () => (k++ === 0 ? { ok: false, error: "They said stop.", reasons: ["They said stop."] } : { ok: false, error: "Reconnect your email.", retryAt: "2026-11-18T00:00:00.000Z" })) as unknown as Send;
    await runListEmail(r.job.id, NOW, { send });
    const job = (await listEmailStore().get(r.job.id))!;
    expect(job.status).toBe("sending");
    expect(job.nextAt).toBe("2026-11-18T00:00:00.000Z");
    expect(progressOf(job)).toMatchObject({ sent: 0, skip: 1, wait: 2, reasons: [{ reason: "They said stop.", n: 1 }] });
  });
  it("stops at the daily limit and waits for the next morning", async () => {
    const lo = user("lw6");
    const all = await seed(lo, 3, 3);
    const r = await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW);
    if (!r.ok) throw new Error(r.error);
    const { incr } = await import("@/lib/m8/kv");
    await incr(`cc:listmail:${lo.id}:${NOW.toISOString().slice(0, 10)}`, 3600, DAILY_LIST_EMAILS - 1);
    const send = (async () => ({ ok: true })) as unknown as Send;
    expect(await runListEmail(r.job.id, NOW, { send })).toBe(1);
    const job = (await listEmailStore().get(r.job.id))!;
    expect(job.status).toBe("sending");
    expect(job.nextAt && job.nextAt > NOW.toISOString()).toBe(true);
  });
  it("Stop: nobody else gets it", async () => {
    const lo = user("lw7");
    const all = await seed(lo, 2, 2);
    const r = await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW);
    if (!r.ok) throw new Error(r.error);
    expect(await stopListEmail(lo, r.job.id, NOW)).toBe(true);
    const send = vi.fn(async () => ({ ok: true })) as unknown as Send;
    expect(await runListEmail(r.job.id, NOW, { send })).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(await stopListEmail(user("lw7other"), r.job.id, NOW)).toBe(false);
  });
  it("refuses assistants, bad words and nobody allowed, and saves nothing", async () => {
    const lo = user("lw8");
    const all = await seed(lo, 2, 0);
    expect((await startListEmail(user("lw8a", "assistant"), ids(...all), "", WORDS.subject, WORDS.body, NOW)).ok).toBe(false);
    expect((await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW)).ok).toBe(false);
    const ok = await seed(user("lw9"), 1, 1);
    expect((await startListEmail(user("lw9"), ids(...ok), "", "Rates", "Hi {first}, rates are 6%.", NOW)).ok).toBe(false);
    expect(await listEmailStore().forUser("lw8")).toEqual([]);
    expect(await listEmailStore().forUser("lw9")).toEqual([]);
  });
});

describe("D121 Write it with M8 for a list", () => {
  it("the model gets no names or emails; a draft is kept only if it passes; else the plain draft (which passes)", async () => {
    const lo = user("lw10");
    const all = await seed(lo, 2, 2, { firstName: "Zelda", email: "zelda@x.com" });
    const seen: string[] = [];
    const call = vi.fn<ListWriteCall>(async (_s, _sc, u) => (seen.push(u), { json: JSON.stringify({ subject: "Hello", body: "Hi {first},\n\nRates just dropped to 5.5%!" }), stop: "end_turn" }));
    const r = await writeListEmail(lo, ids(...all), { topic: "check_in", ask: "" }, { now: NOW, call });
    expect(call).toHaveBeenCalledTimes(1);
    expect(seen.join("\n")).not.toMatch(/Zelda|zelda@x\.com|Seattle/);
    expect(r).toMatchObject({ ok: true, by: "template" });
    if (r.ok) expect(checkListWords(lo, "", "client", r.subject, r.body).ok).toBe(true);
    for (const t of [...LIST_TOPICS.client, ...LIST_TOPICS.agent]) {
      const x = await writeListEmail(lo, ids(...all), { topic: t, ask: LIST_TOPICS.client.includes(t) ? "" : "hello" }, { now: NOW, call: null });
      if (x.ok) expect(checkListWords(lo, "", "client", x.subject, x.body).ok, t).toBe(true);
    }
  });
  it("refuses rates and value for referrals before any model call", async () => {
    const lo = user("lw11");
    const all = await seed(lo, 1, 1);
    const call = vi.fn<ListWriteCall>();
    expect((await writeListEmail(lo, ids(...all), { topic: null, ask: "tell them today's rates" }, { now: NOW, call })).ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
  });
});

describe("D122 Email a list: a photo inside every copy", () => {
  const jpeg = (w: number, h: number) => `data:image/jpeg;base64,${Buffer.from(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, ...new Array(100).fill(0), 0xff, 0xd9])).toString("base64")}`;
  beforeEach(() => setMailPhotoStoreForTests(newMemoryMailPhotoStore()));
  afterEach(() => setMailPhotoStoreForTests(null));
  it("keeps the sender's own photo on the job and hands it to every send; another person's photo is refused", async () => {
    const lo = user("lw20");
    const all = await seed(lo, 2, 2);
    const mine = await addMailPhoto(lo.id, jpeg(900, 600), NOW);
    const theirs = await addMailPhoto("someone-else", jpeg(900, 600), NOW);
    if (!mine.ok || !theirs.ok) throw new Error("no photo");
    expect((await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW, { token: theirs.token, alt: "" })).ok).toBe(false);
    expect((await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW, { token: mine.token, alt: "Rates at 5.5%" })).ok).toBe(false);
    const r = await startListEmail(lo, ids(...all), "", WORDS.subject, WORDS.body, NOW, { token: mine.token, alt: "Our open house" });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.photo).toEqual({ token: mine.token, alt: "Our open house" });
    const photos: unknown[] = [];
    const send = vi.fn(async (...a: unknown[]) => (photos.push((a[7] as { photo?: unknown }).photo), { ok: true as const })) as unknown as Send;
    expect(await runListEmail(r.job.id, NOW, { send })).toBe(2);
    expect(photos).toEqual([{ token: mine.token, alt: "Our open house" }, { token: mine.token, alt: "Our open house" }]);
  });
});
