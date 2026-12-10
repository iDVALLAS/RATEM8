import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * D104: every tap-and-hold action calls the SAME function the old redirecting action calls, so the contact rules,
 * the one-approval lock and every check are unchanged (no new send path), and a batch is approved person by person.
 */
const user = { id: "lo1", email: "lo@example.com", name: "Pat Lee", role: "lo", mloId: null, status: "active" };
const m = vi.hoisted(() => ({
  currentUser: vi.fn(),
  approve: vi.fn(),
  dismiss: vi.fn(),
  sendText: vi.fn(),
  sendEmail: vi.fn(),
  replyFromInbox: vi.fn(),
  deleteContact: vi.fn(),
  approveLoaDraft: vi.fn(),
  loaSendDraft: vi.fn(),
  discardDraft: vi.fn(),
  teamSendDraft: vi.fn(),
  closeMove: vi.fn(),
  setPlaybook: vi.fn(),
  removePlaybook: vi.fn(),
  setCampaignStatus: vi.fn(),
  enrollFrom: vi.fn(),
  deleteCampaign: vi.fn(),
  markHoldTipSeen: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: async () => new Map([["host", "cc.example"], ["x-forwarded-proto", "https"]]) }));
vi.mock("@/lib/accounts/auth", () => ({ currentUser: m.currentUser }));
vi.mock("@/lib/concierge/desk", () => ({ approve: m.approve, dismiss: m.dismiss }));
vi.mock("@/lib/concierge/store", () => ({ conciergeStore: () => ({ proposal: async (id: string) => ({ id, contactId: "c1" }) }) }));
vi.mock("@/lib/messaging/service", () => ({ sendText: m.sendText }));
vi.mock("@/lib/messaging/email", () => ({ sendEmail: m.sendEmail }));
vi.mock("@/lib/inbox/service", () => ({ replyFromInbox: m.replyFromInbox }));
vi.mock("@/lib/contacts/service", () => ({ deleteContact: m.deleteContact, canSee: () => true }));
vi.mock("@/lib/contacts/store", () => ({ contactStore: () => ({ get: async (id: string) => ({ id, firstName: "Maya", ownerUserId: "lo1" }) }) }));
vi.mock("@/lib/profile/prefs", () => ({ markHoldTipSeen: m.markHoldTipSeen }));
vi.mock("@/lib/hold/models", () => ({ composeModel: vi.fn(), draftForCard: vi.fn() }));
vi.mock("@/lib/loa/service", () => ({ approveLoaDraft: m.approveLoaDraft, sendDraft: m.loaSendDraft, discardDraft: m.discardDraft }));
vi.mock("@/lib/agents/service", () => ({ sendDraft: m.teamSendDraft, closeMove: m.closeMove, setPlaybook: m.setPlaybook }));
vi.mock("@/lib/agents/playbook-book", () => ({ removePlaybook: m.removePlaybook }));
vi.mock("@/lib/campaigns/service", () => ({ setCampaignStatus: m.setCampaignStatus, enrollFrom: m.enrollFrom, deleteCampaign: m.deleteCampaign, parseSource: (s: string) => (s ? { type: "rel", rel: "past_client" } : null) }));

const A = await import("./hold-actions");
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.currentUser.mockResolvedValue(user);
});

describe("hold actions call the existing send/approve functions", () => {
  it("a desk draft goes through approve() (re-checked, locked once), as a text or as an email", async () => {
    m.approve.mockResolvedValue({ ok: true });
    expect(await A.approveDraftNowAction("p_1", fd({ channel: "text", body: "Hi Maya" }))).toEqual({ ok: true, message: "Sent to Maya." });
    expect(m.approve).toHaveBeenLastCalledWith(user, "p_1", "Hi Maya", "https://cc.example/api/twilio/status", expect.any(Date), null);
    await A.approveDraftNowAction("p_1", fd({ channel: "email", subject: "Checking in", body: "Hi Maya" }));
    expect(m.approve).toHaveBeenLastCalledWith(user, "p_1", "Hi Maya", null, expect.any(Date), { subject: "Checking in" });
    expect(m.sendText).not.toHaveBeenCalled();
  });

  it("a refusal comes back as the reason, never as sent", async () => {
    m.approve.mockResolvedValue({ ok: false, error: "No permission to text on file" });
    expect(await A.approveDraftNowAction("p_1", fd({ body: "x" }))).toEqual({ ok: false, error: "No permission to text on file" });
  });

  it("Hold to send all N approves each draft on its own (checked person by person), bound to the reviewed ids", async () => {
    m.approve.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: "quiet hours" }).mockResolvedValueOnce({ ok: true });
    const r = await A.approveDraftsNowAction("p_1,p_2,bad id!,p_3");
    expect(m.approve).toHaveBeenCalledTimes(3);
    expect(m.approve.mock.calls.map((c) => c[1])).toEqual(["p_1", "p_2", "p_3"]);
    expect(m.approve.mock.calls.every((c) => c[2] === null)).toBe(true); // as written
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.message).toMatch(/Sent 2 of 3\. 1 stayed on your desk: quiet hours/);
  });

  it("Skip dismisses (no send)", async () => {
    await A.skipDraftNowAction("p_9");
    expect(m.dismiss).toHaveBeenCalledWith(user, "p_9");
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("a typed text goes through sendText, a typed email through sendEmail", async () => {
    m.sendText.mockResolvedValue({ ok: true });
    m.sendEmail.mockResolvedValue({ ok: true });
    await A.sendNowAction(fd({ contactId: "c1", channel: "text", purpose: "marketing", body: "Hi" }));
    expect(m.sendText).toHaveBeenCalledWith(user, "c1", "Hi", "marketing", "https://cc.example/api/twilio/status");
    await A.sendNowAction(fd({ contactId: "c1", channel: "email", purpose: "service", subject: "S", body: "B" }));
    expect(m.sendEmail).toHaveBeenCalledWith(user, "c1", "S", "B", "service");
    // D122: a photo added in the composer rides along.
    m.sendEmail.mockClear();
    await A.sendNowAction(fd({ contactId: "c1", channel: "email", purpose: "service", subject: "S", body: "B", photo: "T".repeat(32), photoAlt: "The porch" }));
    expect(m.sendEmail).toHaveBeenCalledWith(user, "c1", "S", "B", "service", undefined, undefined, { photo: { token: "T".repeat(32), alt: "The porch" } });
  });

  it("a blocked typed text says why (and when the window opens)", async () => {
    m.sendText.mockResolvedValue({ ok: false, error: "Quiet hours where they live.", retryAt: "2026-12-03T16:00:00Z" });
    const r = await A.sendNowAction(fd({ contactId: "c1", body: "Hi" }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Quiet hours where they live\. Their window opens/);
  });

  it("Inbox replies go through replyFromInbox", async () => {
    m.replyFromInbox.mockResolvedValue({ ok: true });
    await A.inboxReplyNowAction("c1", fd({ channel: "text", body: "Thursday works" }));
    expect(m.replyFromInbox).toHaveBeenLastCalledWith(user, "c1", { via: "text", body: "Thursday works", purpose: "service", statusCallback: "https://cc.example/api/twilio/status" });
    await A.inboxReplyNowAction("c1", fd({ channel: "email", subject: "Re", body: "Yes" }));
    expect(m.replyFromInbox).toHaveBeenLastCalledWith(user, "c1", { via: "email", subject: "Re", body: "Yes", purpose: "service" });
  });

  it("delete contact calls deleteContact and goes back to Contacts", async () => {
    m.deleteContact.mockResolvedValue({ ok: true });
    expect(await A.deleteContactNowAction("c1")).toMatchObject({ ok: true, href: "/mlo/contacts" });
    expect(m.deleteContact).toHaveBeenCalledWith(user, "c1");
  });

  it("LOA emails: the preview's address and words through sendDraft, else approveLoaDraft; Not this time discards", async () => {
    m.loaSendDraft.mockResolvedValue({ ok: true, via: "your mailbox" });
    m.approveLoaDraft.mockResolvedValue({ ok: true, via: "your mailbox" });
    await A.loaSendNowAction("L1", "d1", fd({ to: "dana@escrow.example", subject: "Fees", body: "Hi Dana, could you send the fees?" }));
    expect(m.loaSendDraft).toHaveBeenCalledWith(user, "L1", "d1", { to: "dana@escrow.example", subject: "Fees", body: "Hi Dana, could you send the fees?" });
    await A.loaSendNowAction("L1", "d1", fd({ subject: "Fees", body: "x" }));
    expect(m.approveLoaDraft).toHaveBeenCalledWith(user, "L1", "d1");
    m.discardDraft.mockResolvedValue(true);
    await A.loaSkipNowAction("L1", "d1");
    expect(m.discardDraft).toHaveBeenCalledWith(user, "L1", "d1");
  });

  it("the team's messages go through its sendDraft; Not now closes the move", async () => {
    m.teamSendDraft.mockResolvedValue({ ok: true });
    await A.moveSendNowAction("mv1");
    expect(m.teamSendDraft).toHaveBeenCalledWith(user, "mv1");
    await A.moveDismissNowAction("mv1");
    expect(m.closeMove).toHaveBeenCalledWith(user, "mv1", "dismissed");
  });

  it("playbooks: approve through setPlaybook, remove through removePlaybook", async () => {
    m.setPlaybook.mockResolvedValue({ ok: true });
    m.removePlaybook.mockResolvedValue({ ok: true });
    await A.playbookApproveNowAction("check-in-email");
    expect(m.setPlaybook).toHaveBeenCalledWith(user, "check-in-email", true);
    await A.playbookRemoveNowAction("mine-1");
    expect(m.removePlaybook).toHaveBeenCalledWith(user, "mine-1");
  });

  it("campaigns: Turn it on, Add them (through the gate check) and Delete call the campaign service", async () => {
    m.setCampaignStatus.mockResolvedValue({ ok: true });
    m.enrollFrom.mockResolvedValue({ added: 5, already: 0, noPermission: 0, notYours: 0, topReason: null });
    m.deleteCampaign.mockResolvedValue(true);
    await A.campaignOnNowAction("cmp1");
    expect(m.setCampaignStatus).toHaveBeenCalledWith(user, "cmp1", "active");
    expect(await A.campaignAddNowAction("cmp1", fd({ from: "rel:past_client" }))).toMatchObject({ ok: true });
    expect(m.enrollFrom).toHaveBeenCalledWith(user, "cmp1", { type: "rel", rel: "past_client" });
    expect(await A.campaignDeleteNowAction("cmp1")).toMatchObject({ ok: true, href: "/mlo/campaigns" });
  });

  it("signed out: nothing runs", async () => {
    m.currentUser.mockResolvedValue(null);
    expect((await A.approveDraftNowAction("p_1", fd({}))).ok).toBe(false);
    expect((await A.sendNowAction(fd({ contactId: "c1", body: "x" }))).ok).toBe(false);
    expect((await A.deleteContactNowAction("c1")).ok).toBe(false);
    expect(m.approve).not.toHaveBeenCalled();
    expect(m.sendText).not.toHaveBeenCalled();
    expect(m.deleteContact).not.toHaveBeenCalled();
  });

  it("the one-time tip is saved in the person's settings", async () => {
    m.markHoldTipSeen.mockResolvedValue(undefined);
    await A.holdTipSeenAction();
    expect(m.markHoldTipSeen).toHaveBeenCalledWith(user);
  });

  it("has no send path of its own (no carrier, mail or database calls)", () => {
    const src = readFileSync("app/mlo/hold-actions.ts", "utf8");
    expect(src).not.toMatch(/lib\/messaging\/twilio|resendSend|api\.resend|lib\/mail\/(send|gmail|graph)|@neondatabase|fetch\(/i);
    expect(src).not.toMatch(/putProposal|putMove|putFile/);
  });
});
