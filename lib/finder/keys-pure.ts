/** lib/finder/keys-pure.ts — how an agent is matched across sources and on the removal list (D106). Pure. */
import { createHash } from "node:crypto";

/** "CA" + "01234567" → "CA:1234567": capitals, letters and digits only, leading zeros dropped. Null without both. */
export function licenseKeyOf(state: string | null | undefined, license: string | null | undefined): string | null {
  const st = (state ?? "").trim().toUpperCase();
  const n = (license ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=.)/, "");
  return /^[A-Z]{2}$/.test(st) && /\d/.test(n) ? `${st}:${n}` : null;
}

/** An email is matched by its hash only (the removal list never keeps the address). */
export const emailHashOf = (email: string) => createHash("sha256").update(`finder:${email.trim().toLowerCase()}`).digest("hex");

/**
 * D106.1: the same license written the ways different files and people write it. Texas's file says
 * "860834-SA", a Closing Disclosure "860834"; Connecticut "RES.0833540", Delaware "RS-0037427", Florida
 * "BK468849". The core drops a letter prefix, a letter suffix and leading zeros ("TX:860834"); a number
 * with letters inside ("40PI1181091") is kept whole. Used for joining and the removal list, never shown.
 */
export function licenseCoreKey(state: string | null | undefined, license: string | null | undefined): string | null {
  const full = licenseKeyOf(state, license);
  return full ? coreOfKey(full) : null;
}

/** "TX:860834SA" → "TX:860834" (see licenseCoreKey). */
export function coreOfKey(key: string): string {
  const [st, n = ""] = key.split(":");
  const core = n.replace(/^[A-Z]+/, "").replace(/[A-Z]+$/, "").replace(/^0+(?=.)/, "");
  return (core.match(/\d/g) ?? []).length >= 3 ? `${st}:${core}` : key;
}
