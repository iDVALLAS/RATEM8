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
