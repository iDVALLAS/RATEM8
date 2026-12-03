/**
 * lib/finder/sources.ts — every place Agent Finder could get facts from, with its terms (D106). Pure.
 *
 * Each source has a kind, the states it covers, a terms record (whether commercial use is allowed,
 * which contact fields we may keep, how often it refreshes, what it costs, and counsel's status)
 * and a switch. Only own data, the loan officer's own vendor feed and California's public loan
 * officer file run in D106; the rest are reserved and stay off until a key, a contract or
 * counsel says yes. Nothing here is ever scraped: no MLS, association, brokerage, portal or
 * social site, no signing in, no fake accounts.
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
};
export type Source = {
  id: SourceId;
  kind: SourceKind;
  /** Two-letter states, or "all" (all 50 states and DC). */
  states: readonly string[] | "all";
  terms: Terms;
  /** An environment switch that must be exactly "true" (state files), or null when it runs whenever Agent Finder is on. */
  envSwitch: string | null;
  /** Reserved: wired in, never runs in D106. */
  reserved: boolean;
  /** What it can tell us, for the events it may make. */
  events: readonly string[];
};

const OWN: Terms = { commercialUse: "yes", contactFields: "Name, brokerage, license number, business email and phone from your own files", refresh: "Every loan update and import", cost: "Free", counsel: "asked" };
const VENDOR: Terms = { commercialUse: "check", contactFields: "Name, company, email and mobile your vendor sends", refresh: "When your vendor sends a change", cost: "Your own subscription", counsel: "asked" };
const LATER: Terms = { commercialUse: "check", contactFields: "Business contact details only", refresh: "—", cost: "Not decided", counsel: "to_ask" };

export const SOURCES: readonly Source[] = [
  { id: "own_loans", kind: "own_loans", states: "all", terms: OWN, envSwitch: null, reserved: false, events: ["dormant_partner", "new_partner", "firm_change"] },
  { id: "own_contacts", kind: "own_loans", states: "all", terms: OWN, envSwitch: null, reserved: false, events: [] },
  { id: "vendor_retr", kind: "vendor_feed", states: "all", terms: VENDOR, envSwitch: null, reserved: false, events: ["loyalty_shift", "firm_change"] },
  { id: "vendor_mmi", kind: "vendor_feed", states: "all", terms: VENDOR, envSwitch: null, reserved: false, events: ["loyalty_shift", "firm_change"] },
  { id: "vendor_modex", kind: "vendor_feed", states: "all", terms: VENDOR, envSwitch: null, reserved: false, events: ["loyalty_shift", "firm_change"] },
  {
    id: "ca_dre_mlo",
    kind: "state_file",
    states: ["CA"],
    terms: { commercialUse: "yes", contactFields: "Loan officer name, NMLS ID, sponsoring company and status only (no addresses or phones kept)", refresh: "Daily (checked each morning)", cost: "Free", counsel: "asked" },
    envSwitch: "FINDER_CA_MLO",
    reserved: false,
    events: ["lo_company_change", "lo_inactive", "new_licensee"],
  },
  { id: "state_re_files", kind: "state_file", states: ["TX", "CA", "NY", "CO", "CT", "DE", "FL"], terms: { ...LATER, commercialUse: "yes", cost: "Free", refresh: "Daily or weekly, by state" }, envSwitch: null, reserved: true, events: ["new_licensee", "firm_change", "status_change", "disappeared", "new_in_state"] },
  { id: "nmls_b2b", kind: "lookup", states: "all", terms: LATER, envSwitch: null, reserved: true, events: ["lo_company_change", "lo_inactive"] },
  { id: "recorded_loans", kind: "lookup", states: "all", terms: { ...LATER, cost: "Quote" }, envSwitch: null, reserved: true, events: ["loyalty_shift"] },
  { id: "apollo", kind: "lookup", states: "all", terms: LATER, envSwitch: null, reserved: true, events: [] },
  { id: "google_places", kind: "lookup", states: "all", terms: { ...LATER, contactFields: "Brokerage office phone and website (place ID stored only)", cost: "Per lookup" }, envSwitch: null, reserved: true, events: [] },
  { id: "meta_ads", kind: "lookup", states: "all", terms: LATER, envSwitch: null, reserved: true, events: [] },
  { id: "mail_contacts", kind: "lookup", states: "all", terms: { ...LATER, contactFields: "Agents you already email (your consent, your mailbox)", cost: "Free" }, envSwitch: null, reserved: true, events: [] },
  { id: "agent_m8", kind: "partner_portal", states: "all", terms: { ...LATER, commercialUse: "yes", contactFields: "What the agent chooses to share", cost: "Free" }, envSwitch: null, reserved: true, events: ["new_partner"] },
];

export const sourceById = (id: SourceId) => SOURCES.find((s) => s.id === id)!;

/** Whether a state file switch is on (exactly "true"). Own data and vendor feeds don't use a switch. */
export function sourceSwitchOn(s: Source, env: Record<string, string | undefined> = process.env): boolean {
  if (s.reserved) return false;
  return s.envSwitch ? env[s.envSwitch] === "true" : true;
}

export const coversState = (s: Source, st: string) => s.states === "all" || s.states.includes(st);
