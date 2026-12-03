/**
 * lib/finder/adapters/ca-dre-mlo.ts — California DRE's daily list of real estate licensees with a
 * mortgage loan originator endorsement (`mlo_list.xls`), as a snapshot (D106). Pure.
 *
 * The file is public and free (https://dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html).
 * Columns are found by their names in the first row. Kept per loan officer: NMLS ID, name, the
 * sponsoring company's NMLS ID and name, and whether both the NMLS status and the DRE license are
 * active. Addresses, phones and contact names in the file are dropped while reading.
 */
import { readXls, type Cell } from "../xls";
import { titleCase, type Snapshot, type SnapshotEntry, type StateAdapter } from "../engine";
import { download } from "../fetch-files";

export const CA_DRE_MLO_URL = "https://secure.dre.ca.gov/datafile/mlo_list.xls";

const COLS = ["lastname_primary_name", "firstname_secondary_name", "nmls_id", "nmls_status", "nmls_entity_type", "sponsor_nmls_id", "sponsor_name", "calbre_license_status"] as const;
type Col = (typeof COLS)[number];

const str = (c: Cell | undefined) => (c === null || c === undefined ? "" : typeof c === "number" ? String(Math.round(c)) : c.trim());

export type CaMloRow = { nmls: string; name: string; individual: boolean; nmlsStatus: string; licenseStatus: string; sponsorNmls: string | null; sponsorName: string | null };

/** The file's rows, read by column name; null when it isn't the DRE loan officer list. */
export function parseCaMloRows(buf: Uint8Array): CaMloRow[] | null {
  const grid = readXls(buf);
  if (!grid || !grid.length) return null;
  const head = (grid[0] ?? []).map((c) => str(c).toLowerCase());
  const at = Object.fromEntries(COLS.map((c) => [c, head.indexOf(c)])) as Record<Col, number>;
  if (at.nmls_id < 0 || at.nmls_entity_type < 0 || at.lastname_primary_name < 0) return null;
  const out: CaMloRow[] = [];
  for (let r = 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    const get = (c: Col) => (at[c] >= 0 ? str(row[at[c]]) : "");
    const nmls = get("nmls_id").replace(/\D/g, "");
    if (!nmls) continue;
    const individual = get("nmls_entity_type").toUpperCase() === "INDIVIDUAL";
    const name = individual ? `${get("firstname_secondary_name")} ${get("lastname_primary_name")}`.trim() : get("lastname_primary_name");
    const sponsor = get("sponsor_nmls_id").replace(/\D/g, "");
    out.push({ nmls, name: titleCase(name), individual, nmlsStatus: get("nmls_status").toUpperCase(), licenseStatus: get("calbre_license_status"), sponsorNmls: sponsor || null, sponsorName: get("sponsor_name") ? titleCase(get("sponsor_name")) : null });
  }
  return out;
}

export function caMloSnapshot(rows: CaMloRow[], takenAt: string): Snapshot {
  // Companies in the same file name the sponsors.
  const companies = new Map<string, string>();
  for (const r of rows) if (!r.individual) companies.set(r.nmls, r.name);
  const entries: Record<string, SnapshotEntry> = {};
  for (const r of rows) {
    if (!r.individual) continue;
    entries[r.nmls] = {
      kind: "lo",
      name: r.name,
      firmKey: r.sponsorNmls,
      firm: (r.sponsorNmls && companies.get(r.sponsorNmls)) || r.sponsorName,
      active: r.nmlsStatus === "APPROVED" && /^licensed/i.test(r.licenseStatus),
      state: "CA",
    };
  }
  return { source: "ca_dre_mlo", takenAt, entries };
}

export const caDreMloAdapter: StateAdapter = {
  source: "ca_dre_mlo",
  fetch: async (f) => [await download(CA_DRE_MLO_URL, 40 * 1024 * 1024, f)],
  parse(files, takenAt) {
    const rows = parseCaMloRows(files[0]);
    if (!rows) throw new Error("not the DRE loan officer list");
    return caMloSnapshot(rows, takenAt);
  },
};
