/**
 * lib/agents/playbook-preview.ts — Preview with a real name (D103). SERVER-ONLY. It never sends anything.
 *
 * For one playbook and one person from the loan officer's own book (agents for an agent playbook, clients for the
 * others; the first one that fits by default): exactly what would go out, built the way the send builds it:
 *  - the playbook's words (the loan officer's own wording) with the fields filled in, as the team fills them;
 *  - an email: the draft check's tidy text, the email signature (D99, as text and as the HTML the email carries) and the
 *    compliance footer with this person's own stop link (lib/messaging/email.ts `composeEmail` + `emailFooter`);
 *  - a text: the masking and plain punctuation the send applies, plus the sign-off and STOP line on a marketing text or
 *    a first text (lib/messaging/service.ts), with the segment count;
 *  - the contact rules' answer for this person right now (`gateFor`): OK, later today, or not, with the reason.
 */
import type { User } from "@/lib/accounts/store";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { gateFor } from "@/lib/messaging/service";
import { emailFooter } from "@/lib/messaging/email";
import { segmentLabel } from "@/lib/messaging/segments";
import { touchStore } from "@/lib/messaging/store";
import { signatureBlock } from "@/lib/profile/signature";
import { composeEmail } from "@/lib/mail/compose";
import { clientLink } from "@/lib/clientpage/link";
import { checkDraft } from "@/lib/concierge/guard";
import { redactChatInput } from "@/lib/m8/redact";
import { teamStore } from "./store";
import { teamValues } from "./runner";
import { canEditPlaybooks, playbookFor } from "./playbook-book";
import { textAsSent } from "./playbook-rules";
import { fillPlaybook, type Playbook } from "./playbooks";
import { playbookCopy as C } from "@/lib/content/playbooks";

/** People offered in the picker. */
export const PREVIEW_PICK_MAX = 200;

export type PreviewOption = { id: string; name: string };
export type PreviewView = {
  ok: true;
  options: PreviewOption[];
  contactId: string;
  name: string;
  channel: Playbook["channel"];
  /** Where it goes ("ann@example.com", "(206) 555-0101"). */
  to: string;
  subject: string;
  /** The plain text exactly as it goes (an email's text part, or the text message). */
  text: string;
  /** An email's HTML part (with the signature), or null when it goes as plain text. */
  html: string | null;
  segments: string | null;
  gate: { kind: "ok" | "later" | "no"; text: string };
  sent: false;
};
export type PreviewResult = PreviewView | { ok: false; error: string; empty?: boolean };

const nameOf = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || "Someone";
const shownPhone = (p: string) => (/^\+1\d{10}$/.test(p) ? `(${p.slice(2, 5)}) ${p.slice(5, 8)}-${p.slice(8)}` : p);

/** Who fits a playbook: the audience, a first name and the channel's address. */
const fits = (p: Playbook, c: Contact) => (p.to === "agent" ? c.kind === "agent" : c.kind === "contact") && !!c.firstName?.trim() && (p.channel === "email" ? !!c.email : !!c.phone);

export async function previewPlaybook(user: User, id: string, contactId: string | null, now = new Date()): Promise<PreviewResult> {
  if (!canEditPlaybooks(user)) return { ok: false, error: C.write.assistant };
  const p = await playbookFor(user.id, id);
  if (!p) return { ok: false, error: C.errors.notYours };
  // The loan officer's own book only (an id from the page is checked against it).
  const { contacts } = await contactStore().list({ ownerUserId: user.id, kind: p.to === "agent" ? "agent" : "contact", limit: 500, now });
  const people = contacts.filter((c) => c.ownerUserId === user.id && fits(p, c)).sort((a, b) => nameOf(a).localeCompare(nameOf(b))).slice(0, PREVIEW_PICK_MAX);
  let c = contactId ? people.find((x) => x.id === contactId) ?? null : null;
  if (!c && contactId) {
    const one = await contactStore().get(contactId);
    if (one && one.ownerUserId === user.id && fits(p, one)) c = one;
  }
  c ??= people[0] ?? null;
  if (!c) return { ok: false, error: C.preview.none, empty: true };
  const options = people.some((x) => x.id === c!.id) ? people : [c, ...people].slice(0, PREVIEW_PICK_MAX);

  const s = await teamStore().settings(user.id);
  const v = { ...teamValues(user, s), first: c.firstName!.trim() };
  const subject = p.channel === "email" ? fillPlaybook(p.subject, v).replace(/\s+/g, " ").trim() : "";
  const body = fillPlaybook(p.body, v);
  let text: string;
  let html: string | null = null;
  let segments: string | null = null;
  if (p.channel === "email") {
    // The send tidies the body with the draft check, then adds the signature and the footer with their own stop link.
    const d = checkDraft(body, { names: [c.firstName, c.lastName, user.name.split(/\s+/)[0]], places: [c.city] });
    const sig = await signatureBlock(user).catch(() => null);
    const mail = composeEmail(d.ok ? d.text : body, sig, emailFooter(user, clientLink(c.id, c.linkVersion ?? 0)));
    text = mail.text;
    html = mail.html;
  } else {
    const first = !(await touchStore().forContact(c.id, 500)).some((t) => t.direction === "out" && t.channel === "text");
    text = textAsSent(user, redactChatInput(body.trim()).text, p.purpose, first);
    segments = segmentLabel(text);
  }
  const g = await gateFor(user, c, p.channel, p.purpose, now).catch(() => null);
  const why = (g?.reasons[0] ?? "").replace(/\.$/, "");
  const gate: PreviewView["gate"] = !g
    ? { kind: "no", text: C.preview.gateNo(p.channel, "the contact rules couldn't be read") }
    : g.allowed
      ? { kind: "ok", text: C.preview.gateOk(p.channel) }
      : g.retryAt && Date.parse(g.retryAt) > now.getTime()
        ? { kind: "later", text: C.preview.gateLater(p.channel, why || "quiet hours") }
        : { kind: "no", text: C.preview.gateNo(p.channel, why || "no permission on file") };
  return { ok: true, options: options.map((x) => ({ id: x.id, name: nameOf(x) })), contactId: c.id, name: nameOf(c), channel: p.channel, to: p.channel === "email" ? c.email! : shownPhone(c.phone!), subject, text, html, segments, gate, sent: false };
}
