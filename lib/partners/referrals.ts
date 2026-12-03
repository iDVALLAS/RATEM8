/**
 * lib/partners/referrals.ts — Send a buyer (D109; build prompt §4 D109). SERVER-ONLY except `checkReferral` and
 * `connectEmail`, which are pure.
 *
 * The agent fills in a short form (name, email, optional mobile, timeline, optional price range and note) and ticks
 * "My buyer asked me to connect them". That tick is NOT the buyer's consent and is never recorded as consent. What
 * happens:
 *  - the buyer becomes a lead in the loan officer's book (or the person already there gets the tag and a note):
 *    provenance `agent_partner`, tag `lead:agent-<name>`, one D83 lead event, nothing about the agent's tick;
 *  - the buyer gets ONE email from the loan officer through `sendEmail` (the gate, their mailbox, signature and
 *    footer; fixed words that pass `checkDraft`), with their own signed link (30 days, single use, replaced by a new
 *    one) added after the checks;
 *  - the loan officer is told by email (first name and last initial only) and on Home;
 *  - on their own page (/partner/connect) the buyer ticks how they may be reached (unticked by default) and, if they
 *    like, "Keep <agent> updated". Their yes is recorded as `web_form` consent entries with the exact words beside the
 *    boxes; email-only stays email. "No thanks" records stops on a person this referral added (never on someone
 *    already in the book);
 *  - new-lead campaigns start only after the buyer's yes.
 *
 * Nothing of value goes to the agent for sending anyone (RESPA section 8): no counts, scores or rewards are shown to
 * the agent, and they see more than "Sent" only for buyers who said they may be kept updated (the D108 rule).
 * No SSN, birth date or account number is ever asked for; a note carrying one, or a protected trait, is refused.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, type Channel, type Contact } from "@/lib/contacts/store";
import { cleanEmail, toE164 } from "@/lib/contacts/normalize";
import { isUsState } from "@/lib/us-states";
import { canSee } from "@/lib/contacts/service";
import { companyDetails } from "@/lib/accounts/company";
import { mloById, CONFIG } from "@/lib/config";
import { redactChatInput } from "@/lib/m8/redact";
import { incr } from "@/lib/m8/kv";
import { protectedTopic } from "@/lib/concierge/guard";
import { sendEmail, type ResendMsg } from "@/lib/messaging/email";
import { touchStore } from "@/lib/messaging/store";
import { eventId, leadEventStore } from "@/lib/leads/events";
import { slug, sourceLabel } from "@/lib/leads/source-key";
import { BUYERS, CONNECT, CONNECT_EMAIL, MILESTONE_LABELS, REFERRAL as R } from "@/lib/content/partner-portal";
import { partnerStore, BUYER_CHANNELS, PRICE_RANGES, TIMELINES, type BuyerChannel, type Partner, type PartnerUser, type PriceRange, type Referral, type Timeline } from "./store";
import { loPortalOn, partnerBook } from "./invite";
import { EMAIL, portalMail, type PortalMailer } from "./auth";
import { sharedDeals, sharesWith, shortName } from "./deals";
import { portalCopyIssue } from "./respa";
import { portalOn } from "./switch";
import type { Workspace } from "./service";

export const CONNECT_TTL_MS = 30 * 86_400_000;
export const PER_DAY = 10;
export const MAX_NOTE = 500;
const WAIT_DAYS = 30;
const DAY = 86_400_000;

type Field = "first" | "last" | "email" | "phone" | "state" | "timeline" | "price" | "notes" | "asked" | "form";
export type ReferralErrors = Partial<Record<Field, string>>;
export type ReferralInput = { first?: unknown; last?: unknown; email?: unknown; phone?: unknown; state?: unknown; timeline?: unknown; price?: unknown; notes?: unknown; asked?: unknown };
export type ReferralValues = { first: string; last: string; email: string; phone: string | null; state: string; timeline: Timeline; priceRange: PriceRange | null; notes: string | null };

const s = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const note = (v: unknown) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Pure: the form, checked. `self` are the agent's own email and phone (a buyer can't be the agent). A note carrying
 * an SSN, birth date or account number, a protected trait (fair housing and fair lending), or anything of value for
 * the referral is refused, not cleaned: the agent sees why and takes it out.
 */
export function checkReferral(input: ReferralInput, self: { emails?: (string | null | undefined)[]; phones?: (string | null | undefined)[] } = {}): { ok: true; values: ReferralValues } | { ok: false; errors: ReferralErrors } {
  const errors: ReferralErrors = {};
  const first = s(input.first, 60);
  const last = s(input.last, 60);
  if (!first) errors.first = R.errors.first;
  if (!last) errors.last = R.errors.last;
  const emailRaw = s(input.email, 254).toLowerCase();
  const email = EMAIL.test(emailRaw) ? cleanEmail(emailRaw) : null;
  if (!email) errors.email = R.errors.email;
  const phoneRaw = s(input.phone, 30);
  const phone = phoneRaw ? toE164(phoneRaw) : null;
  if (phoneRaw && !phone) errors.phone = R.errors.phone;
  const mine = (self.emails ?? []).filter(Boolean).map((e) => String(e).toLowerCase());
  const myPhones = (self.phones ?? []).filter(Boolean);
  if (email && mine.includes(email)) errors.email = R.errors.self;
  if (phone && myPhones.includes(phone)) errors.phone = R.errors.self;
  const st = s(input.state, 2).toUpperCase();
  if (!isUsState(st)) errors.state = R.errors.state;
  const t = s(input.timeline, 20);
  if (!(TIMELINES as readonly string[]).includes(t)) errors.timeline = R.errors.timeline;
  const pr = s(input.price, 20);
  if (pr && pr !== "any" && !(PRICE_RANGES as readonly string[]).includes(pr)) errors.price = R.errors.price;
  const n = note(input.notes);
  if (n.length > MAX_NOTE) errors.notes = R.errors.notes;
  else if (n) {
    if (redactChatInput(n).kinds.length) errors.notes = R.errors.sensitive;
    else {
      const topic = protectedTopic(n, { names: [first, last] });
      if (topic) errors.notes = R.errors.protected(topic);
      else if (portalCopyIssue(n)) errors.notes = R.errors.respa;
    }
  }
  if (input.asked !== "yes" && input.asked !== true) errors.asked = R.errors.asked;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, values: { first, last, email: email!, phone, state: st, timeline: t as Timeline, priceRange: pr && pr !== "any" ? (pr as PriceRange) : null, notes: n || null } };
}

const firstWord = (x: string | null | undefined) => (x || "").trim().split(/\s+/)[0] ?? "";

/** Pure: the email the buyer gets (what the agent previews), with the link added after the checks. */
export function connectEmail(buyerFirst: string, agentName: string, loName: string, link: string) {
  return { subject: CONNECT_EMAIL.subject(agentName), body: CONNECT_EMAIL.body(buyerFirst, agentName, firstWord(loName)), after: CONNECT_EMAIL.after(link, agentName) };
}

// ---- the buyer's signed link ----

function key(): Buffer | null {
  const x = process.env.CC_LINK_SECRET?.trim() || process.env.DATABASE_URL?.trim();
  return x ? createHash("sha256").update(`pp-connect:${x}`).digest() : null;
}
const sign = (k: Buffer, payload: string) => createHmac("sha256", k).update(payload).digest("base64url").slice(0, 32);

export function connectToken(r: Pick<Referral, "id" | "linkVersion">, exp: number): string | null {
  const k = key();
  if (!k) return null;
  const payload = Buffer.from(JSON.stringify({ r: r.id, v: r.linkVersion, x: exp })).toString("base64url");
  return `${payload}.${sign(k, payload)}`;
}

export function readConnectToken(token: string | null | undefined, now = Date.now()): { id: string; version: number } | null {
  const k = key();
  if (!k || !token || token.length > 600) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const want = Buffer.from(sign(k, payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const o = JSON.parse(Buffer.from(payload, "base64url").toString()) as { r?: string; v?: number; x?: number };
    if (!o.r || typeof o.v !== "number" || !o.x || o.x < now) return null;
    return { id: o.r, version: o.v };
  } catch {
    return null;
  }
}

const base = (origin: string | null) => (origin || process.env.PORTAL_BASE_URL?.trim() || CONFIG.siteUrl).replace(/\/$/, "");
const day = (iso: string) => iso.slice(0, 10);
/** "Dec 2, 2026" (Pacific), for people to read. */
export const shown = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

/** The source the lead is counted under (D83): one per agent, never a vendor's or the sphere's. */
export const buyerSourceKey = (agentName: string) => slug(`agent ${agentName}`) || "agent-partner";

async function agentNameOf(p: Partner): Promise<string> {
  const u = p.partnerUserId ? await partnerStore().user(p.partnerUserId) : null;
  if (u?.name) return u.name;
  const c = await contactStore().get(p.agentContactId);
  return [c?.firstName, c?.lastName].filter(Boolean).join(" ") || "Your agent";
}

type Sender = (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>;

/** The one email to the buyer, through the gate, from the loan officer. Fills in `emailed` / `emailNote`. */
async function emailBuyer(lo: User, r: Referral, agentName: string, origin: string | null, now: Date, send?: Sender): Promise<Referral> {
  const t = connectToken(r, now.getTime() + CONNECT_TTL_MS);
  if (!t) return { ...r, emailed: false, emailNote: "the site's link secret (CC_LINK_SECRET) or the database isn't set up." };
  const e = connectEmail(r.buyerFirst, agentName, lo.name, `${base(origin)}/partner/connect?t=${encodeURIComponent(t)}`);
  const out = await sendEmail(lo, r.contactId, e.subject, e.body, "service", now, send, { origin: "template", after: { text: e.after, note: CONNECT_EMAIL.logNote } }).catch(() => ({ ok: false as const, error: "the email couldn't go." }));
  return out.ok ? { ...r, emailed: true, emailNote: null } : { ...r, emailed: false, emailNote: "error" in out ? out.error : "the email couldn't go." };
}

export type SendBuyerOutcome = { ok: true; referral: Referral; first: string } | { ok: false; errors: ReferralErrors };

/** The agent sends a buyer. `send` is the gate's mailer (tests); `notify` tells the loan officer. */
export async function sendBuyer(user: PartnerUser, ws: Workspace, input: ReferralInput, origin: string | null, now = new Date(), send?: Sender, notify: PortalMailer = portalMail): Promise<SendBuyerOutcome> {
  if (!portalOn()) return { ok: false, errors: { form: R.errors.off } };
  const store = partnerStore();
  const p = await store.partner(ws.partner.id);
  if (!p || p.partnerUserId !== user.id || p.status !== "active" || !(await loPortalOn(p.ownerUserId))) return { ok: false, errors: { form: R.errors.off } };
  const lo = await accountStore().userById(p.ownerUserId);
  if (!lo || lo.status !== "active") return { ok: false, errors: { form: R.errors.off } };
  const cs = contactStore();
  const agentContact = await cs.get(p.agentContactId);
  const chk = checkReferral(input, { emails: [user.email, p.email, agentContact?.email], phones: [user.phone, agentContact?.phone] });
  if (!chk.ok) return chk;
  const v = chk.values;
  const at = now.toISOString();
  // One waiting referral per buyer per agent: their link still works.
  const waiting = (await store.referralsOf(p.id)).find((r) => r.buyerEmail === v.email && !r.answer && now.getTime() - Date.parse(r.at) < WAIT_DAYS * DAY);
  if (waiting) return { ok: false, errors: { form: R.errors.waiting(waiting.buyerFirst, shown(waiting.at)) } };
  if ((await incr(`pp:buyer:${p.id}:${day(at)}`, 90_000)) > PER_DAY) return { ok: false, errors: { form: R.errors.many } };

  const agentName = await agentNameOf(p);
  const sKey = buyerSourceKey(agentName);
  const tag = `lead:${sKey}`;
  const label = sourceLabel(sKey, BUYERS.source(agentName));
  const facts = [
    BUYERS.note(agentName, shown(at)),
    `${BUYERS.fields.timeline}: ${R.timelines[v.timeline]}.`,
    v.priceRange ? `${BUYERS.fields.price}: ${R.prices[v.priceRange]}.` : null,
    v.notes ? `${BUYERS.fields.notes}: ${v.notes}` : null,
  ].filter(Boolean).join(" ");
  let c: Contact | null = await cs.findDuplicate(p.ownerUserId, v.phone, v.email);
  if (c && c.kind !== "contact") return { ok: false, errors: { email: R.errors.agent } };
  const created = !c;
  if (!c) {
    c = {
      id: `c_${randomBytes(9).toString("base64url")}`,
      ownerUserId: p.ownerUserId,
      kind: "contact",
      provenance: "agent_partner",
      locked: false,
      source: `lead: ${label}`,
      createdAt: at,
      updatedAt: at,
      firstName: v.first,
      lastName: v.last,
      email: v.email,
      phone: v.phone,
      phone2: null,
      street: null,
      city: null,
      state: v.state,
      zip: null,
      relationship: "lead",
      tags: [tag],
      notes: facts,
      leadSource: label,
      referredBy: agentName,
      loan: null,
      agent: null,
    } as Contact;
  } else {
    c = { ...c, email: c.email ?? v.email, phone: c.phone ?? v.phone, state: c.state ?? v.state, tags: [...new Set([...c.tags, tag])], notes: [c.notes, facts].filter(Boolean).join("\n").slice(-4000), updatedAt: at };
  }
  await cs.put(c);
  const ev = eventId(p.ownerUserId, c.id, at);
  await leadEventStore()
    .add({ id: ev, ownerUserId: p.ownerUserId, sourceKey: sKey, sourceLabel: label, contactId: c.id, at, duplicate: !created, namesYou: false, externalId: null, origin: "delivery", datedBy: "delivery" })
    .catch(() => false);

  let r: Referral = {
    id: `ppb_${randomBytes(9).toString("base64url")}`,
    partnerId: p.id,
    ownerUserId: p.ownerUserId,
    partnerUserId: user.id,
    contactId: c.id,
    created,
    buyerFirst: v.first,
    buyerLast: v.last,
    buyerEmail: v.email,
    buyerPhone: v.phone,
    buyerState: v.state,
    timeline: v.timeline,
    priceRange: v.priceRange,
    notes: v.notes,
    at,
    emailed: false,
    emailNote: null,
    linkVersion: 1,
    answer: null,
    seenAt: null,
    resentAt: null,
  };
  await store.putReferral(r);
  r = await emailBuyer(lo, r, agentName, origin, now, send);
  await store.putReferral(r);
  await notify({ to: lo.email, subject: BUYERS.toLo.subject(agentName), text: BUYERS.toLo.text(agentName, shortName({ firstName: v.first, lastName: v.last }), `${base(origin)}/mlo/partners/buyers/${encodeURIComponent(r.id)}`) }).catch(() => false);
  await accountStore().audit({ at, actor: `partner:${user.id}`, action: "partner.buyer_sent", detail: { partnerId: p.id, referralId: r.id, contactId: c.id, created, emailed: r.emailed } });
  return { ok: true, referral: r, first: v.first };
}

// ---- the buyer's page ----

export type ConnectView = {
  referral: Referral;
  partner: Partner;
  contact: Contact;
  lo: User;
  loName: string;
  loNmls: string;
  company: string;
  companyNmls: string;
  agentName: string;
  /** Last four of the phone on file, when there is one. */
  last4: string | null;
  /** The buyer already said this agent may be kept updated. */
  shares: boolean;
  /** The agent's portal is open (the "Keep … updated" box shows only then). */
  agentActive: boolean;
};

export async function connectView(token: string | null | undefined, now = Date.now()): Promise<ConnectView | null> {
  if (!portalOn()) return null;
  const claim = readConnectToken(token, now);
  if (!claim) return null;
  const store = partnerStore();
  const r = await store.referral(claim.id);
  if (!r || r.linkVersion !== claim.version) return null;
  const [p, lo, c] = await Promise.all([store.partner(r.partnerId), accountStore().userById(r.ownerUserId), contactStore().get(r.contactId)]);
  if (!p || !lo || lo.status !== "active" || !c || c.ownerUserId !== r.ownerUserId) return null;
  const mlo = mloById(lo.mloId);
  const co = companyDetails(mlo);
  return {
    referral: r,
    partner: p,
    contact: c,
    lo,
    loName: lo.name || mlo?.name || "Your loan officer",
    loNmls: mlo?.nmls ?? "",
    company: co.name,
    companyNmls: co.nmls,
    agentName: await agentNameOf(p),
    last4: c.phone ? c.phone.slice(-4) : null,
    shares: sharesWith(c, p),
    agentActive: p.status === "active",
  };
}

const WAY: Record<BuyerChannel, Channel> = { email: "email", text: "text", call: "call" };

export type ConnectAnswer = { yes?: unknown; channels?: unknown; phone?: unknown; share?: unknown };

/** The buyer answers on their own link. Single use: the link stops working once answered. */
export async function answerConnect(token: string, input: ConnectAnswer, now = new Date()): Promise<{ ok: true; yes: boolean; loName: string } | { ok: false; error: string }> {
  const v = await connectView(token, now.getTime());
  if (!v) return { ok: false, error: CONNECT.bad };
  if (v.referral.answer) return { ok: false, error: CONNECT.answered };
  const store = partnerStore();
  const cs = contactStore();
  const at = now.toISOString();
  const actor = `buyer:${v.referral.id}`;
  const yes = input.yes === true || input.yes === "yes";
  if (!yes) {
    // A person this referral added gets stops on every channel; someone already in the book keeps what they had.
    if (v.referral.created) {
      for (const channel of ["email", "text", "call"] as const) for (const purpose of ["service", "marketing"] as const) await cs.addConsent({ contactId: v.contact.id, channel, purpose, granted: false, evidence: "revoked", proof: "Buyer's own link: chose No thanks", at, actor });
    }
    await store.putReferral({ ...v.referral, answer: { yes: false, channels: [], shareUpdates: false, at } });
    await accountStore().audit({ at, actor, action: "partner.buyer_answer", detail: { referralId: v.referral.id, yes: false } });
    return { ok: true, yes: false, loName: v.loName };
  }
  const raw = Array.isArray(input.channels) ? input.channels : [input.channels];
  const channels = BUYER_CHANNELS.filter((ch) => raw.includes(ch));
  if (!channels.length) return { ok: false, error: CONNECT.errors.none };
  let c = v.contact;
  const needsPhone = channels.some((ch) => ch !== "email");
  if (needsPhone && !c.phone) {
    const phone = toE164(s(input.phone, 30));
    if (!phone) return { ok: false, error: CONNECT.errors.phone };
    c = { ...c, phone, updatedAt: at };
  }
  const words = needsPhone ? CONNECT.consent(v.loName, v.company) : CONNECT.channels.email;
  const proof = CONNECT.proof(channels.map((ch) => CONNECT.channels[ch]).join(", "), words).slice(0, 1500);
  for (const ch of channels) for (const purpose of ["service", "marketing"] as const) await cs.addConsent({ contactId: c.id, channel: WAY[ch], purpose, granted: true, evidence: "web_form", proof, at, actor });
  const share = (input.share === true || input.share === "yes") && v.agentActive && !v.shares;
  if (share) c = { ...c, partnerUpdates: { allowed: true, agentContactId: v.partner.agentContactId, proof: CONNECT.shareProof(v.agentName), at, by: actor }, updatedAt: at };
  if (c !== v.contact) await cs.put(c);
  await store.putReferral({ ...v.referral, answer: { yes: true, channels, shareUpdates: share || v.shares, at } });
  await accountStore().audit({ at, actor, action: "partner.buyer_answer", detail: { referralId: v.referral.id, yes: true, channels: channels.join(","), share } });
  // D51: a person this referral added joins the loan officer's new-lead campaigns now (every step through the gate).
  if (v.referral.created) {
    try {
      const { onNewLead } = await import("@/lib/campaigns/service");
      await onNewLead(v.lo, c.id, now);
    } catch {
      // A campaign problem never loses the answer.
    }
  }
  return { ok: true, yes: true, loName: v.loName };
}

// ---- what the agent sees ----

export type AgentReferralRow = { id: string; name: string; at: string; label: string; dealLoanId: string | null };

/**
 * The agent's list of buyers they sent. "Sent <date>" for everyone; more only while that buyer's `partnerUpdates`
 * names this agent: said yes, talking (a reply, or a call after the referral), or the deal's milestone. A "no
 * thanks" is never shown; neither are counts.
 */
export async function referralsForAgent(p: Partner, now = new Date()): Promise<AgentReferralRow[]> {
  const refs = (await partnerStore().referralsOf(p.id)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  if (!refs.length) return [];
  const contacts = new Map((await contactStore().getMany([...new Set(refs.map((r) => r.contactId))])).map((c) => [c.id, c]));
  const deals = await sharedDeals(p, now);
  const out: AgentReferralRow[] = [];
  for (const r of refs) {
    const c = contacts.get(r.contactId);
    const row: AgentReferralRow = { id: r.id, name: shortName({ firstName: r.buyerFirst, lastName: r.buyerLast }), at: r.at, label: R.status.sent(shown(r.at)), dealLoanId: null };
    if (c && sharesWith(c, p)) {
      const deal = deals.find((d) => d.contactId === c.id && !d.closed) ?? deals.find((d) => d.contactId === c.id);
      if (deal?.current) {
        row.label = deal.current === "pre_approved" ? R.status.preApproved : MILESTONE_LABELS[deal.current];
        row.dealLoanId = deal.loanId;
      } else {
        const touches = await touchStore().forContact(c.id, 200).catch(() => []);
        const talked = touches.some((t) => t.at > r.at && (t.direction === "in" || t.channel === "call"));
        if (talked) row.label = R.status.talking;
        else if (r.answer?.yes) row.label = R.status.yes;
      }
    }
    out.push(row);
  }
  return out;
}

// ---- the loan officer's side ----

export type LoReferral = { referral: Referral; agentName: string; partner: Partner | null; contact: Contact | null };

/** Every buyer sent into this book, newest first (an assistant sees their loan officer's). */
export async function referralsForBook(actor: User): Promise<LoReferral[]> {
  const book = partnerBook(actor);
  if (!book) return [];
  const refs = (await partnerStore().referralsInBook(book)).sort((a, b) => b.at.localeCompare(a.at));
  const names = new Map<string, { name: string; partner: Partner | null }>();
  for (const pid of new Set(refs.map((r) => r.partnerId))) {
    const p = await partnerStore().partner(pid);
    names.set(pid, { name: p ? await agentNameOf(p) : "An agent", partner: p });
  }
  return refs.map((r) => ({ referral: r, agentName: names.get(r.partnerId)?.name ?? "An agent", partner: names.get(r.partnerId)?.partner ?? null, contact: null }));
}

/** One, for its page; marks it seen (Home's card goes away). */
export async function referralForLo(actor: User, id: string, now = new Date()): Promise<LoReferral | null> {
  const book = partnerBook(actor);
  const r = await partnerStore().referral(id);
  if (!book || !r || r.ownerUserId !== book) return null;
  const c = await contactStore().get(r.contactId);
  const p = await partnerStore().partner(r.partnerId);
  if (!r.seenAt) await partnerStore().putReferral({ ...r, seenAt: now.toISOString() });
  return { referral: r, agentName: p ? await agentNameOf(p) : "An agent", partner: p, contact: c && canSee(actor, c) ? c : null };
}

/** Home's card: buyers not opened yet, the last 30 days (not a "no thanks"). */
export async function homeBuyers(actor: User, now = new Date()): Promise<LoReferral[]> {
  return (await referralsForBook(actor)).filter((x) => !x.referral.seenAt && x.referral.answer?.yes !== false && now.getTime() - Date.parse(x.referral.at) < WAIT_DAYS * DAY).slice(0, 8);
}

/** "Send their link again": a new link (the old one stops working), the same email through the gate. */
export async function resendConnect(actor: User, id: string, origin: string | null, now = new Date(), send?: Sender): Promise<{ ok: true; first: string } | { ok: false; error: string }> {
  const book = partnerBook(actor);
  const r = await partnerStore().referral(id);
  if (!book || !r || r.ownerUserId !== book) return { ok: false, error: "No such buyer in your book." };
  if (r.answer) return { ok: false, error: "They've already answered." };
  if (r.resentAt && now.getTime() - Date.parse(r.resentAt) < DAY) return { ok: false, error: "Their link was sent again today. Give them a day." };
  const lo = await accountStore().userById(book);
  const p = await partnerStore().partner(r.partnerId);
  if (!lo || !p) return { ok: false, error: "No such buyer in your book." };
  const next = await emailBuyer(lo, { ...r, linkVersion: r.linkVersion + 1 }, await agentNameOf(p), origin, now, send);
  if (!next.emailed) return { ok: false, error: next.emailNote ?? "The email couldn't go." };
  await partnerStore().putReferral({ ...next, resentAt: now.toISOString() });
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "partner.buyer_resend", detail: { referralId: r.id } });
  return { ok: true, first: r.buyerFirst };
}

/** The loan officer's count per partner on /mlo/partners (never shown to the agent). */
export async function buyerCounts(book: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await partnerStore().referralsInBook(book)) out.set(r.partnerId, (out.get(r.partnerId) ?? 0) + 1);
  return out;
}

/** The buyer's answer in words, for the loan officer. */
export const answerLine = (r: Referral) => (!r.answer ? BUYERS.waiting : r.answer.yes ? BUYERS.yes(r.answer.channels.map((ch) => CONNECT.channels[ch].toLowerCase()).join(", ")) : BUYERS.no);
