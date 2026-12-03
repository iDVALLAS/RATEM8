/**
 * lib/finder/adapters/lo-files.ts — states' own loan officer lists, for "their loan partner left or
 * changed company" (D106.1). Pure parsing; fetching is the morning run's. Each layout was confirmed
 * against the file itself on 2026-12-02. Every snapshot is keyed by NMLS ID, like California's list
 * (adapters/ca-dre-mlo.ts), so a change joins the loan officers in the LO's own vendor feed.
 *
 * - Connecticut Department of Banking, "Mortgage Loan Originators Licensed in Connecticut" (.xlsx,
 *   dated each day): a title row, then Individual Last/First/Middle Name, Suffix, License Number
 *   ("LO-<NMLS ID>"), License Name, License Status, Sponsoring Company, Report Current As Of.
 *   A new sponsoring company is a company change; a status other than approved is inactive.
 * - Florida Office of Financial Regulation, Loan Originators (three zipped CSVs, A–I, J–R, S–Z,
 *   monthly): NMLS ID, names, STATUS and STATUS EFFECTIVE DATE, INTIAL APPROVAL (their spelling).
 *   The file also holds home-looking addresses and phones (PRIM/MAIL ADDRESS…, PHONE): they are never
 *   read, never kept, never shown. No company column, so only "went inactive" comes from it.
 * - New York DFS Weekly Bulletin (HTML, weekly): "Article 12-E Applications Received" and the
 *   applications "WITHDRAWN", each a table of date, NMLS #, name, city and state. Kept: NMLS ID, name,
 *   the date and which table; the applicant's city and state aren't kept. A withdrawal is a weak sign
 *   (an application to New York ended, not a license), so it ranks at half weight (rank.ts).
 */
import { download, inflateRaw, unzipFiles } from "../fetch-files";
import { decodeXml, readXlsx } from "@/lib/contacts/xlsx";
import { columns, isoDate, personName, titleCase } from "../table";
import { firmKey } from "../signals";
import type { SnapshotEntry, StateAdapter } from "../engine";
import { eachCsvRow, snapshotOf } from "./shared";

const MB = 1024 * 1024;
const nmlsOf = (s: string) => {
  const d = s.replace(/^[A-Za-z]+[-\s.]*/, "").replace(/\D/g, "").replace(/^0+(?=.)/, "");
  return d.length >= 3 ? d : null;
};

// ---- Connecticut ----
export const CT_MLO_URL = "https://portal.ct.gov/-/media/dob/consumer-credit-licenses/mortgage_loan_originators.xlsx";
const CT_SPEC = {
  last: ["Individual Last Name", "Last Name"],
  first: ["Individual First Name", "First Name"],
  middle: ["Individual Middle Name", "Middle Name"],
  suffix: ["Individual Suffix", "Suffix"],
  number: ["License Number", "NMLS ID", "NMLS Number"],
  status: ["License Status", "Status"],
  sponsor: ["Sponsoring Company", "Sponsor"],
} as const;

export function ctMloSnapshotFromRows(rows: string[][], takenAt: string) {
  // The header row is one of the first few (a title row comes first).
  const h = rows.slice(0, 6).findIndex((r) => r.some((c) => /sponsoring company/i.test(c)) && r.some((c) => /license number/i.test(c)));
  if (h < 0) throw new Error("layout changed: no Sponsoring Company / License Number header");
  const at = columns(rows[h], CT_SPEC, ["last", "first", "number", "status", "sponsor"]);
  const entries: Record<string, SnapshotEntry> = {};
  for (const row of rows.slice(h + 1)) {
    const get = (k: keyof typeof CT_SPEC) => (at[k] >= 0 ? (row[at[k]] ?? "").trim() : "");
    const nmls = nmlsOf(get("number"));
    if (!nmls) continue;
    const sponsor = get("sponsor") ? titleCase(get("sponsor")) : null;
    entries[nmls] = { kind: "lo", name: personName(get("first"), get("middle"), get("last"), get("suffix")), firmKey: firmKey(sponsor) || null, firm: sponsor, active: /^approved/i.test(get("status")) && !/inactive/i.test(get("status")), state: "CT" };
  }
  return snapshotOf("ct_dob_mlo", takenAt, entries);
}

export async function ctMloSnapshot(xlsx: Uint8Array, takenAt: string) {
  const sheets = await readXlsx(xlsx, inflateRaw, { maxRows: 100_000 });
  if (!sheets.length) throw new Error("no sheet");
  return ctMloSnapshotFromRows(sheets[0].rows, takenAt);
}

export const ctDobMloAdapter: StateAdapter = {
  source: "ct_dob_mlo",
  fetch: async (f) => [await download(CT_MLO_URL, 15 * MB, f)],
  parse: (files, takenAt) => ctMloSnapshot(files[0], takenAt),
};

// ---- Florida ----
export const FL_MLO_URLS = ["AI", "JR", "SZ"].map((p) => `https://real.flofr.com/Public/LO/LoanOriginators_${p}_Monthly.zip`);
const FL_SPEC = { nmls: ["NMLS ID"], first: ["FIRST NAME"], middle: ["MIDDLE NAME"], last: ["LAST NAME"], status: ["STATUS"], statusAt: ["STATUS EFFECTIVE DATE"], issued: ["INTIAL APPROVAL", "INITIAL APPROVAL"] } as const;

/** Reads only the columns above; the address and phone columns are never touched. */
export function flMloSnapshot(csvFiles: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(csvFiles, FL_SPEC, ["nmls", "last", "status"], (get) => {
    const nmls = nmlsOf(get("nmls"));
    if (!nmls) return;
    entries[nmls] = { kind: "lo", name: personName(get("first"), get("middle"), get("last")), firmKey: null, firm: null, active: /^approved$/i.test(get("status")), state: "FL", statusAt: isoDate(get("statusAt")), issued: isoDate(get("issued")) };
  });
  return snapshotOf("fl_ofr_mlo", takenAt, entries);
}

export const flOfrMloAdapter: StateAdapter = {
  source: "fl_ofr_mlo",
  fetch: async (f) => {
    const out: Uint8Array[] = [];
    for (const u of FL_MLO_URLS) out.push(...(await unzipFiles(await download(u, 20 * MB, f), (n) => /\.csv$/i.test(n))));
    return out;
  },
  parse: flMloSnapshot,
};

// ---- New York DFS ----
export const NY_DFS_INDEX = "https://www.dfs.ny.gov/reports-and-publications/weekly-bulletins";
const text = (html: string) => decodeXml(html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")).replace(/\s+/g, " ").trim();

/** The newest bulletin's address on the index page, or null. */
export function latestBulletin(indexHtml: string): string | null {
  const all = [...indexHtml.matchAll(/weekly-bulletins\/(wb\d{8})/g)].map((m) => m[1]).sort();
  return all.length ? `${NY_DFS_INDEX}/${all[all.length - 1]}` : null;
}

/** The first table after a heading that matches. */
function tableAfter(html: string, heading: RegExp): string[][] {
  const m = heading.exec(html);
  if (!m) return [];
  const start = html.indexOf("<table", m.index);
  if (start < 0) return [];
  // The table must follow this heading, not the next section's.
  const between = html.slice(m.index + m[0].length, start);
  if (/<strong>[^<]{20,}<\/strong>/i.test(between)) return [];
  const end = html.indexOf("</table>", start);
  const body = html.slice(start, end < 0 ? undefined : end);
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => text(c[1])));
}

export function nyDfsSnapshot(html: string, takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  const read = (rows: string[][], note: "applied" | "withdrawn") => {
    if (!rows.length) return;
    const at = columns(rows[0], { date: ["Date of Application", "Date Application Withdrawn", "Date"], nmls: ["NMLS #", "NMLS"], name: ["Applicant Name", "Name"] }, ["date", "nmls", "name"]);
    for (const r of rows.slice(1)) {
      const nmls = nmlsOf(r[at.nmls] ?? "");
      const when = isoDate(r[at.date]);
      if (!nmls || !when) continue;
      entries[`${nmls}|${note}`] = { kind: "lo", name: titleCase(r[at.name] ?? ""), firmKey: null, firm: null, active: note === "applied", state: "NY", event: note === "applied" ? "new_licensee" : "lo_inactive", at: when, note };
    }
  };
  read(tableAfter(html, /Article\s+12-E\s+Applications\s+Received/i), "applied");
  read(tableAfter(html, /Mortgage\s+Loan\s+Originator\s+under\s+Article\s+12-E[^<]*WITHDRAWN/i), "withdrawn");
  if (!/Weekly Bulletin|Article\s+12-/i.test(html)) throw new Error("layout changed: not a DFS weekly bulletin");
  return snapshotOf("ny_dfs_mlo", takenAt, entries, true);
}

export const nyDfsMloAdapter: StateAdapter = {
  source: "ny_dfs_mlo",
  fetch: async (f) => {
    const index = new TextDecoder().decode(await download(NY_DFS_INDEX, 3 * MB, f));
    const url = latestBulletin(index);
    if (!url) throw new Error("no bulletin on the index page");
    return [await download(url, 5 * MB, f)];
  },
  parse: (files, takenAt) => nyDfsSnapshot(new TextDecoder().decode(files[0]), takenAt),
};
