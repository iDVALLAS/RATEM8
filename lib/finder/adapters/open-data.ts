/**
 * lib/finder/adapters/open-data.ts — real estate license lists on four states' open-data portals
 * (D106.1). Pure parsing; fetching is the morning run's. Every column list below was confirmed from
 * the portal's own dataset description on 2026-12-02.
 *
 * - New York, Department of State (`data.ny.gov` `yg7h-zjbf`, daily): active salespersons and brokers
 *   with the business name and business address. Kept: name, license, type, business name (the firm)
 *   and business city. Active licensees only, so someone leaving the list has stopped being active.
 *   Names are written last name first ("DOE JANE Q").
 * - Colorado, Division of Real Estate (`data.colorado.gov` `4zse-6bnw`, Public Domain): brokers with
 *   first-issue date and status. The file names no employing brokerage, and its city is the
 *   licensee's own, so neither is kept.
 * - Connecticut, Department of Consumer Protection (`data.ct.gov` `eqtn-rppv`, daily): salespersons
 *   with their supervising broker, the broker's license and the date of the most recent change. The
 *   street address is never read.
 * - Delaware, Division of Professional Regulation (`data.delaware.gov` `pjnv-eaih`, Public Domain):
 *   real estate salespersons and brokers (resident and nonresident) with issue date and status; no
 *   brokerage in the file. City and ZIP aren't kept.
 */
import { sodaPages } from "../fetch-files";
import { firmKey } from "../signals";
import { isoDate, personName, titleCase } from "../table";
import type { SnapshotEntry, StateAdapter } from "../engine";
import type { SourceId } from "../types";
import { activeWord, eachCsvRow, keyOf, snapshotOf } from "./shared";

const MB = 1024 * 1024;
type Spec = Record<string, readonly string[]>;
const selectOf = (spec: Spec) => Object.values(spec).map((x) => x[0]);

// ---- New York ----
export const NY_SPEC = { name: ["license_holder_name"], number: ["license_number"], type: ["license_type"], firm: ["business_name"], city: ["business_city"] } as const;
const NY_PEOPLE = /^(real estate salesperson|associate broker|individual broker)$/i;
/** "DOE JANE Q" → "Jane Q Doe" (New York writes the last name first, without a comma). */
export const nyName = (s: string) => {
  const w = s.trim().split(/\s+/);
  return w.length < 2 ? titleCase(s) : titleCase([...w.slice(1), w[0]].join(" "));
};
export function nySnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(files, NY_SPEC, ["name", "number", "type", "firm"], (get) => {
    if (!NY_PEOPLE.test(get("type"))) return;
    const key = keyOf("NY", get("number"));
    if (!key) return;
    const firm = get("firm") ? titleCase(get("firm")) : null;
    entries[key] = { kind: "agent", name: nyName(get("name")), firmKey: firmKey(firm) || null, firm, active: true, state: "NY", city: get("city") ? titleCase(get("city")) : null };
  });
  return snapshotOf("ny_dos", takenAt, entries);
}

// ---- Colorado ----
export const CO_SPEC = { last: ["lastname"], first: ["firstname"], middle: ["middlename"], suffix: ["suffix"], number: ["licensenumber"], type: ["licensetype"], issued: ["licensefirstissuedate"], status: ["licensestatus"] } as const;
export function coSnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(files, CO_SPEC, ["last", "first", "number", "type", "status"], (get) => {
    if (!/real estate broker/i.test(get("type"))) return;
    const key = keyOf("CO", get("number"));
    if (!key) return;
    entries[key] = { kind: "agent", name: personName(get("first"), get("middle"), get("last"), get("suffix")), firmKey: null, firm: null, active: activeWord(get("status")), state: "CO", issued: isoDate(get("issued")) };
  });
  return snapshotOf("co_dre", takenAt, entries);
}

// ---- Connecticut ----
export const CT_SPEC = { name: ["name"], type: ["type"], number: ["credentialnumber"], status: ["status"], issued: ["issuedate"], changed: ["recordrefreshedon"], broker: ["supervising_broker", "supervising broker"], brokerLicense: ["broker_license", "broker license"] } as const;
export function ctSnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(files, CT_SPEC, ["name", "number", "status", "broker"], (get) => {
    if (get("type") && !/^individual$/i.test(get("type"))) return;
    const key = keyOf("CT", get("number"));
    if (!key) return;
    const firm = get("broker") ? titleCase(get("broker")) : null;
    const lic = get("brokerLicense");
    entries[key] = { kind: "agent", name: titleCase(get("name")), firmKey: (lic && keyOf("CT", lic)) || firmKey(firm) || null, firm, active: activeWord(get("status")), state: "CT", since: isoDate(get("changed")), issued: isoDate(get("issued")) };
  });
  return snapshotOf("ct_dcp", takenAt, entries);
}

// ---- Delaware ----
export const DE_SPEC = { last: ["last_name"], first: ["first_name"], number: ["license_no"], type: ["license_type"], issued: ["issue_date"], status: ["license_status"], profession: ["profession_id"] } as const;
const DE_PEOPLE = /^((resident |nonresident )?salesperson|(resident |nonresident |associate )?broker)$/i;
export function deSnapshot(files: Uint8Array[], takenAt: string) {
  const entries: Record<string, SnapshotEntry> = {};
  eachCsvRow(files, DE_SPEC, ["last", "first", "number", "type", "status"], (get) => {
    if (get("profession") && !/^real estate$/i.test(get("profession"))) return;
    if (!DE_PEOPLE.test(get("type"))) return;
    const key = keyOf("DE", get("number"));
    if (!key) return;
    entries[key] = { kind: "agent", name: personName(get("first"), "", get("last")), firmKey: null, firm: null, active: activeWord(get("status")), state: "DE", issued: isoDate(get("issued")) };
  });
  return snapshotOf("de_dpr", takenAt, entries);
}

const soda = (source: SourceId, domain: string, id: string, spec: Spec, where: string | undefined, maxMb: number, parse: StateAdapter["parse"]): StateAdapter => ({
  source,
  fetch: (f) => sodaPages(domain, id, { select: selectOf(spec), where }, maxMb * MB, f),
  parse,
});

export const nyDosAdapter = soda("ny_dos", "data.ny.gov", "yg7h-zjbf", NY_SPEC, "license_type in('REAL ESTATE SALESPERSON','ASSOCIATE BROKER','INDIVIDUAL BROKER')", 60, nySnapshot);
export const coDreAdapter = soda("co_dre", "data.colorado.gov", "4zse-6bnw", CO_SPEC, "licensetype like '%Real Estate Broker%'", 30, coSnapshot);
export const ctDcpAdapter = soda("ct_dcp", "data.ct.gov", "eqtn-rppv", CT_SPEC, "type='INDIVIDUAL'", 30, ctSnapshot);
export const deDprAdapter = soda("de_dpr", "data.delaware.gov", "pjnv-eaih", DE_SPEC, "profession_id='Real Estate'", 20, deSnapshot);
