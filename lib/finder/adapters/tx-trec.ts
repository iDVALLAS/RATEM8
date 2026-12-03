/**
 * lib/finder/adapters/tx-trec.ts — TREC's (Texas real estate licensing) license holders and its new license
 * applications, from the Texas Open Data Portal (D106.1). Pure parsing; fetching is the morning run's.
 *
 * License holders (`s7ft-44qi`, daily; columns confirmed from the portal's own column list on
 * 2026-12-02): sales agents and individual brokers with their status, original license date and the
 * "related license": the sponsoring broker and the date that sponsorship started, which dates a
 * brokerage move. Rows expired more than six months are left out at the source. TREC withholds phone,
 * email and address (SB 510), so the file has none.
 *
 * Applications for initial license issuance (`bf5n-799f`, daily): name, county and the date received.
 * Kept as "applied" events (a license application, not yet a license); the county isn't kept.
 */
import { isoDate, personName, titleCase } from "../table";
import { sodaPages } from "../fetch-files";
import { firmKey } from "../signals";
import type { SnapshotEntry, StateAdapter } from "../engine";
import { activeWord, eachCsvRow, keyOf, snapshotOf } from "./shared";

export const TX_DOMAIN = "data.texas.gov";
export const TX_HOLDERS = "s7ft-44qi";
export const TX_APPS = "bf5n-799f";
const PEOPLE = /^(sales agent|broker individual)$/i;

const HOLDER_SPEC = {
  type: ["license_type"],
  number: ["license_number"],
  full: ["full_name"],
  first: ["first_name"],
  middle: ["middle_name"],
  last: ["last_name"],
  suffix: ["suffix"],
  status: ["status"],
  issued: ["original_license_date"],
  relNumber: ["related_license_number"],
  relName: ["related_license_full_name"],
  relStart: ["related_license_start_date"],
} as const;

export function txHoldersSnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(files, HOLDER_SPEC, ["type", "number", "status", "relNumber"], (get) => {
    if (!PEOPLE.test(get("type"))) return;
    const key = keyOf("TX", get("number"));
    if (!key) return;
    const name = get("first") || get("last") ? personName(get("first"), get("middle"), get("last"), get("suffix")) : titleCase(get("full"));
    const rel = get("relNumber");
    entries[key] = {
      kind: "agent",
      name,
      firmKey: rel ? keyOf("TX", rel) ?? (firmKey(rel) || null) : null,
      firm: get("relName") ? titleCase(get("relName")) : null,
      active: activeWord(get("status")),
      state: "TX",
      since: isoDate(get("relStart")),
      issued: isoDate(get("issued")),
    };
  });
  return snapshotOf("tx_trec", takenAt, entries);
}

const APP_SPEC = { type: ["license_type"], received: ["date_application_received"], first: ["first_name"], middle: ["middle_name"], last: ["last_name"], suffix: ["suffix"], id: ["application_id"] } as const;

export function txAppsSnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(files, APP_SPEC, ["type", "received", "last", "id"], (get) => {
    if (!PEOPLE.test(get("type"))) return;
    const at = isoDate(get("received"));
    const id = get("id").replace(/[^A-Za-z0-9-]/g, "");
    if (!at || !id) return;
    entries[`TX:app:${id}`] = { kind: "agent", name: personName(get("first"), get("middle"), get("last"), get("suffix")), firmKey: null, firm: null, active: true, state: "TX", event: "new_licensee", at, note: "applied" };
  });
  return snapshotOf("tx_trec_apps", takenAt, entries, true);
}

export const txTrecAdapter: StateAdapter = {
  source: "tx_trec",
  fetch: (f) => sodaPages(TX_DOMAIN, TX_HOLDERS, { select: Object.values(HOLDER_SPEC).map((x) => x[0]), where: "license_type in('Sales Agent','Broker Individual') AND status not like 'Expired more%'" }, 150 * 1024 * 1024, f),
  parse: txHoldersSnapshot,
};

export const txTrecAppsAdapter: StateAdapter = {
  source: "tx_trec_apps",
  fetch: (f) => sodaPages(TX_DOMAIN, TX_APPS, { select: Object.values(APP_SPEC).map((x) => x[0]) }, 20 * 1024 * 1024, f),
  parse: txAppsSnapshot,
};
