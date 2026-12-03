/**
 * lib/partners/letter-words.ts — D110: the pre-approval letter's words and its checks. Pure.
 *
 * The letter states only what the loan officer recorded as approved (`PreApproval`) and what they chose for this
 * letter: the buyers' names from the file, the purchase price (never above the approved price), the date it's good
 * through (never past the approved date) and, if given, the property address. Never a rate, a loan amount, a
 * payment, a program or anything from the credit file. `checkLetter` is the cap: the send refuses on it, the page
 * only explains it.
 */
import { PP_LETTER as L } from "@/lib/content/partner-portal";

export const MIN_PRICE_CENTS = 10_000_00;
export const MAX_PRICE_CENTS = 100_000_000_00;
/** How far ahead an approval (and so a letter) may run. */
export const MAX_DAYS_AHEAD = 365;
export const MAX_ADDRESS = 120;

const DAY = 86_400_000;

/** "485,000", "$485,000" or "485000" → cents; whole dollars only, else null. */
export function priceCents(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[\s$,]/g, "");
  if (!/^\d{1,11}$/.test(s)) return null;
  const c = Number(s) * 100;
  return Number.isSafeInteger(c) && c >= MIN_PRICE_CENTS && c <= MAX_PRICE_CENTS ? c : null;
}

/** "$485,000". */
export const money = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

/** YYYY-MM-DD in Pacific time. */
export const pacificDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

/** A real calendar date "YYYY-MM-DD", else null. */
export function isoDay(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? s : null;
}

/** "January 5, 2027" for a YYYY-MM-DD. */
export function longDay(day: string): string {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, 12)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** A day `n` days after `day`. */
export function addDays(day: string, n: number): string {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d) + n * DAY).toISOString().slice(0, 10);
}

/** An address as typed, or null; a reason when it isn't a plain address. */
export function cleanAddress(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return { ok: true, value: null };
  if (s.length > MAX_ADDRESS || !/^[A-Za-z0-9 .,#'\-/]+$/.test(s) || !/[A-Za-z]/.test(s) || /\$/.test(s)) return { ok: false };
  return { ok: true, value: s };
}

export type OnFile = { maxPriceCents: number; goodThrough: string };

/** Pure: why this letter can't go, or null. The cap is here, in code. */
export function checkLetter(x: { amountCents: number | null; goodThrough: string | null; today: string; onFile: OnFile | null }): string | null {
  const E = L.lo.errors;
  if (!x.onFile) return E.onFile;
  if (x.amountCents === null) return E.amount;
  if (x.amountCents > x.onFile.maxPriceCents) return E.overMax(money(x.onFile.maxPriceCents));
  if (!x.goodThrough) return E.date;
  if (x.goodThrough < x.today) return E.pastDate;
  if (x.goodThrough > x.onFile.goodThrough) return E.lateDate(longDay(x.onFile.goodThrough));
  return null;
}

/** Pure: what the loan officer may record as approved. */
export function checkOnFile(x: { maxPriceCents: number | null; goodThrough: string | null; reviewed: boolean; today: string }): string | null {
  const E = L.lo.errors;
  if (x.maxPriceCents === null) return E.maxPrice;
  if (!x.goodThrough || x.goodThrough < x.today || x.goodThrough > addDays(x.today, MAX_DAYS_AHEAD)) return E.date;
  if (!x.reviewed) return E.reviewed;
  return null;
}

/** "Ann Lee" or "Ann Lee and Ben Lee". */
export function buyersLine(main: string, co: string | null): { text: string; plural: boolean } {
  const a = main.replace(/\s+/g, " ").trim() || "The buyer";
  const b = (co ?? "").replace(/\s+/g, " ").trim();
  return b ? { text: `${a} and ${b}`, plural: true } : { text: a, plural: false };
}

export type LetterFacts = { buyers: string; coBuyer: string | null; amountCents: number; goodThrough: string; address: string | null; today: string; sign: string[] };

/** Pure: the letter's title and body, from the facts the checks passed. */
export function letterWords(f: LetterFacts): { title: string; body: string } {
  const who = buyersLine(f.buyers, f.coBuyer);
  const body = L.pdf.body({ date: longDay(f.today), buyers: who.text, plural: who.plural, address: f.address, price: money(f.amountCents), through: longDay(f.goodThrough) });
  const sign = f.sign.map((s) => s.trim()).filter(Boolean);
  return { title: L.pdf.title, body: sign.length ? `${body}\n\n${sign.join("\n")}` : body };
}
