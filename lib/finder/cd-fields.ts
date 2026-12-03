/**
 * lib/finder/cd-fields.ts — the ONE place that reads the agents on a loan (D106). Pure, client-safe.
 *
 * The Closing Disclosure's page 5 ("Contact Information") lists the buyer's and the seller's
 * real estate broker: the firm, a contact name, the contact's state license ID, email and phone.
 * Loan systems carry the same people as file contacts (Encompass "File Contacts" BUYERS_AGENT /
 * SELLERS_AGENT; LendingPad and ARIVE as buyer/seller agent fields, ARIVE through a Zapier
 * "loan update"). Imports carry them as "Buyer Agent" / "Seller Agent" / "Listing Agent" columns.
 * All three read through here, so the mapping is kept in one place.
 *
 * Only business contact details are read. Nothing about the borrower is.
 */
import { cleanEmail, cleanState, toE164 } from "@/lib/contacts/normalize";
import type { LoanAgent } from "./types";

export type LoanAgentPart = "Name" | "Firm" | "License" | "Email" | "Phone";
export const LOAN_AGENT_FIELDS = {
  buyerAgentName: "Buyer's agent name",
  buyerAgentFirm: "Buyer's agent brokerage",
  buyerAgentLicense: "Buyer's agent license number",
  buyerAgentEmail: "Buyer's agent email",
  buyerAgentPhone: "Buyer's agent phone",
  sellerAgentName: "Seller's agent name",
  sellerAgentFirm: "Seller's agent brokerage",
  sellerAgentLicense: "Seller's agent license number",
  sellerAgentEmail: "Seller's agent email",
  sellerAgentPhone: "Seller's agent phone",
} as const;
export type LoanAgentField = keyof typeof LOAN_AGENT_FIELDS;
export const isLoanAgentField = (f: string): f is LoanAgentField => f in LOAN_AGENT_FIELDS;

const BUYER = /\b(buyer'?s?|purchaser'?s?)\b|\(b\)/;
const SELLER = /\b(seller'?s?|listing|list)\b|\(s\)/;
const ROLE = /\b(agent|realtor|broker|brokerage|real estate)\b/;

/**
 * Which loan-agent field an import column header feeds, or null. A side word (buyer's / seller's / listing,
 * or the Closing Disclosure's "(B)" / "(S)") plus an agent word is needed; a bare "Realtor" column is the buyer's.
 */
export function loanAgentFieldOf(header: string): LoanAgentField | null {
  const h = header.trim().toLowerCase().replace(/[_]+/g, " ");
  const buyer = BUYER.test(h);
  const seller = SELLER.test(h);
  let side: "buyer" | "seller" | null = null;
  if (buyer && !seller) side = "buyer";
  else if (seller && !buyer) side = "seller";
  else if (!buyer && !seller && /^realtor'?s?\b/.test(h)) side = "buyer";
  if (!side || !(ROLE.test(h) || /^realtor/.test(h))) return null;
  let part: LoanAgentPart;
  if (/e-?mail/.test(h)) part = "Email";
  else if (/phone|mobile|\bcell\b|\btel\b/.test(h)) part = "Phone";
  else if (/licen[cs]e|\blic\b|\bnmls\b|\bst id\b|\bid\b|#/.test(h)) part = "License";
  else if (/\b(firm|brokerage|company|office)\b/.test(h) || (/\b(real estate )?broker\b/.test(h) && !/\b(agent|realtor|contact|name)\b/.test(h))) part = "Firm";
  else part = "Name";
  return `${side}Agent${part}` as LoanAgentField;
}

/** True when a header names a loan's agent (it then feeds only a loan-agent field, never the client's own name, phone or email). */
export const isLoanAgentHeader = (header: string) => loanAgentFieldOf(header) !== null;

const clip = (s: string | null | undefined, n: number) => (s ?? "").trim().replace(/\s+/g, " ").slice(0, n);
const licenseOf = (raw: string | null | undefined) => clip(raw, 40).replace(/^(lic(ense)?\.?\s*(no\.?|number|#)?\s*:?\s*)/i, "") || null;

/** One agent from its parts, cleaned; null when there's no name or firm to go by. */
export function loanAgentFrom(side: "buyer" | "seller", p: { name?: string | null; firm?: string | null; license?: string | null; licenseState?: string | null; email?: string | null; phone?: string | null }): LoanAgent | null {
  const name = clip(p.name, 120);
  const firm = clip(p.firm, 120) || null;
  if (!name && !firm) return null;
  // A "license" that's really an NMLS id or a placeholder isn't kept as the state license.
  const lic = licenseOf(p.license);
  return {
    side,
    name,
    firm,
    license: lic && /\d/.test(lic) && !/^0+$/.test(lic) ? lic : null,
    licenseState: cleanState(p.licenseState ?? undefined),
    email: cleanEmail(p.email ?? undefined),
    phone: toE164(p.phone ?? undefined),
  };
}

/** An import row: the ten loan-agent cells by field. */
export function loanAgentsFromCells(cell: (f: LoanAgentField) => string, rowState: string | null): LoanAgent[] {
  const out: LoanAgent[] = [];
  for (const side of ["buyer", "seller"] as const) {
    const a = loanAgentFrom(side, { name: cell(`${side}AgentName`), firm: cell(`${side}AgentFirm`), license: cell(`${side}AgentLicense`), email: cell(`${side}AgentEmail`), phone: cell(`${side}AgentPhone`), licenseState: rowState });
    if (a) out.push(a);
  }
  return out;
}

// ---- Loan systems ----

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Key prefixes per side, longest first; `bare` is what the prefix alone names (an agent's name, or the CD's broker firm). */
const PREFIXES: { p: string; side: "buyer" | "seller"; bare: "name" | "firm" }[] = [
  { p: "realestatebrokerbuyer", side: "buyer", bare: "firm" },
  { p: "realestatebrokerseller", side: "seller", bare: "firm" },
  { p: "buyersrealestatebroker", side: "buyer", bare: "firm" },
  { p: "sellersrealestatebroker", side: "seller", bare: "firm" },
  { p: "realestatebrokerb", side: "buyer", bare: "firm" },
  { p: "realestatebrokers", side: "seller", bare: "firm" },
  { p: "buyersagent", side: "buyer", bare: "name" },
  { p: "sellersagent", side: "seller", bare: "name" },
  { p: "buyeragent", side: "buyer", bare: "name" },
  { p: "selleragent", side: "seller", bare: "name" },
  { p: "listingagent", side: "seller", bare: "name" },
  { p: "listagent", side: "seller", bare: "name" },
  { p: "buyersrealtor", side: "buyer", bare: "name" },
  { p: "buyerrealtor", side: "buyer", bare: "name" },
  { p: "sellersrealtor", side: "seller", bare: "name" },
  { p: "sellerrealtor", side: "seller", bare: "name" },
  { p: "buyersbroker", side: "buyer", bare: "firm" },
  { p: "buyerbroker", side: "buyer", bare: "firm" },
  { p: "sellersbroker", side: "seller", bare: "firm" },
  { p: "sellerbroker", side: "seller", bare: "firm" },
];
const SUFFIX: Record<string, "name" | "firm" | "license" | "licenseState" | "email" | "phone"> = {
  name: "name", fullname: "name", contactname: "name", contact: "name", agentname: "name",
  firm: "firm", firmname: "firm", brokerage: "firm", brokeragename: "firm", company: "firm", companyname: "firm", office: "firm", broker: "firm", brokername: "firm",
  license: "license", licenseid: "license", licensenumber: "license", licenseno: "license", stlicenseid: "license", statelicenseid: "license", contactlicenseid: "license", contactstlicenseid: "license", personallicensenumber: "license", contactnmlsidstlicenseid: "license",
  licensestate: "licenseState", licensestatecode: "licenseState",
  email: "email", emailaddress: "email", contactemail: "email",
  phone: "phone", phonenumber: "phone", cell: "phone", cellphone: "phone", mobile: "phone", mobilephone: "phone", contactphone: "phone", officephone: "phone", businessphone: "phone",
};

type Parts = { name?: string; firm?: string; license?: string; licenseState?: string; email?: string; phone?: string };

function fieldParts(flat: Record<string, string>): Record<"buyer" | "seller", Parts> {
  const sides: Record<"buyer" | "seller", Parts> = { buyer: {}, seller: {} };
  for (const [rawKey, v] of Object.entries(flat)) {
    const k = norm(rawKey);
    if (!v) continue;
    const pre = PREFIXES.find((x) => k.startsWith(x.p));
    if (!pre) continue;
    const rest = k.slice(pre.p.length);
    const part = rest === "" ? pre.bare : SUFFIX[rest];
    if (part) sides[pre.side][part] ??= v;
  }
  return sides;
}

/** Flat loan-system fields (any nesting already flattened, keys as sent): the buyer's and seller's agents. */
export function loanAgentsFromFields(flat: Record<string, string>): LoanAgent[] {
  const sides = fieldParts(flat);
  return (["buyer", "seller"] as const).map((s) => loanAgentFrom(s, sides[s])).filter((a): a is LoanAgent => !!a);
}

/** Encompass-style file contacts: [{ contactType: "BUYERS_AGENT", name: <firm>, contactName, email, phone, license }]. */
export function loanAgentsFromContacts(list: unknown): LoanAgent[] {
  if (!Array.isArray(list)) return [];
  const out: LoanAgent[] = [];
  for (const raw of list.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const o: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string" || typeof v === "number") o[norm(k)] = String(v).trim();
      else if (v && typeof v === "object" && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) if (typeof v2 === "string" || typeof v2 === "number") o[norm(k) + norm(k2)] ??= String(v2).trim();
    }
    const type = (o.contacttype ?? o.type ?? o.role ?? "").toLowerCase().replace(/[^a-z]/g, "");
    const side = /^(buyers?agent|buyersrealestatebroker|buyerbroker|sellingagent)$/.test(type) ? "buyer" : /^(sellers?agent|listingagent|sellersrealestatebroker|sellerbroker)$/.test(type) ? "seller" : null;
    if (!side) continue;
    const person = o.contactname || o.agentname || o.fullname || [o.firstname, o.lastname].filter(Boolean).join(" ");
    const a = loanAgentFrom(side, {
      name: person || "",
      firm: person ? o.name || o.companyname || o.company || o.brokerage : o.companyname || o.company || o.brokerage,
      license: o.license || o.licensenumber || o.licenselicensenumber || o.personallicensenumber || o.contactlicenseid || o.stlicenseid,
      licenseState: o.licensestate || o.licenselicensestate,
      email: o.email || o.contactemail || o.emailaddress,
      phone: o.phone || o.cellphone || o.businessphone || o.officephone || o.contactphone,
    });
    if (a) out.push(a);
  }
  return out;
}

/** Everything a loan update names: file contacts first, then flat fields; one agent per side. */
export function loanAgentsFromPayload(raw: unknown, flat: Record<string, string>): LoanAgent[] {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const lists = [o.contacts, o.fileContacts, o.FileContacts, (o.loan as Record<string, unknown> | undefined)?.contacts];
  const contacts = lists.flatMap((l) => loanAgentsFromContacts(l));
  const parts = fieldParts(flat);
  const out: LoanAgent[] = [];
  for (const side of ["buyer", "seller"] as const) {
    const mine = contacts.filter((a) => a.side === side);
    const p = parts[side];
    // The fields alone (they may carry only an email or a phone for the agent the file contacts name).
    const fromFields = loanAgentFrom(side, { name: p.name || mine.find((a) => a.name)?.name || "", firm: p.firm || mine.find((a) => a.firm)?.firm || "", license: p.license, licenseState: p.licenseState, email: p.email, phone: p.phone });
    const all = [...mine, ...(fromFields ? [fromFields] : [])];
    if (!all.length) continue;
    // Merge the parts: the first one with a name wins, blanks filled from the rest.
    const base = { ...(all.find((a) => a.name) ?? all[0]) };
    for (const m of all) for (const k of ["firm", "license", "licenseState", "email", "phone"] as const) base[k] ??= m[k];
    out.push(base);
  }
  return out;
}
