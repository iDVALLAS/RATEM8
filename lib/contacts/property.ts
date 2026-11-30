/**
 * lib/contacts/property.ts — subject properties, other properties and a
 * contact's own fields (D95). Client-safe and pure.
 *
 * The owner's file had Subject Property Address / City / State / Zip Code
 * columns, and they landed in the mailing address (City in notes). The
 * subject property is the home the loan was on, so it lives on the loan
 * (`Contact.loan.subject`), apart from where the person lives and gets mail
 * (`street` / `city` / `state` / `zip`). One person can have several homes:
 * `Contact.properties` holds the others (an investment, a second home, one
 * they sold), each with its kind.
 *
 * The send gate reads only the mailing `state` (calling hours, licensing,
 * state rules). A subject property's state is information only and never
 * fills the mailing state on its own.
 *
 * `Contact.details` are the loan officer's own fields: a column made into
 * "its own field" on import (the "+" on Check columns), or one added by hand,
 * kept as a labelled value. Information only: the gate never reads them.
 * Private columns (SSN, birth date, account numbers) and protected traits are
 * never one.
 */
import { cleanState } from "./normalize";

export type Address = { street: string | null; city: string | null; state: string | null; zip: string | null };
export const PROPERTY_KINDS = ["home", "subject", "investment", "second_home", "sold", "other"] as const;
export type PropertyKind = (typeof PROPERTY_KINDS)[number];
/** One of a person's other properties. `id` keeps a remove button pointed at the right one. */
export type Property = Address & { id: string; kind: PropertyKind };
/** The loan officer's own field: a label (the column's title) and its value. */
export type CustomDetail = { label: string; value: string };

export const MAX_DETAILS = 30;
export const MAX_DETAIL_LABEL = 60;
export const MAX_DETAIL_VALUE = 200;
export const MAX_PROPERTIES = 10;

/**
 * A header about the subject property ("Subject Property City", "Collateral
 * Address", "Property State"). Such a column never feeds the mailing address.
 * A "Mailing …" header is never one; "Property Type" and "Property Use" are
 * the loan's own fields, not an address.
 */
export const SUBJECT_HEADER = /\b(subject|collateral)\b|\bproperty\s*(address|addr|street|line ?1|city|town|state|st|zip|zip ?code|postal( code)?)\b/i;
export const isSubjectHeader = (header: string) => SUBJECT_HEADER.test(header) && !/\bmail(ing)?\b/i.test(header);

export const SUBJECT_FIELDS = ["subjectStreet", "subjectCity", "subjectState", "subjectZip"] as const;
export type SubjectField = (typeof SUBJECT_FIELDS)[number];
export const SUBJECT_PART: Record<SubjectField, keyof Address> = { subjectStreet: "street", subjectCity: "city", subjectState: "state", subjectZip: "zip" };

/** Which subject-property box a subject header names (street when it only says "address" or nothing). */
export function subjectFieldOf(header: string): SubjectField | null {
  const h = header.trim().toLowerCase();
  if (!isSubjectHeader(h)) return null;
  if (/\b(type|use|value|price|county|occupan\w*|tax(es)?|insurance|hoa|apn|parcel)\b/.test(h)) return null;
  if (/\b(zip|postal)\b/.test(h)) return "subjectZip";
  if (/\bstate\b|\bst$/.test(h)) return "subjectState";
  if (/\b(city|town)\b/.test(h)) return "subjectCity";
  return "subjectStreet";
}

const has = (v: unknown) => typeof v === "string" && v.trim() !== "";
export const anyAddress = (a: Partial<Address> | null | undefined): a is Address => !!a && (has(a.street) || has(a.city) || has(a.state) || has(a.zip));

/** "123 Main St, Scottsdale, AZ 85262" (empty parts left out). */
export function addressLine(a: Partial<Address> | null | undefined): string {
  if (!a) return "";
  const tail = [a.state, a.zip].filter(has).join(" ");
  return [a.street, a.city, tail].filter(has).join(", ");
}

const ZIP = /^\d{5}(-\d{4})?$/;

/** An address as typed or read from a file: trimmed, a known state as its code, a ZIP only when it reads. Bad parts come back in `bad`. */
export function cleanAddress(raw: Partial<Record<keyof Address, string | null | undefined>>): { address: Address | null; bad: (keyof Address)[] } {
  const t = (v: string | null | undefined, max: number) => (v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
  const bad: (keyof Address)[] = [];
  const street = t(raw.street, 120) || null;
  const city = t(raw.city, 60) || null;
  const rawState = t(raw.state, 40);
  const state = rawState ? cleanState(rawState) : null;
  if (rawState && !state) bad.push("state");
  const rawZip = t(raw.zip, 10);
  const zip = rawZip && ZIP.test(rawZip) ? rawZip : null;
  if (rawZip && !zip) bad.push("zip");
  const address = { street, city, state, zip };
  return { address: anyAddress(address) ? address : null, bad };
}

const blank = (v: unknown) => v === null || v === undefined || v === "";

/** Fill a blank address (or its blank parts) from another; `newer` takes every part the other has. */
export function mergeAddress(cur: Address | null | undefined, next: Address | null | undefined, newer = false): Address | null {
  if (!anyAddress(next)) return cur ?? null;
  if (!anyAddress(cur)) return { ...next };
  const out: Address = { ...cur };
  for (const k of ["street", "city", "state", "zip"] as const) if (!blank(next[k]) && (newer || blank(out[k]))) out[k] = next[k];
  return out;
}

/** A label as it's kept: one line, trimmed, at most 60 characters. */
export const cleanLabel = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, MAX_DETAIL_LABEL);
const sameLabel = (a: string, b: string) => cleanLabel(a).toLowerCase() === cleanLabel(b).toLowerCase();

/**
 * Two lists of own fields as one: every label once (the first spelling kept).
 * A label both have keeps the current value, unless `newer` (then the other's
 * value wins) or the current one is blank.
 */
export function mergeDetails(cur: readonly CustomDetail[] | null | undefined, next: readonly CustomDetail[] | null | undefined, newer = false): CustomDetail[] {
  const out: CustomDetail[] = (cur ?? []).map((d) => ({ ...d }));
  for (const d of next ?? []) {
    if (!has(d.label) || !has(d.value)) continue;
    const i = out.findIndex((x) => sameLabel(x.label, d.label));
    if (i < 0) out.push({ label: cleanLabel(d.label), value: d.value.trim().slice(0, MAX_DETAIL_VALUE) });
    else if (newer || !has(out[i].value)) out[i] = { ...out[i], value: d.value.trim().slice(0, MAX_DETAIL_VALUE) };
  }
  return out.slice(0, MAX_DETAILS);
}

/** Two lists of other properties as one (the same address once). */
export function mergeProperties(cur: readonly Property[] | null | undefined, next: readonly Property[] | null | undefined): Property[] {
  const key = (p: Address) => addressLine(p).toLowerCase();
  const out: Property[] = [...(cur ?? [])];
  for (const p of next ?? []) if (anyAddress(p) && !out.some((x) => key(x) === key(p))) out.push(p);
  return out.slice(0, MAX_PROPERTIES);
}

/** Own fields for an export or a spreadsheet: one column per label. */
export const detailsRecord = (d: readonly CustomDetail[] | null | undefined): Record<string, string> => Object.fromEntries((d ?? []).map((x) => [x.label, x.value]));

/** Other properties in one readable cell: "Investment: 12 Oak St, Mesa, AZ 85201; Sold: …". */
export const propertiesLine = (list: readonly Property[] | null | undefined, labels: Record<PropertyKind, string>): string => (list ?? []).map((p) => `${labels[p.kind] ?? p.kind}: ${addressLine(p)}`).join("; ");

const SSN_LIKE = /\b\d{3}-?\d{2}-?\d{4}\b/;
/**
 * A label for an own field typed by hand (or a column's title): never private
 * data (SSN, birth date, account numbers) or a protected trait. Returns the
 * reason it can't be one, or null. The patterns come from the import's own
 * lists (`lib/contacts/mapping.ts`), passed in to keep this file free of them.
 */
export function detailIssue(label: string, value: string, refuse: { sensitive: RegExp; protectedTrait: RegExp }): "label" | "private" | "protected" | "value" | null {
  const l = cleanLabel(label);
  if (!l) return "label";
  if (refuse.sensitive.test(l.toLowerCase()) || SSN_LIKE.test(value)) return "private";
  if (refuse.protectedTrait.test(l.toLowerCase())) return "protected";
  if (value.trim().length > MAX_DETAIL_VALUE) return "value";
  return null;
}

/** The address kinds a person can add by hand ("Subject property" lives on the loan). */
export const ADD_KINDS: readonly PropertyKind[] = ["investment", "second_home", "sold", "home", "other"];
