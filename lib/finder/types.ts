/**
 * lib/finder/types.ts — Agent Finder's shapes (D106). Pure, client-safe.
 *
 * An agent here is a licensed real estate professional, never a consumer. Every
 * fact carries where it came from and when. Records live in one loan officer's
 * book and are never pooled; the only cross-book data is the removal list
 * (lib/finder/suppress.ts) and public state files (platform events).
 */

/** Where a fact came from. `own_*` are the loan officer's own data; `vendor_*` their own subscription. */
export const SOURCE_IDS = [
  "own_loans",
  "own_contacts",
  "vendor_retr",
  "vendor_mmi",
  "vendor_modex",
  "ca_dre_mlo",
  // D106.1 public state files: real estate license lists, new-licensee feeds and loan officer lists.
  "tx_trec",
  "tx_trec_apps",
  "ca_dre",
  "ca_dre_new",
  "ny_dos",
  "co_dre",
  "ct_dcp",
  "de_dpr",
  "fl_dbpr",
  "ct_dob_mlo",
  "fl_ofr_mlo",
  "ny_dfs_mlo",
  // Reserved (D106.1 and later): off until a key, contract or counsel says yes.
  "de_osbc_mlo",
  "hi_dfi_mlo",
  "state_re_files",
  "nmls_b2b",
  "recorded_loans",
  "apollo",
  "google_places",
  "meta_ads",
  "mail_contacts",
  "agent_m8",
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const VENDORS = ["retr", "mmi", "modex"] as const;
export type VendorId = (typeof VENDORS)[number];
export const vendorSource = (v: VendorId) => `vendor_${v}` as SourceId;
export const isVendorSource = (s: string) => s.startsWith("vendor_");

export const EVENT_KINDS = [
  "new_licensee",
  "firm_change",
  "status_change",
  "disappeared",
  "new_in_state",
  "lo_company_change",
  "lo_inactive",
  "loyalty_shift",
  "dormant_partner",
  "new_partner",
] as const;
export type FinderEventKind = (typeof EVENT_KINDS)[number];

/**
 * One change, with its source and the date it happened (YYYY-MM-DD).
 * `derived` events are re-worked out from the book on every sync; `delivery`
 * events came in with a vendor record; `platform` events come from a public
 * state file and are about a license, not a book (ownerUserId "platform").
 */
export type FinderEvent = {
  id: string;
  ownerUserId: string;
  agentId: string | null;
  /** For platform events: whose license changed ("lo" = a loan officer's NMLS id; "agent" = "<ST>:<license>"). */
  subject: { kind: "agent" | "lo"; key: string } | null;
  kind: FinderEventKind;
  at: string;
  source: SourceId;
  origin: "derived" | "delivery" | "platform";
  detail: {
    from?: string | null;
    to?: string | null;
    count?: number;
    days?: number;
    loName?: string | null;
    state?: string | null;
    /** D106.1 public files: the licensee's name as the file has it (for matching by name, state and firm). */
    name?: string | null;
    /** D106.1 public files: the brokerage or sponsoring company on the record when it changed (for matching by name and firm). */
    firm?: string | null;
    /** D106.1: the business city, only where the file gives a business address (New York). */
    city?: string | null;
    /** D106.1 `new_in_state`: the license in the other state ("<ST>:<number>"), matched by name. */
    fromKey?: string | null;
    /** D106.1: "applied" (a license application, not yet a license) or "withdrawn" (a New York loan officer application withdrawn). */
    note?: "applied" | "withdrawn" | null;
    /** D106.1: joined to this agent by name, state and firm (or a loan officer by name and company), not by license number. */
    matched?: "name" | null;
  };
};

/** A business contact detail, with where and when it was seen. Home addresses and family details are never kept. */
export type DetailField = "email" | "phone" | "firm" | "license" | "city";
export type Detail = { field: DetailField; value: string; source: SourceId; at: string };

/** A closed loan of yours the agent was on. Borrower details are never kept here: only "a client of yours". */
export type Closing = { contactId: string | null; loanId: string | null; closedOn: string; side: "buyer" | "seller"; firm: string | null; source: SourceId };

/** What the loan officer's own vendor feed says (12 months), LO only. */
export type PartnerLo = { name: string; nmls: string | null; company: string | null; loans: number };
export type VendorStats = {
  vendor: VendorId;
  at: string;
  firm: string | null;
  buyerUnits: number | null;
  sellerUnits: number | null;
  buyerVolume: number | null;
  sellerVolume: number | null;
  partnerLoanCount: number | null;
  partnerLos: PartnerLo[];
  loansByType: Record<string, number>;
};

export type FinderAgent = {
  id: string;
  ownerUserId: string;
  firstName: string;
  lastName: string;
  firm: string | null;
  licenseState: string | null;
  licenseNumber: string | null;
  /** "<ST>:<license>" in capitals with spaces dropped, for the removal list. */
  licenseKey: string | null;
  /** sha256 of each lower-cased email seen, for the removal list. */
  emailHashes: string[];
  city: string | null;
  state: string | null;
  details: Detail[];
  /** "Wrong? Remove": a detail the loan officer removed stays removed when it comes in again. */
  removed: { field: DetailField; value: string }[];
  closings: Closing[];
  vendor: VendorStats | null;
  vendorPrev: VendorStats | null;
  /** Fields the vendor sent that Agent Finder doesn't read; shown to this loan officer only, never to AI. */
  vendorRaw: Record<string, string> | null;
  sources: SourceId[];
  contactId: string | null;
  /** D106.1: the public-file records (platform event subjects) this agent was found through. */
  publicKeys?: string[];
  /** D106.1: public-file records joined to this agent by name, state and brokerage (no license in common); their facts say "Matched by name". */
  nameKeys?: string[];
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
};

/** One agent as a loan file or import names them (Closing Disclosure page 5). */
export type LoanAgent = { side: "buyer" | "seller"; name: string; firm: string | null; license: string | null; licenseState: string | null; email: string | null; phone: string | null };

export type Coverage = "good" | "partial" | "own";
