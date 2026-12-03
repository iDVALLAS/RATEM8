/**
 * lib/finder/table.ts — reading the public state files' rows (D106.1). Pure.
 *
 * The files are big (Texas about 330,000 rows, Florida's 115 MB), so CSV is read one row at a time
 * (`csvRows`), never into one big array of strings first. Columns are found by their names, written
 * however the publisher writes them ("License Number", "license_number", "LICENSE NUMBER" are one
 * column), and a file whose required columns are missing is refused rather than guessed at. Dates in
 * every format these files use come back as YYYY-MM-DD. Names come back as "First M Last".
 */

/** RFC 4180 rows: quoted fields, doubled quotes, commas and line breaks inside quotes; CRLF or LF. */
export function* csvRows(text: string): Generator<string[]> {
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    const row: string[] = [];
    for (;;) {
      let cell = "";
      if (text[i] === '"') {
        i++;
        for (;;) {
          const q = text.indexOf('"', i);
          if (q < 0) {
            cell += text.slice(i);
            i = n;
            break;
          }
          cell += text.slice(i, q);
          i = q + 1;
          if (text[i] === '"') {
            cell += '"';
            i++;
          } else break;
        }
        // Anything after the closing quote up to the separator belongs to the cell too (lenient).
        while (i < n && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") cell += text[i++];
      } else {
        let j = i;
        while (j < n && text[j] !== "," && text[j] !== "\n" && text[j] !== "\r") j++;
        cell = text.slice(i, j);
        i = j;
      }
      row.push(cell);
      if (i < n && text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "\r") i++;
      if (text[i] === "\n") i++;
      break;
    }
    if (row.length > 1 || row[0] !== "") yield row;
  }
}

/** "License Number" / "license_number" / "LICENSE NUMBER" → "licensenumber". */
export const normHead = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export type ColumnSpec<K extends string> = Record<K, readonly string[]>;

/**
 * Where each wanted column is (-1 when absent), by any of its names. Throws when one of `required`
 * is missing: a file whose layout changed is refused, never read by position.
 */
export function columns<K extends string>(header: readonly string[], spec: ColumnSpec<K>, required: readonly NoInfer<K>[]): Record<K, number> {
  const at = header.map(normHead);
  const out = {} as Record<K, number>;
  for (const k of Object.keys(spec) as K[]) out[k] = spec[k].map(normHead).map((h) => at.indexOf(h)).find((x) => x >= 0) ?? -1;
  const missing = required.filter((k) => out[k] < 0);
  if (missing.length) throw new Error(`layout changed: no ${missing.join(", ")} column`);
  return out;
}

export const cell = (row: readonly string[], at: number) => (at >= 0 ? (row[at] ?? "").trim() : "");

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
const ok = (y: number, m: number, d: number) => {
  if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};
/** Two-digit years: 00–69 are 2000s, 70–99 are 1900s (license dates go back to the 1970s; expirations run a few years ahead). */
const year2 = (y: number) => (y < 70 ? 2000 + y : 1900 + y);

/** YYYYMMDD, YYYY-MM-DD[T…], MM/DD/YYYY, DD-MON-YY(YY), "July 9, 2026" → YYYY-MM-DD; anything else → null. */
export function isoDate(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (m) return ok(m[3].length === 2 ? year2(+m[3]) : +m[3], +m[1], +m[2]);
  m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/.exec(s);
  if (m && MON[m[2].toLowerCase()]) return ok(m[3].length === 2 ? year2(+m[3]) : +m[3], MON[m[2].toLowerCase()], +m[1]);
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m && MON[m[1].slice(0, 3).toLowerCase()]) return ok(+m[3], MON[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}

const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
const words = (s: string) => s.replace(/[,]+/g, " ").split(/\s+/).filter(Boolean);
/** "JANE Q DOE" (or first, middle, last parts) → "Jane Q Doe": the form every snapshot keeps. */
export function personName(first: string, middle: string, last: string, suffix = ""): string {
  return titleCase([first, middle, last, suffix].map((x) => x.trim()).filter(Boolean).join(" "));
}
/** "DOE, JANE Q" → "Jane Q Doe" (Florida's and some other files' order). A name with no comma stays as it is. */
export function fromLastFirst(s: string): string {
  const [last, rest] = s.split(/,(.*)/s).map((x) => (x ?? "").trim());
  return rest === undefined || rest === "" ? titleCase(s) : titleCase(`${rest} ${last}`);
}
/** "JANE Q. DOE-SMITH" → "Jane Q. Doe-Smith". */
export const titleCase = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/(^|[\s\-'.])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()).trim();

export type NameParts = { first: string; last: string; mi: string };
/**
 * "Jane Q. Doe Jr" → { first: "jane", last: "doe", mi: "q" }: the first word, the last word (a suffix
 * dropped) and a middle initial, letters only. Two people match only on the same first and last name
 * and middle initials that don't disagree.
 */
export function nameParts(full: string | null | undefined): NameParts | null {
  const w = words((full ?? "").toLowerCase()).map((x) => x.replace(/[^a-z]/g, "")).filter(Boolean);
  while (w.length > 2 && SUFFIX.test(w[w.length - 1])) w.pop();
  if (w.length < 2) return null;
  return { first: w[0], last: w[w.length - 1], mi: w.length > 2 ? w[1][0] : "" };
}
export const nameMatch = (a: NameParts | null, b: NameParts | null) => !!a && !!b && a.first === b.first && a.last === b.last && (!a.mi || !b.mi || a.mi === b.mi);
export const nameIndexKey = (p: NameParts) => `${p.first}|${p.last}`;

/** Bytes to text: UTF-8 unless it isn't valid UTF-8, then Latin-1 (several states' files are Windows-1252). */
export function decodeText(buf: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("latin1").decode(buf);
  }
}
