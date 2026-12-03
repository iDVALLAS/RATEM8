/**
 * lib/finder/examples.ts — Agent Finder's example mode (D106, like D82's lead sources). Pure.
 *
 * Invented agents (example.com addresses, 555-01xx phones) shown, each marked EXAMPLE, only while a
 * book has no agents of its own and no vendor feed. Example and real cards are never mixed: the page
 * shows one or the other. Only app/mlo/finder/FinderSections.tsx may import this file (a test checks).
 */
import type { FinderAgent, FinderEvent, FinderEventKind, SourceId, VendorStats } from "./types";

/** The day the examples are dated from, so they always read the same. */
export const EXAMPLE_NOW = new Date("2026-12-01T17:00:00Z");
const OWNER = "example";

type Ex = { id: string; first: string; last: string; firm: string; city: string; state: string; buyers?: number; before?: number; volume?: number; closings?: string[]; events: [FinderEventKind, string, SourceId, FinderEvent["detail"]][]; los?: { name: string; company: string; loans: number }[] };

const EXAMPLES: Ex[] = [
  { id: "ex-dana", first: "Dana", last: "Whitfield", firm: "Summit Realty", city: "Bellevue", state: "WA", buyers: 31, before: 24, volume: 22.4, closings: ["2025-06-20", "2026-03-14"], los: [{ name: "Example Loan Officer A", company: "Lakeline Mortgage", loans: 9 }, { name: "Example Loan Officer B", company: "Cedar Home Loans", loans: 4 }], events: [["lo_inactive", "2026-11-17", "nmls_b2b", { count: 9, loName: "Example Loan Officer A" }], ["firm_change", "2026-10-28", "vendor_retr", { from: "Lakeline Realty", to: "Summit Realty" }]] },
  { id: "ex-marcus", first: "Marcus", last: "Oyelaran", firm: "Hudson Key Properties", city: "Brooklyn", state: "NY", buyers: 22, before: 9, volume: 15.8, los: [{ name: "Example Loan Officer C", company: "Harborview Lending", loans: 6 }], events: [["new_in_state", "2026-10-02", "state_re_files", { state: "NY" }], ["firm_change", "2026-10-09", "state_re_files", { from: null, to: "Hudson Key Properties" }]] },
  { id: "ex-rosa", first: "Rosa", last: "Delgado", firm: "Queensway Homes", city: "Queens", state: "NY", buyers: 16, before: 6, volume: 10.9, closings: ["2026-02-10"], los: [{ name: "Example Loan Officer E", company: "Borough Mortgage", loans: 3 }], events: [["loyalty_shift", "2026-11-18", "vendor_retr", { from: "Example Loan Officer D", to: "Example Loan Officer E", loName: "Example Loan Officer D" }]] },
  { id: "ex-eli", first: "Eli", last: "Brandt", firm: "Empire Lane Realty", city: "White Plains", state: "NY", buyers: 13, before: 12, volume: 9.1, los: [{ name: "Example Loan Officer F", company: "Westchester Home Loans", loans: 7 }], events: [["lo_company_change", "2026-11-26", "nmls_b2b", { from: "Westchester Home Loans", to: "Example Lending Group", count: 7, loName: "Example Loan Officer F" }]] },
  { id: "ex-nora", first: "Nora", last: "Quinlan", firm: "Cascade Key Realty", city: "Kirkland", state: "WA", closings: ["2025-08-02", "2026-09-30"], events: [["firm_change", "2026-09-30", "own_loans", { from: "Spokane Hills Realty", to: "Cascade Key Realty" }]] },
  { id: "ex-tom", first: "Tom", last: "Alvarez", firm: "Sound Shore Realty", city: "Tacoma", state: "WA", closings: ["2024-09-12", "2025-01-30", "2025-04-18"], events: [["dormant_partner", "2025-10-15", "own_loans", { count: 3, days: 227 }]] },
  { id: "ex-lena", first: "Lena", last: "Park", firm: "Harbor & Pine Realty", city: "Seattle", state: "WA", closings: ["2026-10-21"], events: [["new_partner", "2026-10-21", "own_loans", { count: 1 }]] },
  { id: "ex-ava", first: "Ava", last: "Chen", firm: "Brownstone Realty Group", city: "Brooklyn", state: "NY", events: [["new_licensee", "2026-09-08", "state_re_files", { state: "NY" }]] },
  { id: "ex-priya", first: "Priya", last: "Natarajan", firm: "Northgate Homes", city: "Seattle", state: "WA", buyers: 38, before: 35, volume: 31.5, los: [{ name: "Example Loan Officer G", company: "Pioneer Lending", loans: 27 }], events: [] },
];

function stats(e: Ex, buyers: number | undefined, at: string): VendorStats | null {
  if (buyers === undefined) return null;
  return { vendor: "retr", at, firm: e.firm, buyerUnits: buyers, sellerUnits: Math.round(buyers / 2), buyerVolume: e.volume ? Math.round((e.volume * 1e6 * buyers) / (e.buyers ?? buyers)) : null, sellerVolume: null, partnerLoanCount: e.los?.[0]?.loans ?? null, partnerLos: (e.los ?? []).map((l) => ({ ...l, nmls: null })), loansByType: { conventional: Math.round(buyers * 0.6), fha: Math.round(buyers * 0.25), va: Math.round(buyers * 0.15) } };
}

/** The example book: agents and their events, keyed by agent. */
export function exampleBook(): { agents: FinderAgent[]; events: Map<string, FinderEvent[]> } {
  const at = EXAMPLE_NOW.toISOString();
  const agents: FinderAgent[] = EXAMPLES.map((e) => ({
    id: e.id,
    ownerUserId: OWNER,
    firstName: e.first,
    lastName: e.last,
    firm: e.firm,
    licenseState: e.state,
    licenseNumber: null,
    licenseKey: null,
    emailHashes: [],
    city: e.city,
    state: e.state,
    details: [
      { field: "firm", value: e.firm, source: e.buyers !== undefined ? "vendor_retr" : "own_loans", at: at.slice(0, 10) },
      { field: "email", value: `${e.first.toLowerCase()}@${e.firm.toLowerCase().replace(/[^a-z]/g, "")}.example.com`, source: e.buyers !== undefined ? "vendor_retr" : "own_loans", at: at.slice(0, 10) },
      { field: "phone", value: `+1555555${String(100 + EXAMPLES.indexOf(e) * 7).padStart(4, "0")}`, source: e.buyers !== undefined ? "vendor_retr" : "own_loans", at: at.slice(0, 10) },
    ],
    removed: [],
    closings: (e.closings ?? []).map((d, i) => ({ contactId: `${e.id}-client-${i}`, loanId: null, closedOn: d, side: "buyer", firm: e.firm, source: "own_loans" })),
    vendor: stats(e, e.buyers, at),
    vendorPrev: stats(e, e.before, "2026-06-01T17:00:00Z"),
    vendorRaw: null,
    sources: [...(e.closings?.length ? (["own_loans"] as const) : []), ...(e.buyers !== undefined ? (["vendor_retr"] as const) : [])],
    contactId: null,
    hidden: false,
    createdAt: at,
    updatedAt: at,
  }));
  const events = new Map<string, FinderEvent[]>();
  for (const e of EXAMPLES) {
    events.set(
      e.id,
      e.events.map(([kind, when, source, detail], i) => ({ id: `${e.id}-ev-${i}`, ownerUserId: OWNER, agentId: e.id, subject: null, kind, at: when, source, origin: "derived", detail })),
    );
  }
  return { agents, events };
}
