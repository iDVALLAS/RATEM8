/**
 * lib/concierge/float/misses.ts — "Not quite right" under a floating Concierge answer (D100). SERVER-ONLY.
 * Neon table cc_concierge_misses when DATABASE_URL is set, else memory.
 *
 * What's kept, so the owner can add the question to the bank (lib/concierge/float/question-bank.ts):
 *  - the question, masked first: SSN, birth dates and account numbers (lib/m8/redact), emails and phone numbers
 *    (lib/pilot/service maskReport), and capitalized words that could be a person's name; then cut to 200 characters;
 *  - the page it was asked on, where the answer sent them, and how it was answered (rules, facts, AI, not sure).
 * Never who asked, never a contact or anything from the book. Kept 90 days, then deleted. Only the owner reads it
 * (/mlo/pilot).
 */
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { User } from "@/lib/accounts/store";
import { databaseUrl } from "@/lib/m8/server";
import { incr } from "@/lib/m8/kv";
import { maskReport } from "@/lib/pilot/service";
import { GUIDE, isKnownWord } from "./guide";
import { FLOAT_PAGES, floatPageOf } from "./pages";

export const MISS_KEEP_DAYS = 90;
export const MISS_MAX_CHARS = 200;
export const MISSES_PER_HOUR = 30;
const BY = ["ai", "guide", "fact", "offline", "refused"] as const;

export type Miss = { id: string; at: string; page: string; dest: string; by: string; question: string };

/** Words that are product or page names, not people (kept as typed). */
const NOT_NAMES = new Set(["I", "M8", "LOA", "NMLS", "ARIVE", "Encompass", "LendingPad", "Zapier", "Calendly", "Outlook", "Gmail", "Google", "Microsoft", "Office", "Face", "ID", "Touch", "Thanks", "Zillow", "Realtor", "CRM", "CSV", "Excel", "SMS", "STOP", "RESPA", "FHA", "VA", "USDA", "ARM", "Home", "Inbox", "Concierge", "Contacts", "Pipeline", "Import", "Permission", "Campaigns", "Cards", "Leads", "Expenses", "Training", "Templates", "Getting", "Started", "Your", "My", "What", "Where", "When", "Why", "How", "Who", "Which", "Is", "Are", "Can", "Do", "Does", "Did", "And", "The", "A", "An", "Please", "Hi", "Hello", "Thanks", "OK", "Ok"]);

/** The question as it's kept: masked, names hidden, at most 200 characters. */
export function maskMiss(raw: string): string {
  const { text } = maskReport(String(raw ?? "").replace(/\s+/g, " ").trim(), "");
  return text
    .replace(/\b[A-Z][a-zA-Z'’-]+\b/g, (w) => (NOT_NAMES.has(w) || isKnownWord(w) ? w : "[name]"))
    .slice(0, MISS_MAX_CHARS);
}

export interface MissStore {
  add(m: Miss): Promise<void>;
  list(sinceIso: string, limit: number): Promise<Miss[]>;
  prune(beforeIso: string): Promise<void>;
}
class MemoryMissStore implements MissStore {
  private rows: Miss[] = [];
  async add(m: Miss) {
    this.rows.push({ ...m });
  }
  async list(since: string, limit: number) {
    return this.rows.filter((r) => r.at >= since).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map((r) => ({ ...r }));
  }
  async prune(before: string) {
    this.rows = this.rows.filter((r) => r.at >= before);
  }
}
type Q = (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
class NeonMissStore implements MissStore {
  private ready: Promise<unknown> | null = null;
  constructor(private q: Q) {}
  private init() {
    return (this.ready ??= this.q(`CREATE TABLE IF NOT EXISTS cc_concierge_misses (id text PRIMARY KEY, at text NOT NULL, page text NOT NULL, dest text NOT NULL, by text NOT NULL, question text NOT NULL)`).catch((e) => {
      this.ready = null;
      throw e;
    }));
  }
  async add(m: Miss) {
    await this.init();
    await this.q(`INSERT INTO cc_concierge_misses (id, at, page, dest, by, question) VALUES ($1,$2,$3,$4,$5,$6)`, [m.id, m.at, m.page, m.dest, m.by, m.question]);
  }
  async list(since: string, limit: number) {
    await this.init();
    return (await this.q(`SELECT id, at, page, dest, by, question FROM cc_concierge_misses WHERE at >= $1 ORDER BY at DESC LIMIT $2`, [since, limit])) as unknown as Miss[];
  }
  async prune(before: string) {
    await this.init();
    await this.q(`DELETE FROM cc_concierge_misses WHERE at < $1`, [before]);
  }
}
let override: MissStore | null = null;
let neonStore: NeonMissStore | null = null;
const g = globalThis as unknown as { __lm8MissMemory?: MemoryMissStore };
const memory = (g.__lm8MissMemory ??= new MemoryMissStore());
export const setMissStoreForTests = (s: MissStore | null) => void (override = s);
export const newMemoryMissStore = (): MissStore => new MemoryMissStore();
export function missStore(): MissStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonMissStore((t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>);
  }
  return neonStore;
}

const keepFrom = (now: Date) => new Date(now.getTime() - MISS_KEEP_DAYS * 86_400_000).toISOString();

/** "Not quite right": keeps the masked question, the page, where the answer went and how it was answered. */
export async function recordMiss(actor: User, input: { question: unknown; path: unknown; dest: unknown; by: unknown }, now = new Date()): Promise<{ ok: boolean }> {
  if (actor.status !== "active") return { ok: false };
  if ((await incr(`cc:float:miss:${actor.id}:${Math.floor(now.getTime() / 3_600_000)}`, 3700)) > MISSES_PER_HOUR) return { ok: false };
  const question = maskMiss(String(input.question ?? ""));
  if (question.length < 2) return { ok: false };
  const page = floatPageOf(String(input.path ?? "/mlo")).page;
  const destRaw = String(input.dest ?? "");
  const dest = GUIDE.some((e) => e.key === destRaw) || destRaw === "unsure" || destRaw === "refused" ? destRaw : "other";
  const by = (BY as readonly string[]).includes(String(input.by)) ? String(input.by) : "guide";
  await missStore().add({ id: `ms_${randomUUID().replace(/-/g, "").slice(0, 16)}`, at: now.toISOString(), page: (FLOAT_PAGES as readonly string[]).includes(page) ? page : "other", dest, by, question });
  await missStore().prune(keepFrom(now)).catch(() => undefined);
  return { ok: true };
}

/**
 * The owner's list on /mlo/pilot: the last 90 days, newest first, with counts by where the answer went. Owner only,
 * checked here on the server: team leads can open Pilot but get null (no rows, no counts), and the page hides the section.
 */
export async function missesFor(actor: User, now = new Date()): Promise<{ rows: Miss[]; byDest: [string, number][] } | null> {
  if (actor.status !== "active" || actor.role !== "owner") return null;
  await missStore().prune(keepFrom(now)).catch(() => undefined);
  const rows = await missStore().list(keepFrom(now), 200).catch(() => []);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.dest, (counts.get(r.dest) ?? 0) + 1);
  return { rows, byDest: [...counts.entries()].sort((a, b) => b[1] - a[1]) };
}
