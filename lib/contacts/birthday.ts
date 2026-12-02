/**
 * lib/contacts/birthday.ts — birthdays as month and day only (D102, owner
 * decision 2026-12-02). Client-safe and pure.
 *
 * A birthday is `{ month, day }` and nothing else. The year (and the cell as
 * it was written) is read only to check the date is real, then dropped on
 * the device before anything is uploaded; it is never stored in a field, in
 * notes ("as written"), in an audit row or in an export. Feb 29 is a real
 * birthday; Apr 31 is not. In a year with no Feb 29 a Feb 29 birthday falls
 * on Feb 28.
 *
 * Birthdays are private: they never go to a model, a nonce block or a log.
 * The only thing the AI may ever be told is that today is their birthday.
 */
import type { DateOrder } from "./normalize";

export type Birthday = { month: number; day: number };

/** The most days each month can have (February with its 29th). */
const MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** A real month and day (Feb 29 allowed, Apr 31 not). */
export function validBirthday(month: unknown, day: unknown): boolean {
  return Number.isInteger(month) && Number.isInteger(day) && (month as number) >= 1 && (month as number) <= 12 && (day as number) >= 1 && (day as number) <= MAX_DAY[(month as number) - 1];
}

/** Only `{ month, day }` from anything (a stored record, a form, a batch from the browser); anything else is dropped. */
export function cleanBirthday(v: unknown): Birthday | null {
  if (!v || typeof v !== "object") return null;
  const { month, day } = v as Record<string, unknown>;
  return validBirthday(month, day) ? { month: month as number, day: day as number } : null;
}

/**
 * D102: a birthday / DOB / date-of-birth / birth date column. Only that column
 * may feed the Birthday field, and nothing else. A co-borrower's birth date is
 * not theirs, so it never matches (it stays out, like every private column).
 */
export const BIRTHDAY_HEADER = /\b(birthdays?|birth ?days?|birth ?dates?|dates? of birth|d\.?o\.?b\.?|born( on)?)\b/i;
const CO = /co[\s_.-]?borrower|\bspouse|\bborrower ?(?:2|two|#2)\b|\b(?:2nd|second) borrower|co[\s_.-]?applicant|co[\s_.-]?buyer|co[\s_.-]?signer/i;
export const isBirthdayHeader = (header: string) => BIRTHDAY_HEADER.test(header.trim()) && !CO.test(header);

export type BirthdayCode = "birthday_unreadable" | "birthday_order" | "birthday_day";
export type BirthdayRead = { ok: true; birthday: Birthday } | { ok: false; code: BirthdayCode } | { ok: true; birthday: null };

const BLANK = /^(n\/?a|none|null|nil|unknown|tbd|-+|\.+|x|0)$/i;

/** Year as written: "80" → 1980, "1980" → 1980. Only used to check Feb 29; never kept. */
const fullYear = (yy: string, now: Date) => {
  const n = Number(yy);
  if (yy.length !== 2) return n;
  return n >= (now.getUTCFullYear() % 100) + 1 ? 1900 + n : 2000 + n;
};

function md(month: number, day: number, year: number | null): BirthdayRead {
  if (!(month >= 1 && month <= 12)) return { ok: false, code: day >= 1 && day <= 12 && month <= 31 ? "birthday_order" : "birthday_unreadable" };
  if (!(day >= 1 && day <= (year ? daysIn(year, month) : MAX_DAY[month - 1]))) return { ok: false, code: "birthday_day" };
  if (year !== null && (year < 1880 || year > 2100)) return { ok: false, code: "birthday_unreadable" };
  return { ok: true, birthday: { month, day } };
}

const monthOf = (w: string) => {
  const i = MONTHS.indexOf(w.slice(0, 3).toLowerCase());
  return i >= 0 && /^[a-z]+\.?$/i.test(w) ? i + 1 : 0;
};

/**
 * One cell of a birthday column, read to month and day on the device. The
 * year, when there is one, only checks the date is real; it is dropped here.
 * Reads 1980-05-14 (with a time), 5/14/1980 and 14/05/1980 (by the file's date
 * order, D74), 5/14 and 14/5, May 14, May 14 1980, 14 May, Sept. 3rd and Excel
 * serial dates. Blank or "N/A" is no birthday (not a problem); anything else
 * that doesn't read is a reason code with no value.
 */
export function readBirthday(raw: string | undefined, opts: { order?: DateOrder; now?: Date } = {}): BirthdayRead {
  const s = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (!s || BLANK.test(s)) return { ok: true, birthday: null };
  const now = opts.now ?? new Date();
  // Excel stores a date as days since 1899-12-30 (a bare year like 1980 is not one).
  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    const n = Math.floor(Number(s));
    if (/^\d{4}$/.test(s) && n >= 1880 && n <= 2100) return { ok: false, code: "birthday_unreadable" };
    if (n < 367 || n > 80_000) return { ok: false, code: "birthday_unreadable" };
    const d = new Date(Date.UTC(1899, 11, 30) + n * 86_400_000);
    return { ok: true, birthday: { month: d.getUTCMonth() + 1, day: d.getUTCDate() } };
  }
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (iso) return md(Number(iso[2]), Number(iso[3]), Number(iso[1]));
  const num = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp][Mm])?)?$/.exec(s);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    const y = num[3] ? fullYear(num[3], now) : null;
    return opts.order === "dmy" ? md(b, a, y) : md(a, b, y);
  }
  const words = s.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  const mFirst = /^([A-Za-z]{3,9}\.?) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(words);
  if (mFirst && monthOf(mFirst[1])) return md(monthOf(mFirst[1]), Number(mFirst[2]), mFirst[3] ? Number(mFirst[3]) : null);
  const dFirst = /^(\d{1,2})(?:st|nd|rd|th)? (?:of )?([A-Za-z]{3,9}\.?)(?: (\d{4}))?$/.exec(words);
  if (dFirst && monthOf(dFirst[2])) return md(monthOf(dFirst[2]), Number(dFirst[1]), dFirst[3] ? Number(dFirst[3]) : null);
  return { ok: false, code: "birthday_unreadable" };
}

/** "May 14". */
export const birthdayLabel = (b: Birthday) => `${MONTH_NAMES[b.month - 1]} ${b.day}`;
/** "05-14": the only way a birthday leaves Command Center (Download everything). */
export const mmdd = (b: Birthday) => `${String(b.month).padStart(2, "0")}-${String(b.day).padStart(2, "0")}`;

/** A day (YYYY-MM-DD) in a time zone: the loan officer's own day (D79 settings). */
export const dayIn = (timeZone: string, now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** The month and day a birthday falls on in a year (Feb 29 → Feb 28 when the year has none). */
export function observedIn(b: Birthday, year: number): Birthday {
  return b.month === 2 && b.day === 29 && !leap(year) ? { month: 2, day: 28 } : b;
}

/** Whether `day` (YYYY-MM-DD, the loan officer's own day) is this birthday. */
export function isBirthdayOn(b: Birthday | null | undefined, day: string): boolean {
  const c = cleanBirthday(b);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!c || !m) return false;
  const o = observedIn(c, Number(m[1]));
  return o.month === Number(m[2]) && o.day === Number(m[3]);
}

/** Days from `day` (YYYY-MM-DD) to the next time this birthday falls (0 = today). */
export function daysToBirthday(b: Birthday | null | undefined, day: string): number | null {
  const c = cleanBirthday(b);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!c || !m) return null;
  const y = Number(m[1]);
  const today = Date.UTC(y, Number(m[2]) - 1, Number(m[3]));
  for (const yr of [y, y + 1]) {
    const o = observedIn(c, yr);
    const at = Date.UTC(yr, o.month - 1, o.day);
    if (at >= today) return Math.round((at - today) / 86_400_000);
  }
  return null;
}

/** The year part of a day: the key a birthday note is claimed under (one email and one text a year). */
export const yearOf = (day: string) => day.slice(0, 4);
