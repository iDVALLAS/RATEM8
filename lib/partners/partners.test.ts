import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { MemoryContactStore, setContactStoreForTests, type Contact } from "@/lib/contacts/store";
import { MemoryTouchStore, setTouchStoreForTests } from "@/lib/messaging/store";
import { MemoryConciergeStore, setConciergeStoreForTests } from "@/lib/concierge/store";
import { MemoryAutomationStore, setAutomationStoreForTests } from "@/lib/automations/store";
import { resetMemoryCounters } from "@/lib/m8/kv";
import { FREE_LINE, INVITE, PARTNERS_PAGE, PORTAL, PORTAL_NAME, PRIVACY_LINE, TEXT_CONSENT, inviteAppendix } from "@/lib/content/partner-portal";
import { doorCookies, isCommandPath, isPortalPath } from "./doors";
import { checkInvite, inviteToken, readInviteToken, sendPortalInvite, sendPortalInvites } from "./invite";
import { checkJoin, completeJoin, joinView } from "./join";
import { partnerUserForSession, requestPortalSignIn, verifyPortalCode, type PortalMail } from "./auth";
import { decideRequest, partnersView, pickWorkspace, setLoPortal, setPartnerStatus, suggestAgent, workspacesFor } from "./service";
import { newMemoryPartnerStore, partnerStore, setPartnerStoreForTests } from "./store";
import { fairShare, portalCopyIssue } from "./respa";

const NOW = new Date("2026-12-02T18:00:00Z");
const user = (id: string, role: User["role"], extra: Partial<User> = {}): User => ({ id, email: `${id}@x.com`, name: `${id.toUpperCase()} Person`, role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "", ...extra });
const lo = user("lo1", "lo", { name: "Pat Lee" });
const lo2 = user("lo2", "lo", { name: "Sam Roe" });
const owner = user("own", "owner", { name: "Jo Owner" });
const assistant = user("as1", "assistant", { assistsUserId: "lo1" });

const agent = (id: string, ownerUserId: string, extra: Partial<Contact> = {}): Contact =>
  ({ id, firstName: "Ana", lastName: "Ruiz", phone: "+12065551288", phone2: null, email: `${id}@realty.com`, street: null, city: null, state: "WA", zip: null, relationship: "agent", leadSource: null, referredBy: null, notes: null, tags: [], loan: null, agent: { brokerage: "Ruiz Realty", units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId, kind: "agent", provenance: "personal", locked: false, source: "test", createdAt: "", updatedAt: "", ...extra }) as Contact;

type Sent = { to: string; subject: string; text: string };

describe("D107 partner portal: invite and sign in", () => {
  let contacts: MemoryContactStore;
  let touches: MemoryTouchStore;
  let sent: Sent[];
  let mails: PortalMail[];
  const send = async (m: Sent) => (sent.push(m), { ok: true, id: `em_${sent.length}` });
  const mailer = async (m: PortalMail) => (mails.push(m), true);
  const saved = { ...process.env };
  beforeEach(async () => {
    contacts = new MemoryContactStore();
    touches = new MemoryTouchStore();
    setContactStoreForTests(contacts);
    setTouchStoreForTests(touches);
    const accounts = new MemoryAccountStore();
    setAccountStoreForTests(accounts);
    setConciergeStoreForTests(new MemoryConciergeStore());
    setAutomationStoreForTests(new MemoryAutomationStore());
    setPartnerStoreForTests(newMemoryPartnerStore());
    resetMemoryCounters();
    for (const u of [lo, lo2, owner, assistant]) await accounts.putUser(u);
    process.env.RESEND_API_KEY = "re_test";
    process.env.LOANM8_FROM_EMAIL = "m8@example.com";
    process.env.MLO_NOTIFICATION_EMAIL = "n@example.com";
    process.env.CC_LINK_SECRET = "test-secret";
    delete process.env.PP_PORTAL;
    sent = [];
    mails = [];
    await contacts.put(agent("ag1", "lo1"));
    await contacts.put(agent("ag2", "lo2"));
    await contacts.put({ ...agent("cl1", "lo1"), kind: "contact", relationship: "past_client" } as Contact);
    await contacts.put(agent("ag3", "lo1", { email: null }));
  });
  afterEach(() => {
    process.env = { ...saved };
    for (const f of [setContactStoreForTests, setTouchStoreForTests, setAccountStoreForTests, setConciergeStoreForTests, setAutomationStoreForTests, setPartnerStoreForTests]) f(null);
  });

  const invite = (actor = lo, id = "ag1") => sendPortalInvite(actor, id, INVITE.subject, INVITE.body("Ana", "Pat"), "https://loanm8.test", NOW, send);
  const linkOf = (text: string) => decodeURIComponent(text.match(/\/partner\/join\?t=(\S+)/)![1]);
  const joinNow = async (extra: Record<string, unknown> = {}) => {
    await invite();
    return completeJoin(linkOf(sent[0].text), { name: "Ana Ruiz", agree: "yes", ...extra }, NOW);
  };

  it("keeps the two doors apart: Command Center cookies never reach /partner, the portal's never reach /mlo", () => {
    const h = "lm8_cc_session=a; lm8_pp=b; lm8_pp_w=c; theme=night";
    expect(doorCookies("/partner", h)).toBe("lm8_pp=b; lm8_pp_w=c; theme=night");
    expect(doorCookies("/api/partner/verify", h)).toBe("lm8_pp=b; lm8_pp_w=c; theme=night");
    expect(doorCookies("/mlo/partners", h)).toBe("lm8_cc_session=a; theme=night");
    expect(doorCookies("/sign-in", h)).toBe("lm8_cc_session=a; theme=night");
    expect(doorCookies("/api/cc/dev-login", h)).toBe("lm8_cc_session=a; theme=night");
    expect(doorCookies("/chat", h)).toBe(h);
    expect(isPortalPath("/partners")).toBe(false);
    expect(isCommandPath("/mloo")).toBe(false);
  });

  it("signs invite links: tampered, expired and wrong-secret links don't open", () => {
    const t = inviteToken({ partnerId: "pp_1", version: 2, email: "a@b.com", exp: NOW.getTime() + 1000 })!;
    expect(readInviteToken(t, NOW.getTime())).toMatchObject({ partnerId: "pp_1", version: 2, email: "a@b.com" });
    expect(readInviteToken(t, NOW.getTime() + 5000)).toBeNull();
    expect(readInviteToken(`${t.slice(0, -2)}xx`, NOW.getTime())).toBeNull();
    process.env.CC_LINK_SECRET = "other";
    expect(readInviteToken(t, NOW.getTime())).toBeNull();
  });

  it("invites an agent through the gate: their words checked, then what it is, free, the privacy line and their own link", async () => {
    const r = await invite();
    expect(r).toMatchObject({ ok: true, resent: false, first: "Ana" });
    expect(sent).toHaveLength(1);
    const text = sent[0].text;
    expect(text).toContain("Hi Ana");
    expect(text).toContain(FREE_LINE);
    expect(text).toContain(PRIVACY_LINE);
    expect(text).toContain(`What it is: ${PORTAL_NAME}`);
    expect(text).toMatch(/https:\/\/loanm8\.test\/partner\/join\?t=/);
    // The footer still comes last.
    expect(text.indexOf("/partner/join")).toBeLessThan(text.lastIndexOf("NMLS"));
    // The history keeps a note, never the link (a secret).
    const [t] = await touches.forContact("ag1");
    expect(t.body).toContain(INVITE.logNote);
    expect(t.body).not.toContain("/partner/join");
    const [p] = await partnerStore().partnersOf("lo1");
    expect(p).toMatchObject({ status: "invited", agentContactId: "ag1", email: "ag1@realty.com", inviteVersion: 1 });
  });

  it("refuses what isn't an agent with an email in your own book, and never sends when the words fail the checks", async () => {
    expect(await checkInvite(lo, "cl1")).toMatchObject({ ok: false, error: expect.stringMatching(/agent/) });
    expect(await checkInvite(lo, "ag3")).toMatchObject({ ok: false, error: expect.stringMatching(/email/) });
    expect(await checkInvite(lo, "ag2")).toMatchObject({ ok: false });
    // The owner can see every book, but invites only into their own.
    expect(await checkInvite(owner, "ag1")).toMatchObject({ ok: false });
    const bad = await sendPortalInvite(lo, "ag1", INVITE.subject, "Hi Ana, a gift card for every buyer you send me.", null, NOW, send);
    expect(bad.ok).toBe(false);
    expect(sent).toHaveLength(0);
    expect(await partnerStore().partnersOf("lo1")).toHaveLength(0);
  });

  it("resend replaces the link: the old one stops opening the join page", async () => {
    await invite();
    const first = linkOf(sent[0].text);
    expect(await joinView(first, NOW.getTime())).not.toBeNull();
    expect(await invite()).toMatchObject({ ok: true, resent: true });
    expect(await joinView(first, NOW.getTime())).toBeNull();
    expect(await joinView(linkOf(sent[1].text), NOW.getTime())).not.toBeNull();
    expect((await partnerStore().partnersOf("lo1"))[0].inviteVersion).toBe(2);
  });

  it("honors the switches: PP_PORTAL=\"false\" and each loan officer's own", async () => {
    process.env.PP_PORTAL = "false";
    expect(await invite()).toMatchObject({ ok: false });
    delete process.env.PP_PORTAL;
    expect(await setLoPortal(lo, false, NOW)).toEqual({ ok: true });
    expect(await invite()).toMatchObject({ ok: false });
    expect(await setLoPortal(assistant, true, NOW)).toMatchObject({ ok: false });
    await setLoPortal(lo, true, NOW);
    expect(await invite()).toMatchObject({ ok: true });
    // Turned off after the invite: the join page doesn't open.
    await setLoPortal(lo, false, NOW);
    expect(await joinView(linkOf(sent[0].text), NOW.getTime())).toBeNull();
  });

  it("assistants invite in their loan officer's book but can't pause or remove", async () => {
    expect(await invite(assistant)).toMatchObject({ ok: true });
    const [p] = await partnerStore().partnersOf("lo1");
    expect(await setPartnerStatus(assistant, p.id, "pause", NOW)).toMatchObject({ ok: false });
    expect(await setPartnerStatus(lo2, p.id, "pause", NOW)).toMatchObject({ ok: false });
    expect(await setPartnerStatus(lo, p.id, "pause", NOW)).toMatchObject({ ok: true });
    expect((await partnersView(assistant))[0].partner.status).toBe("paused");
    expect(await partnersView(lo2)).toHaveLength(0);
    expect(await partnersView(owner)).toHaveLength(0);
  });

  it("checks the join form: name and terms required; phone, state and license by format only", () => {
    expect(checkJoin({ name: "A", agree: "no" })).toMatchObject({ ok: false, errors: { name: expect.any(String), agree: expect.any(String) } });
    expect(checkJoin({ name: "Ana Ruiz", agree: "yes", phone: "12", licenseState: "ZZ", licenseNo: "no way!" })).toMatchObject({ ok: false, errors: { phone: expect.any(String), state: expect.any(String), license: expect.any(String) } });
    expect(checkJoin({ name: "Ana Ruiz", agree: "yes", textUpdates: "yes" })).toMatchObject({ ok: false, errors: { phone: expect.any(String) } });
    expect(checkJoin({ name: "Ana Ruiz", agree: "yes", phone: "(206) 555-1288", licenseState: "wa", licenseNo: "AB-12345" })).toMatchObject({ ok: true, values: { phone: "+12065551288", licenseState: "WA", licenseNo: "AB-12345" } });
  });

  it("joins: the agent's own sign-in, the workspace active, and the link spent", async () => {
    const r = await joinNow();
    expect(r).toMatchObject({ ok: true, textRecorded: false });
    if (!r.ok) return;
    expect(r.partner).toMatchObject({ status: "active", partnerUserId: r.user.id });
    expect(await joinView(linkOf(sent[0].text), NOW.getTime())).toBeNull();
    expect((await workspacesFor(r.user)).map((w) => w.partner.id)).toEqual([r.partner.id]);
    // No text consent without the tick.
    expect((await contacts.consents("ag1")).length).toBe(0);
  });

  it("records 'Text me deal updates' on the agent contact only when the phone is theirs", async () => {
    const r = await joinNow({ phone: "206-555-1288", textUpdates: "yes" });
    expect(r).toMatchObject({ ok: true, textRecorded: true });
    const [e] = await contacts.consents("ag1");
    expect(e).toMatchObject({ channel: "text", purpose: "service", granted: true, evidence: "web_form", proof: TEXT_CONSENT.proof });
    expect(e.actor).toMatch(/^partner:/);
  });

  it("doesn't record text updates for a different phone than the one on file", async () => {
    const r = await joinNow({ phone: "206-555-1299", textUpdates: "yes" });
    expect(r).toMatchObject({ ok: true, textRecorded: false });
    expect(await contacts.consents("ag1")).toHaveLength(0);
  });

  it("signs in with the emailed code, the same answer for anyone, and not into a paused workspace", async () => {
    const j = await joinNow();
    if (!j.ok) throw new Error("join failed");
    const stranger = await requestPortalSignIn("nobody@x.com", "https://loanm8.test", "ip1", NOW.getTime(), mailer);
    expect(stranger.ok).toBe(true);
    expect(mails).toHaveLength(0);
    const r = await requestPortalSignIn("AG1@realty.com", "https://loanm8.test", "ip1", NOW.getTime(), mailer);
    if (!r.ok) throw new Error(r.error);
    expect(mails).toHaveLength(1);
    const code = mails[0].subject.match(/^(\d{6})/)![1];
    expect(await verifyPortalCode("someone-else", code, NOW.getTime())).toMatchObject({ error: expect.any(String) });
    const ok = await verifyPortalCode(r.pending, code, NOW.getTime());
    if ("error" in ok) throw new Error(ok.error);
    expect((await partnerUserForSession(ok.session, NOW.getTime()))?.id).toBe(j.user.id);
    expect(await partnerUserForSession(ok.session, NOW.getTime() + 13 * 3_600_000)).toBeNull();
    // Paused: no code goes out, and the open workspace list is empty.
    await setPartnerStatus(lo, j.partner.id, "pause", NOW);
    mails = [];
    await requestPortalSignIn("ag1@realty.com", "https://loanm8.test", "ip2", NOW.getTime(), mailer);
    expect(mails).toHaveLength(0);
    expect((await pickWorkspace(j.user, null, NOW)).current).toBeNull();
  });

  it("one workspace per loan officer, with a switcher; an agent never sees another loan officer's", async () => {
    const j = await joinNow();
    if (!j.ok) throw new Error("join failed");
    await contacts.put(agent("ag9", "lo2", { email: "ag1@realty.com" }));
    sent = [];
    await sendPortalInvite(lo2, "ag9", INVITE.subject, INVITE.body("Ana", "Sam"), null, NOW, send);
    const j2 = await completeJoin(linkOf(sent[0].text), { name: "Ana Ruiz", agree: "yes" }, NOW);
    expect(j2).toMatchObject({ ok: true });
    if (!j2.ok) return;
    expect(j2.user.id).toBe(j.user.id);
    const ws = await workspacesFor(j.user);
    expect(ws.map((w) => w.lo.id).sort()).toEqual(["lo1", "lo2"]);
    expect((await pickWorkspace(j.user, j2.partner.id, NOW)).current?.lo.id).toBe("lo2");
    expect((await pickWorkspace(j.user, "pp_not_mine", NOW)).current).not.toBeNull();
    // Each loan officer sees only their own partner record.
    expect((await partnersView(lo)).map((r) => r.partner.id)).toEqual([j.partner.id]);
    expect((await partnersView(lo2)).map((r) => r.partner.id)).toEqual([j2.partner.id]);
  });

  it("an agent's suggestion waits for the loan officer, who approves into an agent contact (nothing earned)", async () => {
    const j = await joinNow();
    if (!j.ok) throw new Error("join failed");
    const [ws] = await workspacesFor(j.user);
    expect(await suggestAgent(j.user, ws, { name: "Bo Kim", email: "bo@homes.com", brokerage: "Kim Homes" }, NOW)).toEqual({ ok: true });
    expect(await suggestAgent(j.user, ws, { name: "Me", email: "ag1@realty.com" }, NOW)).toMatchObject({ ok: false });
    const [r] = await partnerStore().requestsOf("lo1");
    expect(await decideRequest(assistant, r.id, true, NOW)).toMatchObject({ ok: false });
    const d = await decideRequest(lo, r.id, true, NOW);
    expect(d).toMatchObject({ ok: true });
    if (!d.ok || !d.contactId) throw new Error("no contact");
    const c = await contacts.get(d.contactId);
    expect(c).toMatchObject({ kind: "agent", email: "bo@homes.com", ownerUserId: "lo1", provenance: "agent_partner" });
    expect((await partnerStore().request(r.id))?.status).toBe("approved");
  });

  it("invites several agents at once, each through the same send, at most 25", async () => {
    await contacts.put(agent("ag4", "lo1", { firstName: "Cy", email: "cy@realty.com" }));
    const r = await sendPortalInvites(lo, ["ag1", "ag4", "ag3", "cl1"], INVITE.subject, INVITE.body("{first}", "Pat"), null, NOW, send);
    expect(r).toMatchObject({ ok: true, sent: 2 });
    expect(sent.map((s) => s.text.split("\n")[0])).toEqual(["Hi Ana,", "Hi Cy,"]);
    expect(await sendPortalInvites(lo, Array.from({ length: 26 }, (_, i) => `x${i}`), "s", "b", null, NOW, send)).toMatchObject({ ok: false });
  });

  it("RESPA: no portal words tie anything of value to referrals; fair share never takes a referral count", () => {
    const words: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") words.push(v);
      else if (typeof v === "function") {
        const out = (v as (...a: string[]) => unknown)("Ana", "Pat");
        if (typeof out === "string") words.push(out);
      } else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    [PORTAL, PARTNERS_PAGE, INVITE, inviteAppendix({ loName: "Pat Lee", link: "https://x" })].forEach(walk);
    for (const w of words) expect(portalCopyIssue(w), w).toBeNull();
    for (const bad of ["Get a bonus for every buyer you send", "Invite three agents and earn perks", "Top agents unlock a discount", ["We pay a", "referral", "fee"].join(" ")]) expect(portalCopyIssue(bad), bad).not.toBeNull();
    expect(fairShare(10_000)).toEqual({ loCents: 5000, agentCents: 5000 });
    expect(fairShare(999, 0.25)).toEqual({ loCents: 250, agentCents: 749 });
    expect(fairShare.length).toBeLessThanOrEqual(2);
  });

  it("the working name lives in one file: no other shipped string spells it", () => {
    const roots = ["app/partner", "app/mlo/partners", "lib/partners", "app/api/partner"];
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(p) && !p.endsWith(".test.ts")) files.push(p);
      }
    };
    roots.forEach(walk);
    const literal = /["'`][^"'`\n]*Agent M8[^"'`\n]*["'`]/;
    const hits = files.filter((f) => readFileSync(f, "utf8").split("\n").some((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && literal.test(line)));
    expect(hits).toEqual([]);
  });
});
