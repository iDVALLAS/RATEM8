/**
 * lib/profile/signature.ts — each person's email signature (D49, D99).
 * SERVER-ONLY. Neon table cc_signatures when DATABASE_URL is set, else
 * memory.
 *
 * The signature goes under every email sent from Command Center (the
 * contact page, the Concierge, campaigns, the Inbox, the LOA and forms),
 * above the compliance footer, which still carries the loan officer's NMLS
 * number, the company, its address, Equal Housing Opportunity and the stop
 * link. Texts keep their own short signature (lib/messaging/service.ts).
 *
 * D99: a signature is lines of text runs (bold, links), a layout and an
 * optional photo (lib/profile/sig-parse.ts). The editor sends that
 * structure, never HTML; the server checks every line, run and address
 * here and draws the HTML itself (lib/profile/sig-format.ts), escaping
 * every word. A D49 plain-text signature is read as the new kind on the way
 * out (migrate on read) and sends exactly the same plain text as before.
 * Saving keeps the one before it ("Use my old one" swaps them back).
 */
import { neon } from "@neondatabase/serverless";
import { z } from "zod";
import { databaseUrl } from "@/lib/m8/server";
import type { User } from "@/lib/accounts/store";
import { companyDetails } from "@/lib/accounts/company";
import { CONFIG, mloById } from "@/lib/config";
import { cleanHref, mergeRuns, SIG_LAYOUTS, type SigDoc, type SigLine } from "./sig-parse";
import { docFromPlainText, signatureHtml, signatureText } from "./sig-format";
import { sizeIssue, wordsIssue } from "./sig-rules";
import { newPhotoToken, photoPath, readPhotoDataUrl, sigPhotoStore, TOKEN_RE } from "./sig-photo";
import { composeEmail, type MailParts } from "@/lib/mail/compose";

/** D49's plain-text limits (the typed box). The rich signature's are in sig-parse.ts. */
export const SIG_MAX = 600;
export const SIG_LINES = 10;

type Version = { text: string; doc: SigDoc | null; updatedAt: string };
export type Signature = { userId: string; text: string; updatedAt: string; doc?: SigDoc | null; prev?: Version | null };

export interface SignatureStore {
  get(userId: string): Promise<Signature | null>;
  put(s: Signature): Promise<void>;
}
class MemorySignatureStore implements SignatureStore {
  private m = new Map<string, Signature>();
  async get(u: string) {
    const s = this.m.get(u);
    return s ? structuredClone(s) : null;
  }
  async put(s: Signature) {
    this.m.set(s.userId, structuredClone(s));
  }
}
type Q = (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
const parseJson = <T,>(v: unknown): T | null => {
  if (typeof v !== "string" || !v) return null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
class NeonSignatureStore implements SignatureStore {
  private ready: Promise<unknown> | null = null;
  constructor(private q: Q) {}
  private init() {
    return (this.ready ??= this.q(`CREATE TABLE IF NOT EXISTS cc_signatures (user_id text PRIMARY KEY, text text NOT NULL, updated_at text NOT NULL)`)
      // D99: the structured signature and the one before it.
      .then(() => this.q(`ALTER TABLE cc_signatures ADD COLUMN IF NOT EXISTS doc text, ADD COLUMN IF NOT EXISTS prev text`))
      .catch((e) => {
        this.ready = null;
        throw e;
      }));
  }
  async get(u: string) {
    await this.init();
    const r = await this.q(`SELECT user_id, text, updated_at, doc, prev FROM cc_signatures WHERE user_id = $1`, [u]);
    const x = r[0];
    return x ? { userId: String(x.user_id), text: String(x.text), updatedAt: String(x.updated_at), doc: parseJson<SigDoc>(x.doc), prev: parseJson<Version>(x.prev) } : null;
  }
  async put(s: Signature) {
    await this.init();
    await this.q(
      `INSERT INTO cc_signatures (user_id, text, updated_at, doc, prev) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id) DO UPDATE SET text = EXCLUDED.text, updated_at = EXCLUDED.updated_at, doc = EXCLUDED.doc, prev = EXCLUDED.prev`,
      [s.userId, s.text, s.updatedAt, s.doc ? JSON.stringify(s.doc) : null, s.prev ? JSON.stringify(s.prev) : null],
    );
  }
}
let override: SignatureStore | null = null;
let neonStore: NeonSignatureStore | null = null;
const g = globalThis as unknown as { __lm8SigMemory?: MemorySignatureStore };
const memory = (g.__lm8SigMemory ??= new MemorySignatureStore());
export const setSignatureStoreForTests = (s: SignatureStore | null) => void (override = s);
export const newMemorySignatureStore = (): SignatureStore => new MemorySignatureStore();
export function signatureStore(): SignatureStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonSignatureStore((t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>);
  }
  return neonStore;
}

/** D49: tidies a plain-text signature and says whether it can go under every email. An empty one turns it off. */
export function checkSignature(raw: string): { ok: true; text: string } | { ok: false; reason: string } {
  const text = String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/g, "").replace(/\t/g, " "))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return { ok: true, text: "" };
  if (text.length > SIG_MAX) return { ok: false, reason: `Keep it under ${SIG_MAX} characters.` };
  if (text.split("\n").length > SIG_LINES) return { ok: false, reason: `Keep it to ${SIG_LINES} lines or fewer.` };
  const w = wordsIssue(text);
  if (w) return { ok: false, reason: w.startsWith("Take out the <") ? "Signatures are plain text. Take out the < and > characters (no HTML)." : w };
  return { ok: true, text };
}

// ------------------------------------------------------------ D99: the structure

const RunZ = z.object({ t: z.string().max(400), href: z.string().max(700).optional(), b: z.literal(true).optional() }).strict();
const DraftZ = z
  .object({
    lines: z.array(z.array(RunZ).max(40)).max(60),
    layout: z.enum(SIG_LAYOUTS as [SigDoc["layout"], ...SigDoc["layout"][]]),
    shape: z.enum(["round", "square"]),
    tidy: z.boolean().optional(),
  })
  .strict();

/** What the editor sends with Save. */
export type SignatureDraft = z.infer<typeof DraftZ>;

/** One line, checked: plain characters only, every address exactly as cleanHref returns it. */
function cleanLine(l: SigLine): { ok: true; line: SigLine } | { ok: false; reason: string } {
  const out: SigLine = [];
  for (const r of l) {
    const t = r.t.replace(/[\t\n\r]+/g, " ").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
    // D99.1: a link with no words to click (a space or an icon in Outlook) keeps its space and loses the link, rather than blocking Save.
    if (!r.href || !t.replace(/[\s\u00a0]/g, "")) {
      out.push({ t, ...(r.b ? { b: true as const } : {}) });
      continue;
    }
    const c = cleanHref(r.href);
    if (c.status === "http") return { ok: false, reason: "Links need to start with https://" };
    if (c.status !== "ok") return { ok: false, reason: `"${t.slice(0, 40)}" isn't a web, email or phone address Command Center can link to. Edit it or remove the link.` };
    out.push({ t, href: c.href, ...(r.b ? { b: true as const } : {}) });
  }
  return { ok: true, line: mergeRuns(out) };
}

/** Checks the editor's lines on the server, the same rules as the editor shows. */
export function checkSignatureLines(raw: unknown): { ok: true; lines: SigLine[] } | { ok: false; reason: string } {
  const p = z.array(z.array(RunZ).max(40)).max(60).safeParse(raw);
  if (!p.success) return { ok: false, reason: "Command Center couldn't read that signature. Paste it again." };
  const lines: SigLine[] = [];
  for (const l of p.data as SigLine[]) {
    const c = cleanLine(l);
    if (!c.ok) return c;
    lines.push(c.line);
  }
  // At most one empty line in a row, none at the ends.
  const settled: SigLine[] = [];
  for (const l of lines) {
    const empty = !l.some((r) => r.t.replace(/[\s\xa0]/g, ""));
    if (empty && (!settled.length || !settled[settled.length - 1].length)) continue;
    settled.push(empty ? [] : l);
  }
  while (settled.length && !settled[settled.length - 1].length) settled.pop();
  const size = sizeIssue(settled);
  if (size) return { ok: false, reason: size };
  // The words people read (addresses were checked above; a long number in a web address isn't an account number).
  const w = wordsIssue(settled.map((l) => l.map((r) => r.t).join("")).join("\n"));
  if (w) return { ok: false, reason: w };
  return { ok: true, lines: settled };
}

/** The saved signature as the new kind: a D49 text one is read into lines (migrate on read). */
export function docOf(s: Pick<Signature, "text" | "doc"> | null): SigDoc | null {
  if (!s) return null;
  if (s.doc && s.doc.v === 2 && Array.isArray(s.doc.lines)) return s.doc;
  return s.text.trim() ? docFromPlainText(s.text) : null;
}

const phone = (p?: string) => {
  const d = (p ?? "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : "";
};

/** A starting signature from their record. Nothing invented: only what's on file. */
export function suggestSignature(user: User): string {
  const m = mloById(user.mloId);
  const co = companyDetails(m);
  const lines = [
    m?.name ?? user.name,
    m ? "Mortgage Loan Officer" : "",
    m ? co.short : "",
    phone(m?.phone),
    user.email,
    m && /^https:\/\//.test(m.calendly) ? `Book a time: ${m.calendly}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

/** The photo on file for them in Command Center (their headshot under /team/), if any. */
export function ccPhotoFor(user: Pick<User, "mloId">): string | null {
  const p = mloById(user.mloId)?.photo ?? "";
  return /^\/team\/[a-z0-9-]+\.(webp|png|jpg)$/.test(p) ? p : null;
}

/** The plain-text signature (what D49 callers and the export read). */
export async function signatureFor(user: Pick<User, "id">): Promise<string> {
  return (await signatureStore().get(user.id))?.text ?? "";
}

/** The site address photos are served from in email. */
const siteBase = () => CONFIG.siteUrl.replace(/\/$/, "");

export type SignatureBlock = { text: string; html: string };

/** The signature for an email: the plain-text part and the HTML part. Null when there's none. */
export async function signatureBlock(user: Pick<User, "id">): Promise<SignatureBlock | null> {
  const s = await signatureStore().get(user.id);
  const doc = docOf(s ?? null);
  if (!s || !doc || !s.text.trim()) return null;
  return { text: s.text, html: signatureHtml(doc, { photoSrc: doc.photo ? `${siteBase()}${photoPath(doc.photo)}` : null }) };
}

/**
 * An email to someone on the deal (escrow, title; the LOA and forms): the message and the
 * signature, as text and HTML. No compliance footer here, the same as before D99.
 */
export async function withSignature(user: Pick<User, "id">, body: string): Promise<MailParts> {
  return composeEmail(body, await signatureBlock(user).catch(() => null), null);
}

/** What the editor opens with: the saved signature (migrated), the old one, and when each was saved. */
export async function signatureForEditor(user: Pick<User, "id">): Promise<{ doc: SigDoc | null; updatedAt: string | null; prev: { doc: SigDoc | null; updatedAt: string } | null }> {
  const s = await signatureStore().get(user.id);
  return { doc: docOf(s ?? null), updatedAt: s?.updatedAt ?? null, prev: s?.prev ? { doc: docOf(s.prev), updatedAt: s.prev.updatedAt } : null };
}

/** Drops every photo of theirs that neither the signature nor the kept old one uses. */
async function prunePhotos(userId: string, keep: (string | undefined)[]): Promise<void> {
  const store = sigPhotoStore();
  const want = new Set(keep.filter(Boolean));
  for (const t of await store.forUser(userId).catch(() => [] as string[])) if (!want.has(t)) await store.remove(t).catch(() => undefined);
}

type SaveResult = { ok: true; text: string } | { ok: false; error: string };

/** D49: save (or clear) a plain-text signature. Kept for the typed path and old callers. */
export async function saveSignature(user: User, raw: string, now = new Date()): Promise<SaveResult> {
  if (user.status !== "active") return { ok: false, error: "Your account is turned off." };
  const c = checkSignature(raw);
  if (!c.ok) return { ok: false, error: c.reason };
  const old = await signatureStore().get(user.id);
  const prev = old && old.text.trim() ? { text: old.text, doc: old.doc ?? null, updatedAt: old.updatedAt } : (old?.prev ?? null);
  await signatureStore().put({ userId: user.id, text: c.text, doc: null, updatedAt: now.toISOString(), prev });
  await prunePhotos(user.id, [prev?.doc?.photo?.token]);
  return { ok: true, text: c.text };
}

/**
 * D99: save the structured signature. `photo` is "keep" (the one on the
 * signature now), "none", or a data: URL of a new, already-shrunk picture.
 * An empty signature turns it off. The one it replaces is kept.
 */
export async function saveRichSignature(user: User, draft: unknown, photo: string, now = new Date()): Promise<SaveResult> {
  if (user.status !== "active") return { ok: false, error: "Your account is turned off." };
  const d = DraftZ.safeParse(draft);
  if (!d.success) return { ok: false, error: "Command Center couldn't read that signature. Paste it again." };
  const lines = checkSignatureLines(d.data.lines);
  if (!lines.ok) return { ok: false, error: lines.reason };
  const old = await signatureStore().get(user.id);
  const oldDoc = docOf(old ?? null);
  let pic: SigDoc["photo"] = null;
  if (photo === "keep") {
    const cur = oldDoc?.photo;
    pic = cur && TOKEN_RE.test(cur.token) ? { ...cur, shape: d.data.shape } : null;
  } else if (photo && photo !== "none") {
    const p = readPhotoDataUrl(photo);
    if (!p.ok) return { ok: false, error: "That photo couldn't be used. Choose it again (a JPEG or PNG)." };
    const token = newPhotoToken();
    await sigPhotoStore().put({ token, userId: user.id, type: p.type, data: p.data, w: p.w, h: p.h, createdAt: now.toISOString() });
    pic = { token, type: p.type, shape: d.data.shape, w: p.w, h: p.h };
  }
  const doc: SigDoc = { v: 2, lines: lines.lines, layout: d.data.layout, photo: lines.lines.length ? pic : null, ...(d.data.tidy ? { tidy: true } : {}) };
  const text = signatureText(doc);
  const prev = old && old.text.trim() ? { text: old.text, doc: old.doc ?? null, updatedAt: old.updatedAt } : (old?.prev ?? null);
  await signatureStore().put({ userId: user.id, text, doc: text ? doc : null, updatedAt: now.toISOString(), prev });
  await prunePhotos(user.id, [doc.photo?.token, prev?.doc?.photo?.token]);
  return { ok: true, text };
}

/** "Use my old one": the kept signature comes back, and the one it replaces is kept in turn. */
export async function restoreSignature(user: User, now = new Date()): Promise<SaveResult> {
  if (user.status !== "active") return { ok: false, error: "Your account is turned off." };
  const s = await signatureStore().get(user.id);
  if (!s?.prev) return { ok: false, error: "There's no earlier signature to go back to." };
  const back = s.prev;
  const prev = s.text.trim() ? { text: s.text, doc: s.doc ?? null, updatedAt: s.updatedAt } : null;
  await signatureStore().put({ userId: user.id, text: back.text, doc: back.doc, updatedAt: now.toISOString(), prev });
  await prunePhotos(user.id, [back.doc?.photo?.token, prev?.doc?.photo?.token]);
  return { ok: true, text: back.text };
}
