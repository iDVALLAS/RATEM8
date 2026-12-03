/**
 * lib/finder/sources.ts — every place Agent Finder could get facts from, with its terms (D106, D106.1). Pure.
 *
 * Each source has a kind, the states it covers, a terms record (whether commercial use is allowed,
 * which contact fields we may keep, how often it refreshes, what it costs, what the publisher states
 * about use, and counsel's status) and a switch. Own data and the loan officer's own vendor feed run
 * whenever Agent Finder is on. Each public state file (D106.1) has its own switch,
 * FINDER_<STATE>_<KIND>="true" (RE = real estate license list, NEW = new licensees or applications,
 * MLO = loan officer list), off until the owner turns it on; the morning run fetches it no more often
 * than the publisher refreshes it (`file.everyDays`). Reserved sources are wired in and never run.
 * Nothing here is ever scraped: no MLS, association, brokerage, portal or social site, no signing in,
 * no fake accounts; every state file is the state's own public download.
 */
import type { SourceId } from "./types";

export type SourceKind = "own_loans" | "vendor_feed" | "state_file" | "lookup" | "partner_portal";
export type Terms = {
  commercialUse: "yes" | "check" | "no";
  /** The contact fields we may keep from it. */
  contactFields: string;
  refresh: string;
  cost: string;
  counsel: "cleared" | "asked" | "to_ask";
  /** D106.1 state files: what the publisher says about using the file, in a line. */
  stated?: string;
};
/** A state file's role: a real estate license list (makes coverage "good"), a feed of new licensees, or a loan officer list. */
export type FileRole = "re_roster" | "re_feed" | "lo_roster" | "lo_feed";
export type FileInfo = {
  role: FileRole;
  /** The publisher's refresh, in days: the morning run fetches no more often. */
  everyDays: number;
  /** Who publishes it and where (shown on the data page). */
  publisher: string;
  page: string;
  /** "confirmed" = the columns were checked against the publisher's own file or column list. */
  layout: "confirmed" | "documented";
  format: string;
};
export type Source = {
  id: SourceId;
  kind: SourceKind;
  /** Two-letter states, or "all" (all 50 states and DC). */
  states: readonly string[] | "all";
  terms: Terms;
  /** An environment switch that must be exactly "true" (state files), or null when it runs whenever Agent Finder is on. */
  envSwitch: string | null;
  /** Reserved: wired in, never runs. */
  reserved: boolean;
  /** What it can tell us, for the events it may make. */
  events: readonly string[];
  /** State files only. */
  file?: FileInfo;
};

const OWN: Terms = { commercialUse: "yes", contactFields: "Name, brokerage, license number, business email and phone from your own files", refresh: "Every loan update and import", cost: "Free", counsel: "asked" };
const VENDOR: Terms = { commercialUse: "check", contactFields: "Name, company, email and mobile your vendor sends", refresh: "When your vendor sends a change", cost: "Your own subscription", counsel: "asked" };
const LATER: Terms = { commercialUse: "check", contactFields: "Business contact details only", refresh: "—", cost: "Not decided", counsel: "to_ask" };

const RE_EVENTS = ["new_licensee", "firm_change", "status_change", "disappeared", "new_in_state"] as const;
const LO_EVENTS = ["lo_company_change", "lo_inactive", "new_licensee"] as const;
const DAILY = "Daily (checked each morning)";
const WEEKLY = "Weekly (checked once a week)";
const MONTHLY = "Monthly (checked once a month)";
const NO_CONTACT = "No phone, email or address is kept.";

/** A public state file: free, off until its switch is "true". */
const file = (id: SourceId, state: string, envSwitch: string, events: readonly string[], contactFields: string, refresh: string, stated: string, info: FileInfo, reserved = false): Source => ({
  id,
  kind: "state_file",
  states: [state],
  terms: { commercialUse: "yes", contactFields, refresh, cost: "Free", counsel: "to_ask", stated },
  envSwitch,
  reserved,
  events,
  file: info,
});

export const SOURCES: readonly Source[] = [
  { id: "own_loans", kind: "own_loans", states: "all", terms: OWN, envSwitch: null, reserved: false, events: ["dormant_partner", "new_partner", "firm_change"] },
  { id: "own_contacts", kind: "own_loans", states: "all", terms: OWN, envSwitch: null, reserved: false, events: [] },
  { id: "vendor_retr", kind: "vendor_feed", states: "all", terms: VENDOR, envSwitch: null, reserved: false, events: ["loyalty_shift", "firm_change"] },
  { id: "vendor_mmi", kind: "vendor_feed", states: "all", terms: VENDOR, envSwitch: null, reserved: false, events: ["loyalty_shift", "firm_change"] },
  { id: "vendor_modex", kind: "vendor_feed", states: "all", terms: VENDOR, envSwitch: null, reserved: false, events: ["loyalty_shift", "firm_change"] },

  // ---- Real estate license lists (D106.1). A state is "good" only while its list is on. ----
  file("tx_trec", "TX", "FINDER_TX_RE", RE_EVENTS, `Name, license number, status, original license date, sponsoring broker and the date that started. TREC withholds phone, email and address. ${NO_CONTACT}`, DAILY, "Texas Open Data Portal; TREC lists it as a high-value data set and states no use limit.", { role: "re_roster", everyDays: 1, publisher: "TREC, the Texas real estate licensing agency", page: "https://data.texas.gov/dataset/Broker-and-Sales-Agent-License-Holder-Information/s7ft-44qi", layout: "confirmed", format: "Open data (CSV pages)" }),
  file("tx_trec_apps", "TX", "FINDER_TX_NEW", ["new_licensee"], `Name and the date the license application was received (the county isn't kept). ${NO_CONTACT}`, DAILY, "Texas Open Data Portal; no use limit stated.", { role: "re_feed", everyDays: 1, publisher: "TREC, the Texas real estate licensing agency", page: "https://data.texas.gov/dataset/Applications-for-Initial-License-Issuance-for-Sale/bf5n-799f", layout: "confirmed", format: "Open data (CSV pages)" }),
  file("ca_dre", "CA", "FINDER_CA_RE", RE_EVENTS, `Name, license number and type, status, original license date and responsible broker. The file's mailing addresses aren't kept. ${NO_CONTACT}`, DAILY, "Free daily file from DRE; the page states a use limit only for the examinee list (Civil Code 1798.61), none for licensee files.", { role: "re_roster", everyDays: 1, publisher: "California Department of Real Estate", page: "https://dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html", layout: "confirmed", format: "Zipped CSV (RE 776 layout)" }),
  file("ca_dre_new", "CA", "FINDER_CA_NEW", ["new_licensee"], `Name, license number, responsible broker and first license date. Mailing addresses aren't kept. ${NO_CONTACT}`, WEEKLY, "Free weekly file from DRE; no use limit stated for licensee files.", { role: "re_feed", everyDays: 7, publisher: "California Department of Real Estate", page: "https://dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html", layout: "confirmed", format: "Excel (.xls)" }),
  file("ny_dos", "NY", "FINDER_NY_RE", RE_EVENTS, "Name, license number and type, business name and business city (active licensees only). No phone or email is in the file.", DAILY, "data.ny.gov; no terms in the dataset. New York's FOIL lets the state withhold home-address lists used for solicitation; this file has business addresses.", { role: "re_roster", everyDays: 1, publisher: "New York Department of State", page: "https://data.ny.gov/d/yg7h-zjbf", layout: "confirmed", format: "Open data (CSV pages)" }),
  file("co_dre", "CO", "FINDER_CO_RE", RE_EVENTS, `Name, license number and type, first issue date and status. The file names no brokerage; its city is the licensee's own and isn't kept. ${NO_CONTACT}`, DAILY, "data.colorado.gov; marked Public Domain.", { role: "re_roster", everyDays: 1, publisher: "Colorado Division of Real Estate", page: "https://data.colorado.gov/d/4zse-6bnw", layout: "confirmed", format: "Open data (CSV pages)" }),
  file("ct_dcp", "CT", "FINDER_CT_RE", RE_EVENTS, `Salespersons: name, license number, status, issue date, supervising broker and the date of the latest change. The street address isn't kept. ${NO_CONTACT}`, DAILY, "data.ct.gov; no use limit stated (no license named).", { role: "re_roster", everyDays: 1, publisher: "Connecticut Department of Consumer Protection", page: "https://data.ct.gov/d/eqtn-rppv", layout: "confirmed", format: "Open data (CSV pages)" }),
  file("de_dpr", "DE", "FINDER_DE_RE", RE_EVENTS, `Name, license number and type (resident and nonresident), issue date and status. No brokerage in the file; city and ZIP aren't kept. ${NO_CONTACT}`, WEEKLY, "data.delaware.gov; marked Public Domain.", { role: "re_roster", everyDays: 7, publisher: "Delaware Division of Professional Regulation", page: "https://data.delaware.gov/d/pjnv-eaih", layout: "confirmed", format: "Open data (CSV pages)" }),
  file("fl_dbpr", "FL", "FINDER_FL_RE", RE_EVENTS, `Name, license number, rank, status and its date, original license date and the employing broker. Mailing addresses aren't kept. ${NO_CONTACT}`, WEEKLY, "DBPR's weekly download; the link is DBPR's public records ReadMe/Disclaimer, for counsel to read.", { role: "re_roster", everyDays: 7, publisher: "Florida DBPR, Division of Real Estate", page: "https://www2.myfloridalicense.com/public-records-read-medisclaimer/", layout: "confirmed", format: "CSV, no header row (DBPR layout)" }),

  // ---- Loan officer lists: "their loan partner left or changed company" ----
  {
    id: "ca_dre_mlo",
    kind: "state_file",
    states: ["CA"],
    terms: { commercialUse: "yes", contactFields: "Loan officer name, NMLS ID, sponsoring company and status only (no addresses or phones kept)", refresh: DAILY, cost: "Free", counsel: "asked", stated: "Free daily file from DRE; no use limit stated for licensee files." },
    envSwitch: "FINDER_CA_MLO",
    reserved: false,
    events: LO_EVENTS,
    file: { role: "lo_roster", everyDays: 1, publisher: "California Department of Real Estate", page: "https://dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html", layout: "confirmed", format: "Excel (.xls)" },
  },
  file("ct_dob_mlo", "CT", "FINDER_CT_MLO", LO_EVENTS, "Loan officer name, NMLS ID, sponsoring company and license status only.", DAILY, "Free from the Department of Banking; no use limit stated.", { role: "lo_roster", everyDays: 1, publisher: "Connecticut Department of Banking", page: "https://portal.ct.gov/DOB/Consumer-Credit-Licenses/Consumer-Credit-Licenses/Mortgage-Loan-Originators-Licensed-in-Connecticut", layout: "confirmed", format: "Excel (.xlsx)" }),
  file("fl_ofr_mlo", "FL", "FINDER_FL_MLO", ["lo_inactive", "new_licensee"], "Loan officer name, NMLS ID, status and its date only. The file's addresses and phones are never read, kept or shown.", MONTHLY, "Free from the Office of Financial Regulation; no use terms stated.", { role: "lo_roster", everyDays: 30, publisher: "Florida Office of Financial Regulation", page: "https://flofr.gov/education/public-information/registration-data-download", layout: "confirmed", format: "Three zipped CSVs" }),
  file("ny_dfs_mlo", "NY", "FINDER_NY_MLO", ["lo_inactive", "new_licensee"], "Loan officer name, NMLS ID and the date of a New York license application or its withdrawal. The applicant's city and state aren't kept.", WEEKLY, "DFS Weekly Bulletin, a public notice; no use terms stated.", { role: "lo_feed", everyDays: 7, publisher: "New York Department of Financial Services", page: "https://www.dfs.ny.gov/reports-and-publications/weekly-bulletins", layout: "confirmed", format: "Web page (weekly bulletin)" }),
  file("de_osbc_mlo", "DE", "FINDER_DE_MLO", ["lo_inactive"], "Loan officer name and NMLS ID (approved only).", WEEKLY, "Free from Delaware's state banking office (OSBC); no use terms stated.", { role: "lo_roster", everyDays: 7, publisher: "Delaware OSBC, the state banking office", page: "https://banking.delaware.gov/delaware-approved-mortgage-loan-originators/", layout: "documented", format: "PDF, about 150 pages" }, true),
  file("hi_dfi_mlo", "HI", "FINDER_HI_MLO", ["lo_company_change", "lo_inactive"], "Loan officer name and NMLS ID; the sponsoring company's phone and email aren't kept.", "Every few months", "Free from the Division of Financial Institutions; no use terms stated.", { role: "lo_roster", everyDays: 30, publisher: "Hawaii Division of Financial Institutions", page: "https://cca.hawaii.gov/dfi/", layout: "documented", format: "PDF" }, true),

  { id: "state_re_files", kind: "state_file", states: ["VA", "AZ", "NV", "MI", "KS", "WV", "MO"], terms: { ...LATER, commercialUse: "check", cost: "Free", refresh: "Weekly or monthly, by state" }, envSwitch: null, reserved: true, events: RE_EVENTS },
  { id: "nmls_b2b", kind: "lookup", states: "all", terms: LATER, envSwitch: null, reserved: true, events: ["lo_company_change", "lo_inactive"] },
  { id: "recorded_loans", kind: "lookup", states: "all", terms: { ...LATER, cost: "Quote" }, envSwitch: null, reserved: true, events: ["loyalty_shift"] },
  { id: "apollo", kind: "lookup", states: "all", terms: LATER, envSwitch: null, reserved: true, events: [] },
  { id: "google_places", kind: "lookup", states: "all", terms: { ...LATER, contactFields: "Brokerage office phone and website (place ID stored only)", cost: "Per lookup" }, envSwitch: null, reserved: true, events: [] },
  { id: "meta_ads", kind: "lookup", states: "all", terms: LATER, envSwitch: null, reserved: true, events: [] },
  { id: "mail_contacts", kind: "lookup", states: "all", terms: { ...LATER, contactFields: "Agents you already email (your consent, your mailbox)", cost: "Free" }, envSwitch: null, reserved: true, events: [] },
  // D113: on. An agent who joins Agent M8 through you shows here with what they typed on the join page (lib/partners/join.ts).
  { id: "agent_m8", kind: "partner_portal", states: "all", terms: { commercialUse: "yes", contactFields: "What the agent chooses to share", refresh: "When they join", cost: "Free", counsel: "asked" }, envSwitch: null, reserved: false, events: [] },
];

export const sourceById = (id: SourceId) => SOURCES.find((s) => s.id === id)!;

/** Whether a state file switch is on (exactly "true"). Own data and vendor feeds don't use a switch. */
export function sourceSwitchOn(s: Source, env: Record<string, string | undefined> = process.env): boolean {
  if (s.reserved) return false;
  return s.envSwitch ? env[s.envSwitch] === "true" : true;
}

export const coversState = (s: Source, st: string) => s.states === "all" || s.states.includes(st);

/** The public state files with an adapter (not reserved), in the data page's order. */
export const STATE_FILES = SOURCES.filter((s) => s.kind === "state_file" && s.file);
/** A fact from a public state file (agents found that way are rebuilt from the files on every sync). */
export const isStateFile = (id: SourceId) => sourceById(id)?.kind === "state_file";
