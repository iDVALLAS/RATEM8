/**
 * lib/finder/adapters/ca-dre.ts — California DRE's licensee list and its weekly new licensees (D106.1).
 * Pure parsing; fetching is the morning run's.
 *
 * `CurrList.zip` (daily; one CSV, `CurrList.csv`, layout RE 776 confirmed against the file's own header
 * on 2026-12-02): salespersons and brokers with status ("Licensed", or "Licensed NBA" = no broker
 * affiliation, not working), original license date and the responsible broker ("related" license),
 * which is how a brokerage move shows. `new_licensees.xls` (weekly; same fields with longer column
 * names): kept as new-licensee events. The mailing address, ZIP and county in both files are never read.
 */
import { download, unzipFiles } from "../fetch-files";
import { readXls, type Cell } from "../xls";
import { columns, isoDate, personName, titleCase } from "../table";
import type { SnapshotEntry, StateAdapter } from "../engine";
import { eachCsvRow, keyOf, snapshotOf } from "./shared";

export const CA_CURRLIST_URL = "https://secure.dre.ca.gov/datafile/CurrList.zip";
export const CA_NEW_URL = "https://secure.dre.ca.gov/datafile/new_licensees.xls";
const PEOPLE = /^(salesperson|broker)$/i;

const SPEC = {
  last: ["lastname_primary", "licensee_last_primary_name"],
  first: ["firstname_secondary", "licensee_first_secondary_name"],
  suffix: ["name_suffix", "licensee_name_suffix_code"],
  number: ["lic_number", "license_number"],
  type: ["lic_type", "license_type"],
  status: ["lic_status", "license_status"],
  effective: ["lic_effective_date", "license_effective_date"],
  issued: ["original_date_of_license"],
  relNumber: ["related_lic_number", "related_license_number"],
  relLast: ["related_lastname_primary", "related_last_name"],
  relFirst: ["related_firstname_secondary", "related_first_name"],
  relType: ["related_lic_type", "related_license_type"],
} as const;
type K = keyof typeof SPEC;

/** The responsible broker's name: a corporation's name runs on from the primary field into the secondary one. */
function relatedName(get: (k: K) => string): string | null {
  const last = get("relLast");
  const first = get("relFirst");
  if (!last && !first) return null;
  if (/corporation/i.test(get("relType"))) return titleCase(last.length >= 40 ? `${last}${first}` : `${last} ${first}`);
  return personName(first, "", last);
}

function entryOf(get: (k: K) => string): [string, SnapshotEntry] | null {
  if (!PEOPLE.test(get("type"))) return null;
  const key = keyOf("CA", get("number"));
  if (!key) return null;
  const rel = get("relNumber");
  return [key, { kind: "agent", name: personName(get("first"), "", get("last"), get("suffix")), firmKey: rel ? keyOf("CA", rel) : null, firm: relatedName(get), active: /^licensed$/i.test(get("status")), state: "CA", issued: isoDate(get("issued")) }];
}

export function caLicenseesSnapshot(csvFiles: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(csvFiles, SPEC, ["last", "number", "type", "status", "relNumber"], (get) => {
    const e = entryOf(get);
    if (e) entries[e[0]] = e[1];
  });
  return snapshotOf("ca_dre", takenAt, entries);
}

const str = (c: Cell | undefined) => (c === null || c === undefined ? "" : typeof c === "number" ? String(Math.round(c)) : c.trim());

export function caNewSnapshot(xls: Uint8Array, takenAt: string) {
  const grid = readXls(xls);
  if (!grid || !grid.length) throw new Error("not the DRE new licensee list");
  const at = columns((grid[0] ?? []).map(str), SPEC, ["last", "number", "type", "status"]);
  const entries: Record<string, SnapshotEntry> = {};
  for (let r = 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    const get = (k: K) => (at[k] >= 0 ? str(row[at[k]]) : "");
    const e = entryOf(get);
    if (!e || !e[1].active) continue;
    const when = e[1].issued ?? isoDate(get("effective"));
    if (!when) continue;
    entries[e[0]] = { ...e[1], event: "new_licensee", at: when };
  }
  return snapshotOf("ca_dre_new", takenAt, entries, true);
}

export const caDreAdapter: StateAdapter = {
  source: "ca_dre",
  fetch: async (f) => unzipFiles(await download(CA_CURRLIST_URL, 60 * 1024 * 1024, f, 120000), (n) => /\.csv$/i.test(n)),
  parse: caLicenseesSnapshot,
};

export const caDreNewAdapter: StateAdapter = {
  source: "ca_dre_new",
  fetch: async (f) => [await download(CA_NEW_URL, 10 * 1024 * 1024, f)],
  parse: (files, takenAt) => caNewSnapshot(files[0], takenAt),
};
