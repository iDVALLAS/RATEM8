/**
 * lib/partners/comarketing.ts — D111: co-marketing, done fairly. SERVER-ONLY.
 *
 * A loan officer plans a shared piece with one agent (an open house flyer, a buyer class, a neighborhood mailer, a
 * joint post or email, an event table). Each side pays its fair share by how much of the piece is theirs: 50/50 by
 * default, another split only with a reason about the piece itself (owner decision §7.4). The split never reads how
 * many buyers or loans the piece brings: `splitOf` and `fairShare` have no place for one, and `coMarketingIssue`
 * refuses a reason that names them, the listing's own marketing on a shared line, and anything of value for the agent.
 *
 * Flow: the loan officer starts a plan from an idea (words from the D38 open house kit or the kind's own words, every
 * line checked by the template rules), saves edits, and sends it to the agent to agree (preview + hold; an email
 * through the gate says a plan is waiting, with no numbers). The agent agrees to the exact terms they were shown (the
 * terms' fingerprint is bound to their button) or says not this one. On agreement the loan officer's share becomes a
 * DRAFT in their Expenses (D37, `source: "partner"`), never posted on its own. Any change after it was sent puts it
 * back to a draft and takes the draft expense out; the agent must agree again. `log` is the agreement record.
 * Assistants can read plans but never start, change or send one.
 *
 * Audit: `partner.comarketing_*` with ids and sums only, never the words.
 */
import { createHash, randomBytes } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { contactStore } from "@/lib/contacts/store";
import { incr } from "@/lib/m8/kv";
import { CONFIG } from "@/lib/config";
import { sendEmail, type ResendMsg } from "@/lib/messaging/email";
import { checkTemplate } from "@/lib/templates/service";
import { fill, LIBRARY, variablesOf } from "@/lib/templates/library";
import { myValues } from "@/lib/templates/service";
import { cardSignoff } from "@/lib/cards/service";
import { expenseStore, type Entry } from "@/lib/expenses/store";
import { PIECE_WORDS, PP_MARKETING as M } from "@/lib/content/partner-portal";
import { COMARKETING_KINDS, partnerStore, type CoMarketing, type CoMarketingKind, type CostLine, type Partner, type PartnerUser, type PaidBy } from "./store";
import { partnerBook } from "./invite";
import { portalMail, type PortalMailer } from "./auth";
import { GENERAL, postAgentMessage } from "./messages";
import { coMarketingIssue, PLAN_LIMITS, splitOf, type PlanIssue, type PlanTerms } from "./respa";
import { portalOn } from "./switch";
import type { Workspace } from "./service";
import { longDay, pacificDay } from "./letter-words";

type Sender = (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }>;
const E = M.errors;
const rid = (p: string) => `${p}_${randomBytes(9).toString("base64url")}`;
const base = (origin: string | null) => (origin || process.env.PORTAL_BASE_URL?.trim() || CONFIG.siteUrl).replace(/\/$/, "");
const firstOf = (s: string | null | undefined) => (s || "").trim().split(/\s+/)[0] ?? "";
const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max + 1);

/** Plans a loan officer can start per day. */
export const STARTS_PER_DAY = 20;

/** The Expenses lead source for each kind (D83 `sourceKey` form), so the spend joins the scorecard by what it was. */
export const KIND_SOURCE: Record<CoMarketingKind, string> = {
  open_house: "open-houses",
  class: "buyer-classes",
  mailer: "neighborhood-mailers",
  social_post: "social-posts",
  email: "joint-emails",
  event: "community-events",
};

/** The fields a piece's words may use. */
export const PIECE_FIELDS = new Set(["address", "area", "date", "time", "agentName", "agentFirst", "myName", "myFirst", "first"]);

/** "$1,234" or "$1,234.50". */
export const dollars = (cents: number) => {
  const c = Math.max(0, Math.round(cents));
  return `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

/** The words a kind starts from: the D38 kit's flyer or post without its own sign-off lines (the piece adds both), else the kind's words. */
export function startWords(kind: CoMarketingKind): string {
  const fromKit = kind === "open_house" ? LIBRARY.find((t) => t.id === "oh-flyer") : kind === "social_post" ? LIBRARY.find((t) => t.id === "so-open-house") : null;
  const raw = fromKit ? fromKit.body : PIECE_WORDS[kind] ?? "";
  return raw
    .split("\n")
    .filter((l) => !/NMLS|Equal Housing/i.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Why the words can't be used, or null: only known fields, and every paragraph passes the template rules. */
export function wordsIssue(words: string): string | null {
  const unknown = variablesOf(words).filter((v) => !PIECE_FIELDS.has(v));
  if (unknown.length) return `{${unknown[0]}} isn't a field a piece can use`;
  if (!words.trim()) return null;
  const c = checkTemplate(words);
  return c.ok ? null : c.reason;
}

/** The terms the agent agrees to, as one fingerprint. Any change to any of them is a new fingerprint. */
export function termsOf(x: PlanTerms): string {
  const canon = JSON.stringify([x.kind, x.title, x.date, x.time, x.place, x.audience, x.lines.map((l) => [l.label, l.cents, l.whose]), x.loPct, x.basis, x.paidBy, x.words]);
  return createHash("sha256").update(canon).digest("hex").slice(0, 16);
}

/** The words people read for an issue code. */
export function issueText(i: PlanIssue): string {
  switch (i.code) {
    case "agentOnly":
      return E.agentOnly(i.label ?? "");
    case "value":
      return E.value(i.label ?? "");
    case "field":
      return i.field === "words" ? E.words(i.why ?? "") : E.field(fieldLabel(i.field, i.label), i.why ?? "");
    case "wordsLong":
      return E.wordsLong;
    default:
      return (E as Record<string, unknown>)[i.code] as string;
  }
}

function fieldLabel(field: PlanIssue["field"], label?: string): string {
  if (field === "lines") return `"${label ?? ""}"`;
  return { kind: M.ideasHeading, title: M.fTitle, date: M.fDate, time: M.fTime, place: M.fPlace, audience: M.fAudience, loPct: M.fPct, basis: M.fBasis, paidBy: M.fPaidBy, words: M.wordsHeading, lines: M.costsHeading }[field];
}

/** The whole plan's first problem in words (the pure checks, then the words' template rules), or null. */
export function planIssue(x: PlanTerms): string | null {
  const i = coMarketingIssue(x);
  if (i) return issueText(i);
  const w = wordsIssue(x.words);
  return w ? E.words(w) : null;
}

// ---- reading a plan ----

async function agentOf(p: Partner): Promise<{ name: string; first: string; brokerage: string | null; license: string | null; user: PartnerUser | null }> {
  const u = p.partnerUserId ? await partnerStore().user(p.partnerUserId) : null;
  const c = await contactStore().get(p.agentContactId);
  const name = u?.name || [c?.firstName, c?.lastName].filter(Boolean).join(" ") || "The agent";
  const license = u && (u.licenseState || u.licenseNo) ? `License ${[u.licenseState, u.licenseNo].filter(Boolean).join(" ")}` : null;
  return { name, first: firstOf(name), brokerage: u?.brokerage ?? c?.agent?.brokerage ?? null, license, user: u };
}

/** The piece as people see it: the words with the fields filled in, then both sign-offs. */
export async function pieceText(x: CoMarketing, lo: User, p: Partner): Promise<{ words: string; loSignoff: string; agentSignoff: string }> {
  const a = await agentOf(p);
  const values: Record<string, string> = {
    ...myValues(lo),
    agentName: a.name,
    agentFirst: a.first,
    address: x.place ?? "",
    area: x.place ?? "",
    date: x.date ? longDay(x.date) : "",
    time: x.time ?? "",
    first: "{first}",
  };
  return {
    words: fill(x.words, values),
    loSignoff: cardSignoff(lo),
    agentSignoff: [a.name, [a.brokerage, a.license].filter(Boolean).join(" · ")].filter(Boolean).join("\n"),
  };
}

export type LoPiece = { piece: CoMarketing; partner: Partner; agentName: string; agentFirst: string; lo: User; mayAct: boolean };

async function inBook(actor: User, id: string): Promise<{ book: string; x: CoMarketing; p: Partner } | null> {
  const book = partnerBook(actor);
  if (!book) return null;
  const x = await partnerStore().piece(id);
  if (!x || x.ownerUserId !== book) return null;
  const p = await partnerStore().partner(x.partnerId);
  return p && p.ownerUserId === book ? { book, x, p } : null;
}

const loOf = async (actor: User, book: string) => (book === actor.id ? actor : ((await accountStore().userById(book)) ?? actor));

/** A loan officer's plan, for its page. */
export async function pieceForLo(actor: User, id: string): Promise<LoPiece | null> {
  const hit = await inBook(actor, id);
  if (!hit) return null;
  const a = await agentOf(hit.p);
  return { piece: hit.x, partner: hit.p, agentName: a.name, agentFirst: a.first, lo: await loOf(actor, hit.book), mayAct: actor.id === hit.book && actor.role !== "assistant" };
}

/** Every plan with one agent, newest first. */
export async function piecesFor(actor: User, partnerId: string): Promise<CoMarketing[]> {
  const book = partnerBook(actor);
  if (!book) return [];
  return (await partnerStore().piecesOf(partnerId)).filter((x) => x.ownerUserId === book).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// ---- the loan officer's side ----

const mayAct = (actor: User, p: Partner) => actor.role !== "assistant" && p.ownerUserId === actor.id;

/** Starts a plan from an idea: the kind's cost lines and words, 50/50, each side paying its own share. */
export async function startPiece(actor: User, partnerId: string, kind: string, now = new Date()): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!portalOn()) return { ok: false, error: E.state };
  if (!(COMARKETING_KINDS as readonly string[]).includes(kind)) return { ok: false, error: E.kind };
  const p = await partnerStore().partner(partnerId);
  if (!p || !mayAct(actor, p)) return { ok: false, error: actor.role === "assistant" ? M.assistant : E.none };
  if (p.status === "removed") return { ok: false, error: E.state };
  if ((await incr(`pp:cm:start:${actor.id}:${pacificDay(now)}`, 90_000)) > STARTS_PER_DAY) return { ok: false, error: E.many };
  const k = kind as CoMarketingKind;
  const at = now.toISOString();
  const a = await agentOf(p);
  const x: CoMarketing = {
    id: rid("ppc"),
    partnerId: p.id,
    ownerUserId: p.ownerUserId,
    kind: k,
    title: `${M.kinds[k].label} with ${a.first || "the agent"}`.slice(0, PLAN_LIMITS.title),
    date: null,
    time: null,
    place: null,
    audience: null,
    lines: (M.starts[k] ?? []).map(([label, cents, whose]) => ({ label, cents, whose })),
    loPct: 50,
    basis: null,
    paidBy: "each",
    words: startWords(k),
    status: "draft",
    terms: null,
    proposedAt: null,
    agreedAt: null,
    agreedBy: null,
    expenseId: null,
    settledAt: null,
    createdAt: at,
    createdBy: actor.email,
    updatedAt: at,
    log: [{ at, what: "created", by: actor.email }],
  };
  await partnerStore().putPiece(x);
  await accountStore().audit({ at, actor: actor.email, action: "partner.comarketing_start", detail: { pieceId: x.id, partnerId: p.id, kind: k } });
  return { ok: true, id: x.id };
}

export type PieceInput = Record<string, unknown>;

const moneyCents = (raw: unknown): number | null => {
  const s = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100);
};

/** Reads the form: blank cost lines drop out; anything unreadable becomes a value the checks refuse. */
export function readInput(input: PieceInput): Omit<PlanTerms, "kind"> {
  const lines: CostLine[] = [];
  for (let i = 0; i < 12; i++) {
    const label = oneLine(input[`label${i}`], 60);
    const cents = moneyCents(input[`amount${i}`]);
    if (!label && cents === null) continue;
    const whose = String(input[`whose${i}`] ?? "shared");
    lines.push({ label, cents: cents ?? 0, whose: (["shared", "lo", "agent"].includes(whose) ? whose : "bad") as CostLine["whose"] });
  }
  const opt = (k: string, max: number) => oneLine(input[k], max) || null;
  const pctRaw = String(input.loPct ?? "50").trim();
  return {
    title: oneLine(input.title, PLAN_LIMITS.title),
    date: opt("date", 10),
    time: opt("time", PLAN_LIMITS.time),
    place: opt("place", PLAN_LIMITS.place),
    audience: opt("audience", PLAN_LIMITS.audience),
    lines,
    loPct: /^\d{1,3}$/.test(pctRaw) ? Number(pctRaw) : NaN,
    basis: opt("basis", PLAN_LIMITS.basis),
    paidBy: String(input.paidBy ?? "each") as PaidBy,
    words: String(input.words ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, PLAN_LIMITS.words + 1),
  };
}

async function dropDraftExpense(x: CoMarketing): Promise<void> {
  if (!x.expenseId) return;
  const e = await expenseStore().get(x.ownerUserId, x.expenseId);
  if (e && e.status === "draft") await expenseStore().remove(x.ownerUserId, x.expenseId);
}

/** Saves the loan officer's changes. A plan already sent (or agreed) goes back to a draft: the agent agrees again. */
export async function savePiece(actor: User, id: string, input: PieceInput, now = new Date()): Promise<{ ok: true; reset: boolean } | { ok: false; error: string }> {
  const hit = await inBook(actor, id);
  if (!hit || !mayAct(actor, hit.p)) return { ok: false, error: actor.role === "assistant" ? M.assistant : E.none };
  const x = hit.x;
  if (x.status === "cancelled" || x.status === "done") return { ok: false, error: E.state };
  const next = { kind: x.kind, ...readInput(input) };
  const why = planIssue(next);
  if (why) return { ok: false, error: why };
  if (termsOf(next) === termsOf(x)) return { ok: true, reset: false };
  const at = now.toISOString();
  const reset = x.status === "proposed" || x.status === "agreed";
  if (reset) await dropDraftExpense(x);
  const saved: CoMarketing = {
    ...x,
    ...next,
    status: "draft",
    terms: null,
    agreedAt: reset ? null : x.agreedAt,
    agreedBy: reset ? null : x.agreedBy,
    expenseId: reset ? null : x.expenseId,
    settledAt: reset ? null : x.settledAt,
    updatedAt: at,
    log: [...x.log, { at, what: reset ? "reset" : "saved", by: actor.email }].slice(-60),
  };
  await partnerStore().putPiece(saved);
  return { ok: true, reset };
}

export type ProposeOutcome = { ok: true; emailed: boolean; why: string | null; first: string } | { ok: false; error: string };

/** Sends the plan to the agent to agree. The email says one is waiting (no numbers) and goes through the gate. */
export async function proposePiece(actor: User, id: string, origin: string | null, now = new Date(), send?: Sender): Promise<ProposeOutcome> {
  if (!portalOn()) return { ok: false, error: E.state };
  const hit = await inBook(actor, id);
  if (!hit || !mayAct(actor, hit.p)) return { ok: false, error: actor.role === "assistant" ? M.assistant : E.none };
  const { x, p } = hit;
  if (x.status !== "draft" && x.status !== "declined") return { ok: false, error: E.state };
  if (p.status !== "active") return { ok: false, error: E.state };
  const why = planIssue(x);
  if (why) return { ok: false, error: why };
  if ((await incr(`pp:cm:propose:${id}:${x.updatedAt}:${x.log.length}`, 300)) > 1) return { ok: false, error: E.state };
  const at = now.toISOString();
  await partnerStore().putPiece({ ...x, status: "proposed", terms: termsOf(x), proposedAt: at, updatedAt: at, log: [...x.log, { at, what: "proposed", by: actor.email }].slice(-60) });
  const s = splitOf(x);
  await accountStore().audit({ at, actor: actor.email, action: "partner.comarketing_proposed", detail: { pieceId: x.id, partnerId: p.id, totalCents: s.totalCents, loCents: s.loCents, agentCents: s.agentCents, loPct: x.loPct } });
  const a = await agentOf(p);
  const link = `${base(origin)}/partner/marketing/${encodeURIComponent(x.id)}`;
  const r = await sendEmail(actor, p.agentContactId, M.notice.subject, M.notice.body(a.first), "service", now, send, { origin: "human", after: { text: M.notice.after(link), note: M.notice.logNote } }).catch(() => ({ ok: false as const, error: "the email couldn't go" }));
  return { ok: true, emailed: r.ok, why: r.ok ? null : "error" in r ? r.error : null, first: a.first };
}

/** Cancels a plan. It stays in the record; a draft expense for it is taken out. */
export async function cancelPiece(actor: User, id: string, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const hit = await inBook(actor, id);
  if (!hit || !mayAct(actor, hit.p)) return { ok: false, error: actor.role === "assistant" ? M.assistant : E.none };
  const { x } = hit;
  if (x.status === "cancelled" || x.status === "done") return { ok: false, error: E.state };
  await dropDraftExpense(x);
  const at = now.toISOString();
  await partnerStore().putPiece({ ...x, status: "cancelled", expenseId: x.expenseId && (await expenseStore().get(x.ownerUserId, x.expenseId)) ? x.expenseId : null, updatedAt: at, log: [...x.log, { at, what: "cancelled", by: actor.email }].slice(-60) });
  await accountStore().audit({ at, actor: actor.email, action: "partner.comarketing_cancelled", detail: { pieceId: x.id, partnerId: x.partnerId } });
  return { ok: true };
}

/** Marks an agreed plan done. */
export async function finishPiece(actor: User, id: string, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const hit = await inBook(actor, id);
  if (!hit || !mayAct(actor, hit.p)) return { ok: false, error: actor.role === "assistant" ? M.assistant : E.none };
  const { x } = hit;
  if (x.status !== "agreed") return { ok: false, error: E.state };
  const at = now.toISOString();
  await partnerStore().putPiece({ ...x, status: "done", updatedAt: at, log: [...x.log, { at, what: "done", by: actor.email }].slice(-60) });
  await accountStore().audit({ at, actor: actor.email, action: "partner.comarketing_done", detail: { pieceId: x.id, partnerId: x.partnerId } });
  return { ok: true };
}

/** Records that whoever paid the vendor first was paid back the other side's share. */
export async function settlePiece(actor: User, id: string, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const hit = await inBook(actor, id);
  if (!hit || !mayAct(actor, hit.p)) return { ok: false, error: actor.role === "assistant" ? M.assistant : E.none };
  const { x } = hit;
  if ((x.status !== "agreed" && x.status !== "done") || x.paidBy === "each" || x.settledAt) return { ok: false, error: E.state };
  const at = now.toISOString();
  await partnerStore().putPiece({ ...x, settledAt: at, updatedAt: at, log: [...x.log, { at, what: "settled", by: actor.email }].slice(-60) });
  const s = splitOf(x);
  await accountStore().audit({ at, actor: actor.email, action: "partner.comarketing_settled", detail: { pieceId: x.id, partnerId: x.partnerId, cents: x.paidBy === "lo_first" ? s.agentCents : s.loCents } });
  return { ok: true };
}

/** Every plan in a book (Download everything, counts). */
export async function piecesInBook(actor: User): Promise<CoMarketing[]> {
  const book = partnerBook(actor);
  return book ? (await partnerStore().piecesInBook(book)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
}

// ---- the agent's side ----

/** The agent sees a plan once it was sent to them (never a draft the loan officer is still working on). */
const shownToAgent = (x: CoMarketing) => x.status !== "draft" && !!x.proposedAt;

async function agentPiece(user: PartnerUser, ws: Workspace, id: string): Promise<{ p: Partner; x: CoMarketing } | null> {
  const p = await partnerStore().partner(ws.partner.id);
  if (!p || p.partnerUserId !== user.id || p.status !== "active") return null;
  const x = await partnerStore().piece(id);
  return x && x.partnerId === p.id && x.ownerUserId === p.ownerUserId && shownToAgent(x) ? { p, x } : null;
}

/** The agent's plans with this loan officer, newest first. */
export async function piecesForAgent(p: Partner): Promise<CoMarketing[]> {
  return (await partnerStore().piecesOf(p.id)).filter((x) => x.ownerUserId === p.ownerUserId && shownToAgent(x)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** One plan for the agent's page, with the piece's words. */
export async function pieceForAgent(user: PartnerUser, ws: Workspace, id: string): Promise<{ piece: CoMarketing; text: Awaited<ReturnType<typeof pieceText>> } | null> {
  const hit = await agentPiece(user, ws, id);
  return hit ? { piece: hit.x, text: await pieceText(hit.x, ws.lo, hit.p) } : null;
}

/**
 * The agent agrees to exactly the terms they were shown (`terms` is bound to their button). The loan officer's share
 * becomes a draft in their Expenses, and they're told by email.
 */
export async function agreePiece(user: PartnerUser, ws: Workspace, id: string, terms: string, origin: string | null, now = new Date(), notify: PortalMailer = portalMail): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!portalOn()) return { ok: false, error: E.state };
  const hit = await agentPiece(user, ws, id);
  if (!hit) return { ok: false, error: E.none };
  const { p, x } = hit;
  if (x.status !== "proposed") return { ok: false, error: E.state };
  if (!x.terms || terms !== x.terms || termsOf(x) !== x.terms) return { ok: false, error: E.changed };
  if (coMarketingIssue(x)) return { ok: false, error: E.state };
  if ((await incr(`pp:cm:answer:${id}:${x.updatedAt}:${x.log.length}`, 300)) > 1) return { ok: false, error: E.state };
  const at = now.toISOString();
  const s = splitOf(x);
  const a = await agentOf(p);
  let expenseId: string | null = null;
  if (s.loCents > 0) {
    const today = pacificDay(now);
    expenseId = `x_pp${createHash("sha256").update(`${x.id}\n${x.terms}`).digest("base64url").slice(0, 16)}`;
    const entry: Entry = {
      id: expenseId,
      ownerUserId: x.ownerUserId,
      kind: "expense",
      date: x.date && x.date <= today ? x.date : today,
      amountCents: s.loCents,
      miles: null,
      vendor: M.expenseVendor(a.name),
      category: "advertising",
      businessPct: 100,
      purpose: M.expensePurpose(x.title, x.loPct),
      recipient: null,
      receiptId: null,
      source: "partner",
      leadSource: KIND_SOURCE[x.kind],
      status: "draft",
      createdAt: at,
      updatedAt: at,
    };
    await expenseStore().put(entry);
  }
  const by = `partner:${user.id}`;
  const log = [...x.log, { at, what: "agreed", by }];
  if (expenseId) log.push({ at, what: "expense", by: "system" });
  await partnerStore().putPiece({ ...x, status: "agreed", agreedAt: at, agreedBy: by, expenseId, updatedAt: at, log: log.slice(-60) });
  await accountStore().audit({ at, actor: by, action: "partner.comarketing_agreed", detail: { pieceId: x.id, partnerId: p.id, terms: x.terms, totalCents: s.totalCents, loCents: s.loCents, agentCents: s.agentCents, loPct: x.loPct, expenseId } });
  await notify({ to: ws.lo.email, subject: M.notice.toLo.subject(user.name || a.name, true), text: M.notice.toLo.text(user.name || a.name, x.title, true, `${base(origin)}/mlo/partners/marketing/${encodeURIComponent(x.id)}`) }).catch(() => false);
  return { ok: true };
}

/** The agent says not this one. The loan officer is told and can change it and send it again. */
export async function declinePiece(user: PartnerUser, ws: Workspace, id: string, origin: string | null, now = new Date(), notify: PortalMailer = portalMail): Promise<{ ok: true } | { ok: false; error: string }> {
  const hit = await agentPiece(user, ws, id);
  if (!hit) return { ok: false, error: E.none };
  const { p, x } = hit;
  if (x.status !== "proposed") return { ok: false, error: E.state };
  if ((await incr(`pp:cm:answer:${id}:${x.updatedAt}:${x.log.length}`, 300)) > 1) return { ok: false, error: E.state };
  const at = now.toISOString();
  const by = `partner:${user.id}`;
  await partnerStore().putPiece({ ...x, status: "declined", updatedAt: at, log: [...x.log, { at, what: "declined", by }].slice(-60) });
  await accountStore().audit({ at, actor: by, action: "partner.comarketing_declined", detail: { pieceId: x.id, partnerId: p.id } });
  const a = await agentOf(p);
  await notify({ to: ws.lo.email, subject: M.notice.toLo.subject(user.name || a.name, false), text: M.notice.toLo.text(user.name || a.name, x.title, false, `${base(origin)}/mlo/partners/marketing/${encodeURIComponent(x.id)}`) }).catch(() => false);
  return { ok: true };
}

/** "Suggest it": a fixed line in the General thread; the loan officer starts the plan. */
export async function suggestPiece(user: PartnerUser, ws: Workspace, kind: string, origin: string | null, now = new Date(), send: PortalMailer = portalMail): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(COMARKETING_KINDS as readonly string[]).includes(kind)) return { ok: false, error: E.kind };
  return postAgentMessage(user, ws, GENERAL, M.suggestMessage(M.kinds[kind].label), origin, now, send);
}
