/**
 * lib/hold/models.ts — builds what a tap-and-hold preview shows (D104), on the server: the words, the channels with
 * the contact rules' answer for each (asked of the gate now, not remembered), and the fix beside a "no".
 * SERVER-ONLY. It reads; it never sends. A Home "Who to reach" tap also writes a draft here (`draftForCard`) and
 * saves it to the Concierge desk the way the floating Concierge does (D98): pending, never sent.
 */
import type { User } from "@/lib/accounts/store";
import type { Contact, Purpose } from "@/lib/contacts/store";
import { contactStore } from "@/lib/contacts/store";
import { canSee } from "@/lib/contacts/service";
import { gateFor, MAX_TEXT, signature } from "@/lib/messaging/service";
import { emailReadyFor } from "@/lib/messaging/email";
import { textingReadyFor } from "@/lib/texting/ready";
import { conciergeStore, type Proposal } from "@/lib/concierge/store";
import { topicsFor, writeForContact, type WriteResult } from "@/lib/concierge/write";
import { TOPIC_LABELS, type WriteTopic } from "@/lib/content/write-with-m8";
import type { TodayCard } from "@/lib/today/rank";
import type { Move } from "@/lib/agents/store";
import { playbookFor } from "@/lib/agents/playbook-book";
import { nameOf } from "@/lib/contacts/merge";
import { HOLD_COPY as H } from "@/lib/content/hold";
import type { ChannelSpec, Fix, LoadedDraft, PermLine, PurposeKey, SendModel } from "@/app/mlo/hold/types";

const PURPOSES: PurposeKey[] = ["service", "marketing"];

export const permissionFix = (contactId: string): Fix => ({ href: `/mlo/contacts/${encodeURIComponent(contactId)}?tab=permission#permission`, label: H.sheet.fixIt });
const EMAIL_FIX: Fix = { href: "/mlo/email", label: "Connect your email" };
const TEXT_FIX: Fix = { href: "/mlo/text-setup", label: "Set up texting" };

/** The gate's answer for each purpose on one channel. */
async function perms(actor: User, c: Contact, channel: "text" | "email", purposes: PurposeKey[], now: Date): Promise<Partial<Record<PurposeKey, PermLine>>> {
  const out: Partial<Record<PurposeKey, PermLine>> = {};
  for (const p of purposes) {
    const g = await gateFor(actor, c, channel, p, now).catch(() => null);
    out[p] = g ? { allowed: g.allowed, reason: g.allowed ? null : g.reasons[0] ?? "no permission on file", fix: g.allowed ? null : permissionFix(c.id) } : { allowed: false, reason: "the contact rules couldn't be checked", fix: null };
  }
  return out;
}

/** Text and email for one person, each with the gate's answer, what's set up, and the words to start from. */
export async function channelsFor(actor: User, c: Contact, purposes: PurposeKey[], words: { text?: string; email?: { subject: string; body: string } }, now = new Date()): Promise<ChannelSpec[]> {
  const [texting, mail] = await Promise.all([textingReadyFor(actor).catch(() => false), emailReadyFor(actor).catch(() => ({ ready: false, reconnect: false, via: null, from: null }))]);
  const out: ChannelSpec[] = [];
  if (c.phone) {
    out.push({
      id: "text",
      perm: await perms(actor, c, "text", purposes, now),
      off: texting ? null : { reason: H.sheet.textingOff, fix: TEXT_FIX },
      body: words.text ?? "",
      max: MAX_TEXT,
      foot: H.sheet.textFoot,
      signOff: signature(actor),
    });
  }
  if (c.email) {
    out.push({
      id: "email",
      perm: await perms(actor, c, "email", purposes, now),
      off: mail.ready ? null : { reason: mail.reconnect ? "Your email needs reconnecting before it can send." : "Email isn't connected yet.", fix: EMAIL_FIX },
      subject: words.email?.subject ?? "",
      body: words.email?.body ?? "",
      max: 4000,
      foot: H.sheet.emailFoot,
    });
  }
  return out;
}

const firstOf = (c: Contact) => c.firstName || nameOf(c);

/** A Concierge desk draft as a preview: its words, its fixed purpose, and text or email (an email draft starts on email). */
export async function draftModel(actor: User, p: Proposal, c: Contact, now = new Date()): Promise<SendModel> {
  const email = typeof p.subject === "string";
  const channels = await channelsFor(actor, c, [p.purpose], { text: email ? "" : p.body, email: { subject: p.subject ?? "", body: p.body } }, now);
  // The other channel starts from the same words, so "send it as an email instead" is one tap.
  for (const ch of channels) if (!ch.body) ch.body = p.body;
  return {
    key: `draft:${p.id}`,
    title: nameOf(c),
    sub: p.purpose === "service" ? H.sheet.purposes.service : H.sheet.purposes.marketing,
    first: firstOf(c),
    why: p.why,
    by: p.source === "model" ? "m8" : p.source === "automation" ? "automation" : "template",
    purpose: p.purpose,
    purposeFixed: true,
    channels,
    start: email ? "email" : "text",
    hidden: { id: p.id },
    topics: topicsFor(c).map((t) => ({ id: t, label: TOPIC_LABELS[t] })),
  };
}

/** A blank composer to one person (Contacts list Text, call session "Text instead"). */
export async function composeModel(actor: User, c: Contact, opts: { title?: string; purpose?: PurposeKey; start?: "text" | "email"; textOnly?: boolean } = {}, now = new Date()): Promise<SendModel> {
  let channels = await channelsFor(actor, c, PURPOSES, {}, now);
  if (opts.textOnly) channels = channels.filter((x) => x.id === "text");
  return {
    key: `compose:${c.id}`,
    title: opts.title ?? nameOf(c),
    first: firstOf(c),
    by: "you",
    purpose: opts.purpose ?? "service",
    channels,
    start: opts.start ?? "text",
    hidden: { contactId: c.id },
    topics: topicsFor(c).map((t) => ({ id: t, label: TOPIC_LABELS[t] })),
  };
}

/** Which Home cards get a draft button, and what M8 writes about. Loans, rates, permission asks and promises: none. */
export function cardTopic(card: Pick<TodayCard, "kind">, c: Pick<Contact, "kind" | "locked">): WriteTopic | "reply" | null {
  if (c.locked) return null;
  if (card.kind === "reply") return "reply";
  if (c.kind === "agent") return card.kind === "agent" || card.kind === "check_in" ? "agent_check_in" : null;
  if (card.kind === "anniversary") return "home_anniversary";
  if (card.kind === "check_in") return "check_in";
  return null;
}

const randomId = (p: string) => {
  const a = new Uint8Array(9);
  globalThis.crypto.getRandomValues(a);
  return `${p}_${Buffer.from(a).toString("base64url")}`;
};

/**
 * Home "Who to reach": the person's pending draft, or a new one written now (D97's `writeForContact`, text first,
 * else email when that's allowed and set up) and saved pending on the desk. Never sends.
 */
export async function draftForCard(actor: User, contactId: string, kind: TodayCard["kind"], now = new Date()): Promise<LoadedDraft> {
  const c = await contactStore().get(contactId);
  const page = `/mlo/contacts/${encodeURIComponent(contactId)}#conversation`;
  if (!c || !canSee(actor, c) || actor.role === "assistant") return { ok: false, message: H.sheet.noDraft, href: null, label: null };
  // Drafts sit on the book owner's own desk; someone else's person opens their page instead.
  if (c.ownerUserId !== actor.id) return { ok: false, message: H.sheet.noDraft, href: page, label: H.sheet.openPage };
  const store = conciergeStore();
  const waiting = (await store.proposals(actor.id, "pending").catch(() => [] as Proposal[])).find((p) => p.contactId === c.id);
  if (waiting) return { ok: true, model: await draftModel(actor, waiting, c, now), proposalId: waiting.id, contactId: c.id };
  const topic = cardTopic({ kind }, c);
  if (!topic) return { ok: false, message: H.sheet.noDraft, href: page, label: H.sheet.openPage };
  if (topic === "reply") {
    const { draftReply } = await import("@/lib/concierge/agent");
    const r = await draftReply(actor, c.id, { now }).catch(() => ({ kind: "none" as const }));
    const made = (await store.proposals(actor.id, "pending").catch(() => [] as Proposal[])).find((p) => p.contactId === c.id);
    if (made) return { ok: true, model: await draftModel(actor, made, c, now), proposalId: made.id, contactId: c.id };
    const why = "reason" in r && r.reason ? `Not allowed now: ${r.reason}` : r.kind === "personal" ? "This one needs your own reply (it's on your reminders)." : r.kind === "off" ? "Turn the Concierge on to get drafts." : H.sheet.loadFailed;
    return { ok: false, message: why, href: page, label: H.sheet.openPage };
  }
  // Agents: the plain template only (no AI), as the floating Concierge does.
  const call = c.kind === "agent" ? null : undefined;
  const write = (ch: "text" | "email") => writeForContact(actor, c.id, ch, { topic, ask: "" }, { now, ...(call === null ? { call } : {}) });
  let r: WriteResult = await write("text");
  let email = false;
  if (r.kind === "not_allowed" || r.kind === "no_address") {
    const mail = await emailReadyFor(actor).catch(() => ({ ready: false }));
    if (mail.ready && c.email) {
      const e = await write("email");
      if (e.kind === "draft") {
        r = e;
        email = true;
      }
    }
  }
  if (r.kind !== "draft") return { ok: false, message: r.message, href: r.kind === "not_allowed" ? permissionFix(c.id).href : page, label: r.kind === "not_allowed" ? H.sheet.fixIt : H.sheet.openPage };
  const p: Proposal = {
    id: randomId("p"),
    ownerUserId: c.ownerUserId,
    contactId: c.id,
    kind: "text",
    purpose: r.purpose as Purpose,
    body: r.body,
    ...(email ? { subject: r.subject } : {}),
    why: TOPIC_LABELS[topic],
    source: r.by === "m8" ? "model" : "template",
    status: "pending",
    gate: { allowed: !email, reason: email ? "Sent as an email" : null },
    createdAt: now.toISOString(),
    decidedAt: null,
    decidedBy: null,
  };
  await store.putProposal(p);
  return { ok: true, model: await draftModel(actor, p, c, now), proposalId: p.id, contactId: c.id };
}

/**
 * An LOA email to escrow or title (D62/D70): the address and words as drafted, editable; "[blanks]" still in the
 * letter block the hold until they're filled. Parties aren't contacts, so there's no contact-rules answer to show.
 */
export function loaModel(d: { id: string; subject: string; body: string; toEmail?: string | null }, o: { borrower: string; toLabel: string; via?: string }): SendModel {
  return {
    key: `loa:${d.id}`,
    title: d.subject || o.toLabel,
    sub: `${o.borrower} · ${o.toLabel}`,
    first: "",
    by: "template",
    purpose: "service",
    purposeFixed: true,
    channels: [{ id: "email", perm: { service: { allowed: true, reason: null } }, subject: d.subject, body: d.body, max: 6000, foot: o.via ?? "Goes from your own mailbox when it's connected, with your signature." }],
    start: "email",
    to: { value: d.toEmail ?? "", editable: true, label: H.sheet.toLabel },
    blanks: true,
    hidden: {},
  };
}

/**
 * One of the team's planned messages (D54): its words as Compliance reviewed them (read-only here: change the
 * playbook instead), the channel it was planned for, and the contact rules' answer for the playbook's purpose.
 */
export async function moveModel(actor: User, m: Move, now = new Date()): Promise<SendModel | null> {
  if (!m.contactId || !m.channel || !m.body) return null;
  const c = await contactStore().get(m.contactId).catch(() => null);
  if (!c || !canSee(actor, c)) return null;
  const p = await playbookFor(m.ownerUserId, m.playbookId).catch(() => null);
  const purpose: PurposeKey = p?.purpose === "service" ? "service" : "marketing";
  const channels = (await channelsFor(actor, c, [purpose], { text: m.channel === "text" ? m.body : "", email: { subject: m.subject, body: m.channel === "email" ? m.body : "" } }, now)).filter((x) => x.id === m.channel);
  return {
    key: `move:${m.id}`,
    title: m.title,
    sub: nameOf(c),
    first: firstOf(c),
    why: m.why,
    by: "template",
    purpose,
    purposeFixed: true,
    channels,
    start: m.channel,
    readOnly: true,
    hidden: {},
  };
}
