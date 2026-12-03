/**
 * lib/finder/vendor.ts — one agent record from the loan officer's own RETR, MMI or Modex account (D106). Pure.
 *
 * Fields are read loosely (case, spaces and underscores ignored), following the fields RETR
 * sends to CRMs: name, company, email, mobile, buyer and seller counts and volumes, partner
 * loan count, the partner loan officers used and loan counts by type. Anything else is kept
 * as written in `raw` for this loan officer only (never shown to anyone else, never sent to AI).
 */
import { cleanEmail, cleanState, splitName, toE164 } from "@/lib/contacts/normalize";
import type { PartnerLo, VendorId, VendorStats } from "./types";

export type VendorAgent = {
  externalId: string | null;
  firstName: string;
  lastName: string;
  firm: string | null;
  email: string | null;
  phone: string | null;
  licenseNumber: string | null;
  licenseState: string | null;
  city: string | null;
  state: string | null;
  stats: VendorStats;
  raw: Record<string, string>;
};

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
const KEYS = {
  externalId: ["id", "agentid", "retrid", "mmiid", "modexid", "externalid", "recordid"],
  fullName: ["name", "agentname", "fullname", "agent", "agentfullname"],
  firstName: ["firstname", "agentfirstname", "fname"],
  lastName: ["lastname", "agentlastname", "lname"],
  firm: ["company", "brokerage", "brokeragename", "office", "officename", "companyname", "agentcompany", "firm"],
  email: ["email", "agentemail", "emailaddress", "workemail"],
  phone: ["mobile", "mobilephone", "cell", "cellphone", "phone", "agentphone", "phonenumber", "officephone"],
  licenseNumber: ["license", "licensenumber", "licenseno", "licenseid", "agentlicense", "statelicense"],
  licenseState: ["licensestate", "licensestatecode"],
  city: ["city", "officecity"],
  state: ["state", "officestate", "statecode"],
  buyerUnits: ["buyercount", "buyerdeals", "buyerunits", "buyersidecount", "buyersideunits", "buyertransactions", "buysidecount", "buyers", "buyerclosings"],
  sellerUnits: ["sellercount", "sellerdeals", "sellerunits", "sellersidecount", "sellersideunits", "listingcount", "listingunits", "listsidecount", "sellers", "sellerclosings"],
  buyerVolume: ["buyervolume", "buyersidevolume", "buyerdollarvolume", "buysidevolume"],
  sellerVolume: ["sellervolume", "sellersidevolume", "listingvolume", "sellerdollarvolume"],
  partnerLoanCount: ["partnerloancount", "partnerloans", "loanswithpartner", "toppartnerloans", "partnerloancountlast12months"],
  partnerLos: ["partnerlosused", "partnerlos", "partnerloanofficers", "loanofficers", "loanofficersused", "partnerlo", "lenderpartners"],
} as const;
type Key = keyof typeof KEYS;
const KNOWN = new Set<string>(Object.values(KEYS).flat());
const TYPE_KEY = /^(loancount|loans|count)?(conventional|conv|fha|va|usda|jumbo|nonqm|heloc|other)(loans?|count|loancount|units)?$/;

const num = (s: string | undefined) => {
  if (s === undefined || s === "") return null;
  const v = Number(String(s).replace(/[$,\s]/g, ""));
  return Number.isFinite(v) && v >= 0 ? v : null;
};

/** "Ann Lee (123456) - Acme Mortgage: 5; Bo Park: 2" (an NMLS ID in brackets), or an array of objects. */
export function readPartnerLos(v: unknown): PartnerLo[] {
  const out: PartnerLo[] = [];
  const push = (name: string, nmls: string | null, company: string | null, loans: number | null) => {
    const n = name.trim().replace(/\s+/g, " ").slice(0, 120);
    if (!n) return;
    out.push({ name: n, nmls: nmls && /^\d{3,10}$/.test(nmls) ? nmls : null, company: company?.trim().slice(0, 120) || null, loans: loans ?? 1 });
  };
  if (Array.isArray(v)) {
    for (const x of v.slice(0, 25)) {
      if (typeof x === "string") out.push(...readPartnerLos(x));
      else if (x && typeof x === "object") {
        const o: Record<string, string> = {};
        for (const [k, val] of Object.entries(x as Record<string, unknown>)) if (typeof val === "string" || typeof val === "number") o[norm(k)] = String(val);
        push(o.name ?? o.loanofficer ?? o.loname ?? o.fullname ?? "", o.nmls ?? o.nmlsid ?? o.nmlsnumber ?? null, o.company ?? o.lender ?? o.companyname ?? null, num(o.loans ?? o.count ?? o.loancount ?? o.units ?? undefined));
      }
    }
  } else if (typeof v === "string") {
    for (const part of v.split(/[;\n|]/).slice(0, 25)) {
      const m = part.match(/^\s*([^():\-–]+?)\s*(?:\((?:nmls\s*#?\s*)?(\d{3,10})\))?\s*(?:[-–]\s*([^:]+?))?\s*(?::\s*(\d+))?\s*$/i);
      if (m) push(m[1], m[2] ?? null, m[3] ?? null, m[4] ? Number(m[4]) : null);
    }
  }
  return out.sort((a, b) => b.loans - a.loans || a.name.localeCompare(b.name)).slice(0, 10);
}

/** One vendor record, or null when it names nobody. */
export function readVendorAgent(rawIn: unknown, vendor: VendorId, at: string): VendorAgent | null {
  if (!rawIn || typeof rawIn !== "object" || Array.isArray(rawIn)) return null;
  const flat: Record<string, string> = {};
  const raw: Record<string, string> = {};
  let partnerRaw: unknown;
  const walk = (o: Record<string, unknown>, depth: number) => {
    for (const [k, v] of Object.entries(o)) {
      const nk = norm(k);
      if ((KEYS.partnerLos as readonly string[]).includes(nk) && (Array.isArray(v) || typeof v === "string")) {
        partnerRaw ??= v;
        continue;
      }
      if (v && typeof v === "object" && !Array.isArray(v) && depth < 2) walk(v as Record<string, unknown>, depth + 1);
      else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        const val = String(v).trim();
        if (KNOWN.has(nk) || TYPE_KEY.test(nk)) flat[nk] ??= val;
        else if (Object.keys(raw).length < 40) raw[k.slice(0, 60)] = val.slice(0, 200);
      }
    }
  };
  walk(rawIn as Record<string, unknown>, 0);
  const get = (k: Key) => KEYS[k].map((x) => flat[x]).find((v) => v !== undefined && v !== "") ?? "";
  let first = get("firstName");
  let last = get("lastName");
  if (!first && !last) [first, last] = splitName(get("fullName"));
  const firm = get("firm").slice(0, 120) || null;
  if (!first && !last) return null;
  const loansByType: Record<string, number> = {};
  for (const [k, v] of Object.entries(flat)) {
    const m = k.match(TYPE_KEY);
    const n = num(v);
    if (m && n !== null && !(KNOWN as Set<string>).has(k)) loansByType[m[2] === "conv" ? "conventional" : m[2]] = n;
  }
  // Raw values are capped so one record can't grow the book without limit.
  let size = 0;
  for (const k of Object.keys(raw)) {
    size += k.length + raw[k].length;
    if (size > 4000) delete raw[k];
  }
  return {
    externalId: get("externalId").slice(0, 80) || null,
    firstName: first.slice(0, 60),
    lastName: last.slice(0, 80),
    firm,
    email: cleanEmail(get("email")),
    phone: toE164(get("phone")),
    licenseNumber: get("licenseNumber").slice(0, 40) || null,
    licenseState: cleanState(get("licenseState")),
    city: get("city").slice(0, 60) || null,
    state: cleanState(get("state")),
    stats: {
      vendor,
      at,
      firm,
      buyerUnits: num(get("buyerUnits")),
      sellerUnits: num(get("sellerUnits")),
      buyerVolume: num(get("buyerVolume")),
      sellerVolume: num(get("sellerVolume")),
      partnerLoanCount: num(get("partnerLoanCount")),
      partnerLos: readPartnerLos(partnerRaw),
      loansByType,
    },
    raw,
  };
}

/** A delivery: one record, an array, or `{ agents: [...] }` / `{ data: [...] }`. At most 100 a delivery. */
export function vendorRecords(body: unknown): unknown[] {
  if (Array.isArray(body)) return body.slice(0, 100);
  if (body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    for (const k of ["agents", "data", "records", "items", "contacts"]) if (Array.isArray(o[k])) return (o[k] as unknown[]).slice(0, 100);
    return [body];
  }
  return [];
}
