/**
 * lib/finder/adapters/fl-dbpr.ts — Florida DBPR's real estate sales associates and brokers (D106.1).
 * Pure parsing; fetching is the morning run's.
 *
 * `REALESTATE2501LICENSE_1.csv` (weekly, about 115 MB) has no header row. Its column order is the one
 * DBPR's "Public Records Layout Information" lists, confirmed against the file on 2026-12-02:
 *   0 license code ("2501 …"), 1 licensee name ("LAST, FIRST M"), 2 DBA, 3 rank, 4–6 mailing
 *   address, 7 city, 8 state, 9 ZIP, 10 county, 11 license number, 12 primary status, 13 secondary
 *   status, 14 original license date, 15 status effective date, 16 expiration, 17 alternate license
 *   number, 18 self-proprietor's name, 19 employer's name, 20 employer's license number.
 * Kept: name, license, rank, active or not (primary "Current" and secondary "Active"), the original
 * license and status dates, and the employer (the brokerage) by name and license. The mailing address,
 * city, ZIP and county (columns 4–10) are never read. A file whose rows don't look like this is refused.
 */
import { download } from "../fetch-files";
import { csvRows, decodeText, fromLastFirst, isoDate, titleCase } from "../table";
import type { SnapshotEntry, StateAdapter } from "../engine";
import { keyOf, snapshotOf } from "./shared";

export const FL_RE_URL = "https://www2.myfloridalicense.com/sto/file_download/extracts//REALESTATE2501LICENSE_1.csv";
const COL = { code: 0, name: 1, rank: 3, number: 11, primary: 12, secondary: 13, issued: 14, statusAt: 15, employer: 19, employerLicense: 20 } as const;

export function flSnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  let seen = 0;
  let bad = 0;
  for (const f of files) {
    for (const row of csvRows(decodeText(f))) {
      seen++;
      if (row.length < 21 || !/^2501\b/.test(row[COL.code] ?? "")) {
        bad++;
        // The first rows decide: a file that isn't this layout is refused, never read by position.
        if (seen <= 50 && bad > 5) throw new Error("layout changed: not the DBPR 2501 file");
        continue;
      }
      // Ranks: sales associates and brokers ("SL …", "BK …", "BL …"); corporations are in another file.
      if (!/^(SL|BK|BL)\b/i.test(row[COL.rank].trim())) continue;
      const key = keyOf("FL", row[COL.number]);
      if (!key) continue;
      const employer = row[COL.employer].trim();
      const empLic = row[COL.employerLicense].trim();
      entries[key] = {
        kind: "agent",
        name: fromLastFirst(row[COL.name].trim()),
        firmKey: empLic ? keyOf("FL", empLic) : null,
        firm: employer ? titleCase(employer) : null,
        active: /^current$/i.test(row[COL.primary].trim()) && /^active$/i.test(row[COL.secondary].trim()),
        state: "FL",
        issued: isoDate(row[COL.issued]),
        statusAt: isoDate(row[COL.statusAt]),
      };
    }
  }
  return snapshotOf("fl_dbpr", takenAt, entries);
}

export const flDbprAdapter: StateAdapter = {
  source: "fl_dbpr",
  fetch: async (f) => [await download(FL_RE_URL, 200 * 1024 * 1024, f, 180000)],
  parse: flSnapshot,
};
