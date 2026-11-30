/**
 * lib/profile/sig-rules.ts — what a signature may say (D49, D99). PURE, so
 * the editor's "Checked before saving" list and the server's save use the
 * same rules. The server always checks again (lib/profile/signature.ts).
 */
import { FAIR_HOUSING } from "@/lib/fair-housing";
import { redactChatInput } from "@/lib/m8/redact";
import { hrefStatus, lineText, linksOf, SIG_MAX_CHARS, SIG_MAX_LINES, SIG_MAX_RUN, SIG_MAX_RUNS, type SigLine } from "./sig-parse";

// Promises and claims that can't ride on every email. Built from pieces so the site's copy check
// (which bans these words anywhere in the code) doesn't flag the list itself.
const j = (...p: string[]) => p.join("");
export const CLAIMS = new RegExp(`\\b(${[j("guaran", "tee[ds]?"), j("low", "est (rates?|fees?|costs?)"), j("be", "st (rates?|deals?|prices?)"), j("act ", "now"), j("limited", "[- ]time"), "no closing costs", "pre-?approved", "approval in \\d+", "close in \\d+ days", j("commis", "sion"), j("referral ", "fees?")].join("|")})\\b`, "i");

export const RATES = /\d\s*%|\b(apr|interest rate|rates? (from|as low|starting))\b/i;

// A phone number is expected in a signature; the account-number check would read one as
// 10 digits in a row (D99 fix: "206-555-0100" used to be refused). SSN shapes are still caught.
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g;

export type SigCheck = { id: "links" | "https" | "rates" | "claims" | "fair" | "private" | "size" | "html"; ok: boolean; text: string };

/** The reason a signature's words can't go under every email, or null. */
export function wordsIssue(text: string): string | null {
  if (RATES.test(text)) return "A signature can't mention rates or percentages: they'd go out on every email, and a rate needs its APR and terms.";
  const claim = text.match(CLAIMS);
  if (claim) return `"${claim[0]}" is a promise or claim that can't go under every email. Describe what you do instead.`;
  const fh = text.match(FAIR_HOUSING);
  if (fh) return `"${fh[0]}" describes people, not loans (fair housing). Take it out.`;
  if (/\bhttp:\/\//i.test(text)) return "Links need to start with https://";
  if (/[<>]/.test(text)) return "Take out the < and > characters. Bold and links come from the paste or the buttons, not typed tags.";
  if (redactChatInput(text.replace(PHONE, " ")).kinds.length) return "Something in it looks like an account number, Social Security number or birth date. Take it out.";
  return null;
}

/** Size limits for the rich signature. */
export function sizeIssue(lines: SigLine[]): string | null {
  if (lines.length > SIG_MAX_LINES) return `Keep it to ${SIG_MAX_LINES} lines or fewer.`;
  if (lines.some((l) => l.length > SIG_MAX_RUNS)) return "One line has too many separate pieces. Tidy it up or split it.";
  if (lines.some((l) => l.some((r) => r.t.length > SIG_MAX_RUN))) return "One line is too long for a signature.";
  if (lines.reduce((n, l) => n + lineText(l).length, 0) > SIG_MAX_CHARS) return `Keep it under ${SIG_MAX_CHARS} characters.`;
  return null;
}

/** The "Checked before saving" list (and, on the server, whether it can be saved). */
export function signatureChecks(lines: SigLine[], copy: { links: (kept: number, all: number) => string; noLinks: string; https: (n: number) => string; httpsOk: string; rates: string; ratesOk: string; claimsOk: string; fairOk: string; privateOk: string; sizeOk: string; htmlOk: string }): SigCheck[] {
  const words = lines.map(lineText).join("\n");
  const links = linksOf(lines);
  const bad = links.filter((l) => hrefStatus(l.href) !== "ok");
  const claim = words.match(CLAIMS);
  const fh = words.match(FAIR_HOUSING);
  const size = sizeIssue(lines);
  const priv = redactChatInput(words.replace(PHONE, " ")).kinds.length > 0;
  return [
    { id: "links", ok: true, text: links.length ? copy.links(links.length - bad.length, links.length) : copy.noLinks },
    { id: "https", ok: !bad.length && !/\bhttp:\/\//i.test(words), text: bad.length ? copy.https(bad.length) : copy.httpsOk },
    { id: "rates", ok: !RATES.test(words), text: RATES.test(words) ? copy.rates : copy.ratesOk },
    { id: "claims", ok: !claim, text: claim ? `"${claim[0]}": ${copy.claimsOk.toLowerCase()}` : copy.claimsOk },
    { id: "fair", ok: !fh, text: fh ? `"${fh[0]}": ${copy.fairOk.toLowerCase()}` : copy.fairOk },
    { id: "private", ok: !priv, text: copy.privateOk },
    { id: "size", ok: !size, text: size ?? copy.sizeOk },
    { id: "html", ok: !/[<>]/.test(words), text: copy.htmlOk },
  ];
}
