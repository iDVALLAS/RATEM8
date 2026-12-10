import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addMailPhoto, cleanAlt, newMemoryMailPhotoStore, photoFor, photoHtml, photoText, readMailPhoto, setMailPhotoStoreForTests, mailPhotoStore, MAIL_PHOTOS_PER_DAY } from "./photo";
import { composeEmail } from "./compose";
import { servePhoto } from "@/lib/profile/sig-photo";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { sendEmail } from "@/lib/messaging/email";
import { MemoryContactStore, setContactStoreForTests } from "@/lib/contacts/store";
import { importBatch } from "@/lib/contacts/service";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryAutomationStore, setAutomationStoreForTests } from "@/lib/automations/store";

/** A JPEG header the server can read: start, a frame with its size, end. */
function jpeg(w: number, h: number, pad = 200): string {
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const bytes = new Uint8Array([0xff, 0xd8, ...sof, ...new Array(pad).fill(0), 0xff, 0xd9]);
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;
}
const NOW = new Date("2026-12-10T18:00:00Z");

beforeEach(() => {
  setMailPhotoStoreForTests(newMemoryMailPhotoStore());
  resetMemoryCounters();
});
afterEach(() => setMailPhotoStoreForTests(null));

describe("D122 a photo inside an email: storing and serving", () => {
  it("reads only a JPEG of a sensible size, by its own header", () => {
    expect(readMailPhoto(jpeg(1200, 800))).toMatchObject({ ok: true, w: 1200, h: 800 });
    expect(readMailPhoto(jpeg(40, 40)).ok).toBe(false);
    expect(readMailPhoto(jpeg(2400, 1600)).ok).toBe(false);
    expect(readMailPhoto(jpeg(800, 600).replace("image/jpeg", "image/png")).ok).toBe(false);
    expect(readMailPhoto(`data:image/jpeg;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}`).ok).toBe(false);
    expect(readMailPhoto("https://evil.example/x.jpg").ok).toBe(false);
  });

  it("saves it under a random token, serves it at /sig/, and only its owner can send it", async () => {
    const r = await addMailPhoto("lo1", jpeg(1000, 750), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.src).toMatch(/^\/sig\/[A-Za-z0-9_-]{32}\.jpg$/);
    const res = await servePhoto(r.src.slice(5), mailPhotoStore());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect((await photoFor("lo1", r.token, "  The front\nporch  ")).ok).toBe(true);
    const mine = await photoFor("lo1", r.token, "  The front\nporch  ");
    if (mine.ok) {
      expect(mine.photo.alt).toBe("The front porch");
      expect(mine.photo.src).toMatch(/^https:\/\/.+\/sig\/[A-Za-z0-9_-]{32}\.jpg$/);
    }
    expect((await photoFor("lo2", r.token, "")).ok).toBe(false);
    expect((await photoFor("lo1", "nope", "")).ok).toBe(false);
  });

  it(`allows ${MAIL_PHOTOS_PER_DAY} a day per person`, async () => {
    for (let i = 0; i < MAIL_PHOTOS_PER_DAY; i++) expect((await addMailPhoto("lo3", jpeg(300, 300), NOW)).ok).toBe(true);
    expect(await addMailPhoto("lo3", jpeg(300, 300), NOW)).toMatchObject({ ok: false });
    expect((await addMailPhoto("lo4", jpeg(300, 300), NOW)).ok).toBe(true);
  });

  it("draws it under the message and above the signature, with a fixed width for Outlook and an escaped description", () => {
    const p = { src: "https://loanm8.com/sig/abc.jpg", w: 1200, h: 900, alt: `Maple "St" <home>` };
    const html = photoHtml(p);
    expect(html).toContain(`width="560" height="420"`);
    expect(html).toContain("max-width:560px");
    expect(html).toContain("&quot;St&quot; &lt;home&gt;");
    const m = composeEmail("Hello", { text: "Pat", html: "<b>Pat</b>" }, "-- footer", { html, text: photoText(p) });
    expect(m.text).toBe(`Hello\n\nPhoto (Maple "St" <home>): https://loanm8.com/sig/abc.jpg\n\nPat\n\n-- footer`);
    expect(m.html!.indexOf("<img")).toBeLessThan(m.html!.indexOf("<b>Pat</b>"));
    expect(m.html!.indexOf("Hello")).toBeLessThan(m.html!.indexOf("<img"));
    // No signature: a photo still makes an HTML part; no photo and no signature stays plain text.
    expect(composeEmail("Hello", null, "-- footer", { html, text: photoText(p) }).html).toContain("<img");
    expect(composeEmail("Hello", null, "-- footer").html).toBeNull();
    expect(cleanAlt("a".repeat(300))).toHaveLength(120);
  });
});

describe("D122 a photo inside an email: sending", () => {
  const me: User = { id: "lo1", email: "lo1@x.com", name: "Pat", role: "lo", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
  const rec = { firstName: "Ann", lastName: "Lee", email: "ann@example.com", phone: null, phone2: null, street: null, city: null, state: "WA", zip: null, relationship: "past_client", tags: [], notes: null, loan: null, agent: null, attestedOptIns: [] as ("text" | "call" | "email")[] };
  let contacts: MemoryContactStore;
  let touches: MemoryTouchStore;
  const saved = { ...process.env };
  beforeEach(async () => {
    contacts = new MemoryContactStore();
    touches = new MemoryTouchStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(touches);
    setAccountStoreForTests(new MemoryAccountStore());
    setConciergeStoreForTests(new MemoryConciergeStore());
    setAutomationStoreForTests(new MemoryAutomationStore());
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.CC_LINK_SECRET = "test-secret";
    await importBatch(me, "contacts", [rec], "a.csv", "personal", NOW);
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setAutomationStoreForTests]) f(null);
  });
  const ann = async () => (await contacts.list({})).contacts[0];
  type Msg = { text: string; html?: string | null };

  it("puts the photo in the email and notes it in the conversation", async () => {
    const c = await ann();
    const p = await addMailPhoto("lo1", jpeg(800, 600), NOW);
    if (!p.ok) throw new Error("no photo");
    let sent: Msg | null = null;
    const r = await sendEmail(me, c.id, "A quick hello", "Hi Ann, here's the house.", "marketing", NOW, async (m) => ((sent = m), { ok: true, id: "em_1" }), { photo: { token: p.token, alt: "The front porch" } });
    expect(r).toEqual({ ok: true });
    expect(sent!.html).toContain(`/sig/${p.token}.jpg`);
    expect(sent!.html).toContain(`alt="The front porch"`);
    expect(sent!.text).toContain(`Photo (The front porch): `);
    const [t] = await touches.forContact(c.id);
    expect(t.body).toContain("[Photo: The front porch]");
  });

  it("refuses someone else's photo, a missing one, and a description that breaks the rules; nothing goes", async () => {
    const c = await ann();
    const other = await addMailPhoto("lo9", jpeg(800, 600), NOW);
    if (!other.ok) throw new Error("no photo");
    const mine = await addMailPhoto("lo1", jpeg(800, 600), NOW);
    if (!mine.ok) throw new Error("no photo");
    let n = 0;
    const send = async () => (n++, { ok: true, id: "x" });
    expect((await sendEmail(me, c.id, "A quick hello", "Hi Ann.", "marketing", NOW, send, { photo: { token: other.token, alt: "" } })).ok).toBe(false);
    expect((await sendEmail(me, c.id, "A quick hello", "Hi Ann.", "marketing", NOW, send, { photo: { token: "A".repeat(32), alt: "" } })).ok).toBe(false);
    const bad = await sendEmail(me, c.id, "A quick hello", "Hi Ann.", "marketing", NOW, send, { photo: { token: mine.token, alt: "Rates at 5.5% this week" } });
    expect(bad).toMatchObject({ ok: false });
    expect(n).toBe(0);
  });
});
