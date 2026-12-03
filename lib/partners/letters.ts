/**
 * lib/partners/letters.ts — D110: pre-approval letters on request. SERVER-ONLY.
 *
 * The agent asks for a letter on a shared deal (a buyer whose `partnerUpdates` names them, read live): a purchase
 * loan in progress, a price, maybe an address. The ask lands in the deal's thread and on the loan officer's Home.
 * Nothing is ever issued on its own: the loan officer records what they approved in their loan system
 * (`PreApproval`: a top price and a date, with a tick that they reviewed it), the D66 forms engine makes the letter
 * from the file on their letterhead, and they preview it and hold to send it into the thread. `checkLetter` refuses
 * a price above what's on file or a date past it, in code. The letter never carries a rate, a loan amount or a term.
 * Assistants can see letters but never record an approval or send one (a licensed act).
 *
 * Audit: `partner.letter_ask`, `partner.preapproval_set`, `partner.letter_sent` (ids, amount, date, who),
 * `partner.letter_closed`. Never the letter's words.
 */
import { randomBytes } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { canSee } from "@/lib/contacts/service";
import { pipelineStore, type Loan } from "@/lib/pipeline/store";
import { redactChatInput } from "@/lib/m8/redact";
import { incr } from "@/lib/m8/kv";
import { protectedTopic } from "@/lib/concierge/guard";
import { CONFIG } from "@/lib/config";
import type { ResendMsg } from "@/lib/messaging/email";
import { PP_LETTER as L } from "@/lib/content/partner-portal";
import { factsFor, MAX_PER_LOAN, saveFormDoc } from "@/lib/forms/service";
import { makeLetterPdf } from "@/lib/forms/pdf";
import { formStore, realBox, type FileBox, type FormDoc } from "@/lib/forms/store";
import { partnerStore, type LetterRequest, type Partner, type PartnerUser, type PortalMessage, type PreApproval } from "./store";
import { loPortalOn, partnerBook } from "./invite";
import { portalMail, type PortalMailer } from "./auth";
import { sharedDeal, sharedDeals, sharesWith, shortName, type SharedDeal } from "./deals";
import { tellAgent } from "./messages";
import { portalCopyIssue } from "./respa";
import { portalOn } from "./switch";
import type { Workspace } from "./service";
import { checkLetter, checkOnFile, cleanAddress, isoDay, letterWords, longDay, money, pacificDay, priceCents } from "./letter-words";

/** Asks per agent workspace per day. */
export const ASKS_PER_DAY = 5;

type Sender = (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>;
const E = L.errors;
const LE = L.lo.errors;
const rid = (p: string) => `${p}_${randomBytes(9).toString("base64url")}`;
const base = (origin: string | null) => (origin || process.env.PORTAL_BASE_URL?.trim() || CONFIG.siteUrl).replace(/\/$/, "");
const firstOf = (s: string | null | undefined) => (s || "").trim().split(/\s+/)[0] ?? "";
/** "Dec 2, 2026" (Pacific). */
export const shownAt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

/** A purchase loan still in progress. */
export const isPurchase = (l: Pick<Loan, "purpose" | "closed" | "dead">) => !l.closed && !l.dead && /purchase/i.test(l.purpose ?? "");

async function agentNameOf(p: Partner): Promise<string> {
  const u = p.partnerUserId ? await partnerStore().user(p.partnerUserId) : null;
  if (u?.name) return u.name;
  const c = await contactStore().get(p.agentContactId);
  return [c?.firstName, c?.lastName].filter(Boolean).join(" ") || "Your agent";
}

function addressIssue(raw: string | null): boolean {
  if (!raw) return false;
  return redactChatInput(raw).kinds.length > 0 || !!protectedTopic(raw) || !!portalCopyIssue(raw);
}

// ---- the agent's side ----

export type LetterDeal = { deal: SharedDeal; loan: Loan };

/** The shared deals a letter can be asked for: purchase loans in progress. */
export async function letterDeals(p: Partner, now = new Date()): Promise<LetterDeal[]> {
  const deals = (await sharedDeals(p, now)).filter((d) => !d.closed);
  if (!deals.length) return [];
  const loans = new Map((await pipelineStore().list(p.ownerUserId)).map((l) => [l.id, l]));
  return deals.flatMap((deal) => {
    const loan = loans.get(deal.loanId);
    return loan && loan.ownerUserId === p.ownerUserId && isPurchase(loan) ? [{ deal, loan }] : [];
  });
}

/** Buyers this agent sent who haven't said they may be kept updated: only "Ask <first> to share updates with you first." */
export async function notSharedBuyers(p: Partner): Promise<{ id: string; first: string }[]> {
  const refs = (await partnerStore().referralsOf(p.id)).filter((r) => r.answer?.yes !== false).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
  if (!refs.length) return [];
  const contacts = new Map((await contactStore().getMany([...new Set(refs.map((r) => r.contactId))])).map((c) => [c.id, c]));
  const seen = new Set<string>();
  const out: { id: string; first: string }[] = [];
  for (const r of refs) {
    const c = contacts.get(r.contactId);
    if (!c || sharesWith(c, p) || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push({ id: r.id, first: r.buyerFirst });
  }
  return out.slice(0, 10);
}

export type AskInput = { loanId?: unknown; amount?: unknown; address?: unknown };
export type AskOutcome = { ok: true; letter: LetterRequest } | { ok: false; error: string };

/** The agent asks. The ask goes into the deal's thread and to the loan officer; nothing else happens on its own. */
export async function askLetter(user: PartnerUser, ws: Workspace, input: AskInput, origin: string | null, now = new Date(), notify: PortalMailer = portalMail): Promise<AskOutcome> {
  if (!portalOn()) return { ok: false, error: E.off };
  const store = partnerStore();
  const p = await store.partner(ws.partner.id);
  if (!p || p.partnerUserId !== user.id || p.status !== "active" || !(await loPortalOn(p.ownerUserId))) return { ok: false, error: E.off };
  const loanId = String(input.loanId ?? "").slice(0, 80);
  if (!loanId) return { ok: false, error: E.deal };
  const deal = await sharedDeal(p, loanId, now);
  if (!deal) return { ok: false, error: E.share };
  const loan = (await pipelineStore().list(p.ownerUserId)).find((l) => l.id === loanId && l.ownerUserId === p.ownerUserId);
  if (!loan || !isPurchase(loan)) return { ok: false, error: E.purchase };
  const cents = priceCents(input.amount);
  if (cents === null) return { ok: false, error: E.amount };
  const addr = cleanAddress(input.address);
  if (!addr.ok || addressIssue(addr.value)) return { ok: false, error: E.address };
  const mine = await store.lettersOf(p.id);
  if (mine.some((x) => x.loanId === loanId && x.status === "waiting")) return { ok: false, error: E.waiting };
  if ((await incr(`pp:letter:${p.id}:${pacificDay(now)}`, 90_000)) > ASKS_PER_DAY) return { ok: false, error: E.many };
  const at = now.toISOString();
  const letter: LetterRequest = {
    id: rid("ppl"),
    partnerId: p.id,
    ownerUserId: p.ownerUserId,
    loanId,
    contactId: deal.contactId,
    askedCents: cents,
    address: addr.value,
    at,
    by: user.id,
    status: "waiting",
    formId: null,
    sentCents: null,
    goodThrough: null,
    sentAddress: null,
    sentAt: null,
    sentBy: null,
    closedAt: null,
    seenAt: null,
  };
  await store.putLetter(letter);
  // The ask in the thread, in fixed words (the agent's own typing never reaches the letter).
  await store.putMessage({ id: rid("ppm"), partnerId: p.id, loanId, from: "agent", by: `partner:${user.id}`, body: L.askMessage(money(cents), addr.value), at, readAt: null, letterId: letter.id });
  const agent = user.name || "An agent";
  await notify({ to: ws.lo.email, subject: L.toLo.subject(agent), text: L.toLo.text(agent, deal.name, `${base(origin)}/mlo/partners/letters/${encodeURIComponent(letter.id)}`) }).catch(() => false);
  await accountStore().audit({ at, actor: `partner:${user.id}`, action: "partner.letter_ask", detail: { letterId: letter.id, partnerId: p.id, loanId, amountCents: cents } });
  return { ok: true, letter };
}

export type AgentLetterRow = { id: string; loanId: string; name: string; label: string; status: LetterRequest["status"]; download: boolean };

/** The agent's letters, only for deals still shared with them. */
export async function lettersForAgent(p: Partner, now = new Date()): Promise<AgentLetterRow[]> {
  const letters = (await partnerStore().lettersOf(p.id)).sort((a, b) => b.at.localeCompare(a.at));
  if (!letters.length) return [];
  const deals = new Map((await sharedDeals(p, now)).map((d) => [d.loanId, d]));
  return letters.flatMap((x) => {
    const d = deals.get(x.loanId);
    if (!d) return [];
    const label = x.status === "sent" && x.sentAt && x.goodThrough ? L.status.sent(shownAt(x.sentAt), longDay(x.goodThrough)) : x.status === "closed" ? L.status.closed(shownAt(x.closedAt ?? x.at)) : L.status.waiting(shownAt(x.at));
    return [{ id: x.id, loanId: x.loanId, name: d.name, label, status: x.status, download: x.status === "sent" && !!x.formId }];
  });
}

/** The PDF for the agent: their own workspace, a sent letter, a deal still shared with them. */
export async function letterFileForAgent(user: PartnerUser, id: string, now = new Date(), box: FileBox = realBox()): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (!portalOn()) return null;
  const x = await partnerStore().letter(id);
  if (!x || x.status !== "sent" || !x.formId) return null;
  const p = await partnerStore().partner(x.partnerId);
  if (!p || p.partnerUserId !== user.id || p.status !== "active" || user.status !== "active") return null;
  if (!(await sharedDeal(p, x.loanId, now))) return null;
  const form = await formStore().get(x.formId);
  if (!form || form.loanId !== x.loanId || form.ownerUserId !== x.ownerUserId) return null;
  const bytes = await box.get(form.ref);
  return bytes ? { name: form.name, bytes } : null;
}

// ---- the loan officer's side ----

export type LoLetter = {
  letter: LetterRequest;
  partner: Partner | null;
  agentName: string;
  loan: Loan | null;
  contact: Contact | null;
  /** Shared with the agent right now (else nothing can go). */
  deal: SharedDeal | null;
  onFile: PreApproval | null;
  /** The loan officer may record and send (not an assistant). */
  mayAct: boolean;
  /** The address the file has for the home under contract, if any. */
  fileAddress: string | null;
  /** Letters already sent on this loan. */
  sent: LetterRequest[];
};

async function inBook(actor: User, id: string): Promise<{ book: string; x: LetterRequest } | null> {
  const book = partnerBook(actor);
  const x = book ? await partnerStore().letter(id) : null;
  return book && x && x.ownerUserId === book ? { book, x } : null;
}

/** Every letter request in this book, newest first. */
export async function lettersForBook(actor: User): Promise<LetterRequest[]> {
  const book = partnerBook(actor);
  return book ? (await partnerStore().lettersInBook(book)).sort((a, b) => b.at.localeCompare(a.at)) : [];
}

/** Home's card: asks still waiting for an answer, with who asked and for whom. */
export async function homeLetters(actor: User): Promise<{ letter: LetterRequest; agentName: string; buyer: string }[]> {
  const waiting = (await lettersForBook(actor)).filter((x) => x.status === "waiting").slice(0, 8);
  const out: { letter: LetterRequest; agentName: string; buyer: string }[] = [];
  for (const x of waiting) {
    const [p, c] = await Promise.all([partnerStore().partner(x.partnerId), contactStore().get(x.contactId)]);
    out.push({ letter: x, agentName: p ? await agentNameOf(p) : "An agent", buyer: c ? shortName(c) : "a buyer" });
  }
  return out;
}

/** One request for its page; marks it seen. */
export async function letterForLo(actor: User, id: string, now = new Date()): Promise<LoLetter | null> {
  const hit = await inBook(actor, id);
  if (!hit) return null;
  const { book, x } = hit;
  const store = partnerStore();
  const [p, c, onFile, loans] = await Promise.all([store.partner(x.partnerId), contactStore().get(x.contactId), store.preApproval(x.loanId), pipelineStore().list(book)]);
  const loan = loans.find((l) => l.id === x.loanId && l.ownerUserId === book) ?? null;
  const deal = p ? await sharedDeal(p, x.loanId, now) : null;
  if (!x.seenAt) await store.putLetter({ ...x, seenAt: now.toISOString() });
  const facts = loan ? await factsFor(actor, loan.id, now).catch(() => null) : null;
  const sent = (await store.lettersInBook(book)).filter((y) => y.loanId === x.loanId && y.status === "sent").sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? ""));
  return {
    letter: x,
    partner: p,
    agentName: p ? await agentNameOf(p) : "An agent",
    loan,
    contact: c && canSee(actor, c) ? c : null,
    deal,
    onFile: onFile && onFile.ownerUserId === book ? onFile : null,
    mayAct: actor.id === book && actor.role !== "assistant",
    fileAddress: facts?.propertyAddress || null,
    sent,
  };
}

export type OnFileInput = { maxPrice?: unknown; goodThrough?: unknown; reviewed?: unknown };

/** The loan officer records what they approved in their loan system (the cap every letter is checked against). */
export async function setOnFile(actor: User, id: string, input: OnFileInput, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const hit = await inBook(actor, id);
  if (!hit) return { ok: false, error: LE.none };
  if (actor.id !== hit.book || actor.role === "assistant") return { ok: false, error: LE.none };
  const loan = (await pipelineStore().list(hit.book)).find((l) => l.id === hit.x.loanId && l.ownerUserId === hit.book);
  if (!loan || !isPurchase(loan)) return { ok: false, error: LE.purchase };
  const today = pacificDay(now);
  const maxPriceCents = priceCents(input.maxPrice);
  const goodThrough = isoDay(input.goodThrough);
  const issue = checkOnFile({ maxPriceCents, goodThrough, reviewed: input.reviewed === true || input.reviewed === "yes", today });
  if (issue) return { ok: false, error: issue };
  const at = now.toISOString();
  await partnerStore().putPreApproval({ id: loan.id, ownerUserId: hit.book, maxPriceCents: maxPriceCents!, goodThrough: goodThrough!, setAt: at, setBy: actor.email });
  await accountStore().audit({ at, actor: actor.email, action: "partner.preapproval_set", detail: { loanId: loan.id, maxPriceCents: maxPriceCents!, goodThrough: goodThrough! } });
  return { ok: true };
}

export type LetterInput = { amount?: unknown; goodThrough?: unknown; address?: unknown };
export type LetterPlan = { ok: true; amountCents: number; goodThrough: string; address: string | null; title: string; body: string } | { ok: false; error: string };

/** The letter the loan officer would send, checked: the same function the preview and the send use. */
export async function planLetter(actor: User, x: LoLetter, input: LetterInput, now = new Date()): Promise<LetterPlan> {
  if (!x.mayAct) return { ok: false, error: LE.none };
  if (!x.loan || !isPurchase(x.loan)) return { ok: false, error: LE.purchase };
  if (!x.deal) return { ok: false, error: LE.share };
  const today = pacificDay(now);
  const amountCents = priceCents(input.amount);
  const goodThrough = isoDay(input.goodThrough);
  const issue = checkLetter({ amountCents, goodThrough, today, onFile: x.onFile });
  if (issue) return { ok: false, error: issue };
  const addr = cleanAddress(input.address);
  if (!addr.ok || addressIssue(addr.value)) return { ok: false, error: LE.address };
  const facts = await factsFor(actor, x.loan.id, now).catch(() => null);
  if (!facts) return { ok: false, error: LE.file };
  const co = x.contact?.coBorrower ? [x.contact.coBorrower.firstName, x.contact.coBorrower.lastName].filter(Boolean).join(" ") : "";
  const w = letterWords({ buyers: facts.borrowerName, coBuyer: co || null, amountCents: amountCents!, goodThrough: goodThrough!, address: addr.value, today, sign: [facts.loName, facts.loNmls ? `NMLS ${facts.loNmls}` : ""] });
  return { ok: true, amountCents: amountCents!, goodThrough: goodThrough!, address: addr.value, title: w.title, body: w.body };
}

/** The defaults the page starts from: the price asked for (capped at what's on file), the approval's date, the address. */
export function letterDefaults(x: LoLetter): { amount: string; goodThrough: string; address: string } {
  const cap = x.onFile ? Math.min(x.letter.askedCents, x.onFile.maxPriceCents) : x.letter.askedCents;
  return { amount: String(Math.round(cap / 100)), goodThrough: x.onFile?.goodThrough ?? "", address: x.letter.address ?? x.fileAddress ?? "" };
}

/** After the hold: the PDF on the loan, a message in the deal's thread, an email that a message is waiting. */
export async function sendLetter(actor: User, id: string, input: LetterInput, origin: string | null, now = new Date(), send?: Sender, box: FileBox = realBox()): Promise<{ ok: true; agentName: string; form: FormDoc } | { ok: false; error: string }> {
  if (!portalOn()) return { ok: false, error: E.off };
  const x = await letterForLo(actor, id, now);
  if (!x) return { ok: false, error: LE.none };
  if (x.letter.status !== "waiting") return { ok: false, error: LE.answered };
  if (!x.partner || x.partner.status !== "active") return { ok: false, error: LE.share };
  const plan = await planLetter(actor, x, input, now);
  if (!plan.ok) return plan;
  if ((await formStore().list(x.letter.ownerUserId, x.letter.loanId)).length >= MAX_PER_LOAN) return { ok: false, error: LE.many };
  // Once per request, even with two taps at once.
  if ((await incr(`pp:letter:send:${id}`, 300)) > 1) return { ok: false, error: LE.answered };
  const facts = await factsFor(actor, x.letter.loanId, now);
  if (!facts) return { ok: false, error: LE.file };
  const bytes = await makeLetterPdf({ name: facts.loName, nmls: facts.loNmls, company: facts.companyName, companyNmls: facts.companyNmls, address: facts.companyAddress, phone: facts.loPhone, email: facts.loEmail }, plan.title, plan.body, now);
  const name = `Pre-approval letter - ${facts.borrowerLast || facts.borrowerName || x.loan!.externalId} - ${plan.goodThrough}`.replace(/[\\/:*?"<>|\r\n]+/g, " ").slice(0, 90);
  const form = await saveFormDoc(actor, { ownerUserId: x.letter.ownerUserId, loanId: x.letter.loanId, name, kind: "borrower_letter", source: "letter", fields: [], fromId: null }, bytes, now, box);
  const at = now.toISOString();
  const store = partnerStore();
  const latest = (await store.letter(id))!;
  await store.putLetter({ ...latest, status: "sent", formId: form.id, sentCents: plan.amountCents, goodThrough: plan.goodThrough, sentAddress: plan.address, sentAt: at, sentBy: actor.email });
  const m: PortalMessage = { id: rid("ppm"), partnerId: x.partner.id, loanId: x.letter.loanId, from: "lo", by: actor.email, body: L.sentMessage(x.deal!.name), at, readAt: null, letterId: id };
  await store.putMessage(m);
  await accountStore().audit({ at, actor: actor.email, action: "partner.letter_sent", detail: { letterId: id, loanId: x.letter.loanId, partnerId: x.partner.id, formId: form.id, amountCents: plan.amountCents, goodThrough: plan.goodThrough, by: actor.email } });
  await tellAgent(actor, x.partner, x.letter.loanId, x.deal!.name, firstOf(actor.name), origin, now, send).catch(() => null);
  return { ok: true, agentName: x.agentName, form };
}

/** "Answer without a letter": a fixed line in the thread; the loan officer follows up themselves. */
export async function closeLetter(actor: User, id: string, origin: string | null, now = new Date(), send?: Sender): Promise<{ ok: true; agentName: string } | { ok: false; error: string }> {
  const x = await letterForLo(actor, id, now);
  if (!x || !x.mayAct) return { ok: false, error: LE.none };
  if (x.letter.status !== "waiting") return { ok: false, error: LE.answered };
  if ((await incr(`pp:letter:send:${id}`, 300)) > 1) return { ok: false, error: LE.answered };
  const at = now.toISOString();
  const store = partnerStore();
  await store.putLetter({ ...(await store.letter(id))!, status: "closed", closedAt: at });
  // The line goes in only while the deal is still shared (otherwise the agent can't see the thread anyway).
  if (x.partner && x.deal) {
    await store.putMessage({ id: rid("ppm"), partnerId: x.partner.id, loanId: x.letter.loanId, from: "lo", by: actor.email, body: L.closedMessage(x.deal.name), at, readAt: null, letterId: id });
    await tellAgent(actor, x.partner, x.letter.loanId, x.deal.name, firstOf(actor.name), origin, now, send).catch(() => null);
  }
  await accountStore().audit({ at, actor: actor.email, action: "partner.letter_closed", detail: { letterId: id, loanId: x.letter.loanId, partnerId: x.letter.partnerId } });
  return { ok: true, agentName: x.agentName };
}
