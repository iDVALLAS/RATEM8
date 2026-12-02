import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SendModel } from "@/app/mlo/hold/types";

/**
 * D104: the preview sheet's contents, drawn as the server draws them. A blocked send shows its reason and fix and the
 * hold is greyed out; an unseen draft can't be held; and everything a desk card did is still there inside it
 * (text or email, why, who wrote it, segments, the sign-off/footer line, Write it with M8, Skip, the plain button).
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
vi.mock("@/app/mlo/hold-actions", () => ({ holdTipSeenAction: async () => undefined }));

const { default: SendPreview } = await import("@/app/mlo/hold/SendPreview");
const { ActionForm } = await import("@/app/mlo/hold/ActionPreview");
const { default: HoldButton } = await import("@/app/mlo/hold/HoldButton");

const ok = { allowed: true, reason: null };
const model = (over: Partial<SendModel> = {}): SendModel => ({
  key: "draft:p1",
  title: "Maya Torres",
  first: "Maya",
  why: "They're waiting for a reply",
  by: "m8",
  purpose: "service",
  purposeFixed: true,
  channels: [
    { id: "text", perm: { service: ok }, body: "Thanks, Maya. I got your message and I'll get back to you today.", max: 640, foot: "Your first text, and every offer, ends with who it's from and “Reply STOP to opt out.”", signOff: "Pat at Co, NMLS #0. Reply STOP to opt out." },
    { id: "email", perm: { service: ok }, subject: "", body: "Thanks, Maya.", max: 4000, foot: "Your email signature and the required footer are added under it." },
  ],
  start: "text",
  hidden: { id: "p1" },
  topics: [{ id: "check_in", label: "Check in" }],
  ...over,
});
const act = async () => ({ ok: true as const, message: "Sent." });
const html = (m: SendModel, extra: Record<string, unknown> = {}) => renderToStaticMarkup(<SendPreview model={m} action={act} {...extra} />);

describe("the send preview", () => {
  it("keeps every part of the old card: channel, why, who wrote it, segments, footer, M8, Skip, plain Send", () => {
    const out = html(model(), { skip: { action: act, label: "Skip this draft" }, write: { text: async () => ({ kind: "skip", message: "" }) } });
    expect(out).toContain('aria-pressed="true"');
    expect(out).toMatch(/>Text<\/button>/);
    expect(out).toMatch(/Email<\/button>/);
    expect(out).toContain("Why: They&#x27;re waiting for a reply");
    expect(out).toContain("Written by M8, an AI. Read it before you send.");
    expect(out).toContain("1 text segment");
    expect(out).toContain("Reply STOP to opt out.");
    expect(out).toContain("Write it with M8");
    expect(out).toContain("Skip this draft");
    expect(out).toContain("Send it (no hold)");
    expect(out).toContain("OK to text");
    expect(out).toContain("Close this page in those 5 seconds and nothing is sent.");
    expect(out).toContain('name="id" value="p1"');
  });

  it("a blocked send says why with a Fix it link, and the hold is greyed out", () => {
    const m = model({ channels: [{ id: "text", perm: { service: { allowed: false, reason: "No permission to text on file", fix: { href: "/mlo/contacts/c1?tab=permission#permission", label: "Fix it" } } }, body: "Hi", max: 640, foot: "" }] });
    const out = html(m);
    expect(out).toContain("Not allowed now: No permission to text on file");
    expect(out).toContain('href="/mlo/contacts/c1?tab=permission#permission"');
    expect(out).toMatch(/<button type="submit" class="cc-hold[^"]*"[^>]*data-blocked=""/);
    expect(out).toContain("Can&#x27;t send this one");
  });

  it("texting not set up blocks with its own fix", () => {
    const m = model({ channels: [{ id: "text", perm: { service: ok }, off: { reason: "Texting isn't connected.", fix: { href: "/mlo/text-setup", label: "Set up texting" } }, body: "Hi", max: 640, foot: "" }] });
    expect(html(m)).toContain('href="/mlo/text-setup"');
  });

  it("an unseen draft can't be held (the words must be on screen first)", () => {
    const out = html(model());
    expect(out).toMatch(/<button type="submit" class="cc-hold[^"]*"[^>]*data-blocked=""/);
    expect(out).toContain("Read it first");
  });

  it("an LOA letter with blanks can't be sent until they're filled", () => {
    const m = model({ blanks: true, start: "email", channels: [{ id: "email", perm: { service: ok }, subject: "Request to open escrow: [property address]", body: "Loan amount: [loan amount]", max: 6000, foot: "" }], to: { value: "dana@escrow.example", editable: true, label: "To" } });
    expect(html(m)).toContain("It still has blanks: property address, loan amount.");
  });

  it("an assistant's planned message is shown read-only", () => {
    expect(html(model({ readOnly: true }))).toMatch(/<textarea[^>]*readOnly=""/i);
  });
});

describe("hold and confirm parts", () => {
  it("the hold button says what holding does and is a plain submit without JavaScript", () => {
    const out = renderToStaticMarkup(<HoldButton label="Hold to send" onFire={() => undefined} />);
    // Never disabled before JavaScript runs (the no-JS page submits it; the server checks again).
    expect(renderToStaticMarkup(<HoldButton label="Can't send this one" disabled onFire={() => undefined} />)).not.toContain("disabled");
    expect(out).toContain('type="submit"');
    expect(out).toContain("Hold to send");
    expect(out).toContain('data-hold-ms="1000"');
    expect(renderToStaticMarkup(<HoldButton label="Hold to delete" long danger onFire={() => undefined} />)).toContain('data-hold-ms="1500"');
  });

  it("a delete keeps its typed word: the field is required and the hold waits for it", () => {
    const out = renderToStaticMarkup(
      <ActionForm hk="tag-delete:x" kind="delete" action={act} label="Hold to delete" long danger>
        <input name="confirm" required pattern="DELETE" aria-label="Type DELETE" />
      </ActionForm>,
    );
    expect(out).toContain('pattern="DELETE"');
    expect(out).toContain("required");
    expect(out).toMatch(/class="cc-hold cc-hold--danger"[^>]*data-blocked=""/);
    expect(out).toContain("Finish the steps above first");
    expect(out).toContain("nothing is deleted for 5 seconds");
  });
});
