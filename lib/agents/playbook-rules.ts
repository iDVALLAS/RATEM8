/**
 * lib/agents/playbook-rules.ts — what a playbook's wording must pass before it's saved, offered by M8 or approved
 * (D103). SERVER-ONLY (it reuses the send checks).
 *
 * The same checks a send runs, plus the stricter ones from Write it with M8 (D97), in plain words:
 *  - only the fields a playbook can fill ({first}, {myFirst}, {myName}, {company}, {area}); anything else in braces is
 *    refused by name;
 *  - with the fields filled in, Compliance's review (D54: the draft checks per paragraph, fair housing, and for agents
 *    RESPA), D97's checks (`checkWritten`: the subject check, `checkDraft`, masked numbers, fair housing, LEAD_ADVICE,
 *    `leadPromiseIssue`, and for agents anything of value at all: AGENT_VALUE), and D49's words (no rates or
 *    percentages, no promises or claims);
 *  - length: an email body stays under the send check's limit; a text, with the sign-off and the STOP line the send
 *    adds, stays within three text segments.
 * The birthday notes go to agents too, so they're checked as agent messages (D102).
 */
import type { User } from "@/lib/accounts/store";
import { findRateMentions } from "@/lib/m8/guard";
import { signature } from "@/lib/messaging/service";
import { segmentInfo, toGsm } from "@/lib/messaging/segments";
import { CLAIMS, RATES } from "@/lib/profile/sig-rules";
import { myValues } from "@/lib/templates/service";
import { AGENT_VALUE, checkWritten, WRITE_MAX } from "@/lib/concierge/write";
import { reviewMessage } from "./compliance";
import { fillPlaybook, isPlaybookField, PLAYBOOK_FIELDS, strictAudience, type Playbook } from "./playbooks";
import { playbookCopy as C } from "@/lib/content/playbooks";

/** Most text segments a playbook text may bill as, with the sign-off and STOP line. */
export const MAX_TEXT_SEGMENTS = 3;
/** Raw lengths (before the fields are filled in). */
export const PB_MAX = { subject: 78, email: WRITE_MAX.email, text: WRITE_MAX.text } as const;

export type PbWords = { subject: string; body: string };
export type PbShape = Pick<Playbook, "id" | "channel" | "to" | "purpose" | "trigger">;
export type PbCheck = { ok: true; subject: string; body: string } | { ok: false; reason: string };

/** Stand-in first name for the checks (long enough to be a fair test of the length). */
export const SAMPLE_FIRST = "Alexandra";

/** The loan officer's own sign-off, the longer of it and the stand-in (so a check never passes on a short one). */
export const signOffFor = (user: User) => {
  const s = signature(user);
  return s.length >= SAMPLE_SIGN_OFF.length ? s : SAMPLE_SIGN_OFF;
};

/** The values the fields are filled with: the loan officer's own (from config) and their market. */
export function fieldValues(user: User, area: string, first = SAMPLE_FIRST): Record<string, string> {
  const mv = myValues(user);
  return { myFirst: mv.myFirst || "Sam", myName: mv.myName || "Your Name", company: mv.company || "Your Company", area: area.trim() || "your area", first };
}

/** Tidy the words as typed: no carriage returns, no trailing spaces, at most one blank line in a row. */
export function tidyWords(w: PbWords, channel: Playbook["channel"]): PbWords {
  const body = String(w.body ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { subject: channel === "email" ? String(w.subject ?? "").replace(/\s+/g, " ").trim() : "", body };
}

/** The fields a text uses, and any word in braces that isn't one of them. */
export function fieldsIn(text: string): { used: string[]; unknown: string[] } {
  const all = [...text.matchAll(/\{([^{}\s]{0,30})\}/g)].map((m) => m[1]);
  return { used: [...new Set(all.filter(isPlaybookField))], unknown: [...new Set(all.filter((x) => !isPlaybookField(x)))] };
}

/** A playbook's wording, checked as a send would check it. Returns the tidied words, or the plain reason it can't be used. */
/** A sign-off as long as a real one, for checks made without a loan officer (the send uses `signature(actor)`). */
export const SAMPLE_SIGN_OFF = `Alexandra at Your Company Home Loans, NMLS #${"0".repeat(7)}. Reply STOP to opt out.`;

export function checkPlaybook(shape: PbShape, raw: PbWords, values: Record<string, string>, signOff: string = SAMPLE_SIGN_OFF): PbCheck {
  const { subject, body } = tidyWords(raw, shape.channel);
  if (!body) return { ok: false, reason: C.rules.empty };
  if (shape.channel === "email" && !subject) return { ok: false, reason: C.rules.noSubject };
  if (subject.length > PB_MAX.subject) return { ok: false, reason: C.rules.subjectLong(PB_MAX.subject) };
  if (body.length > PB_MAX[shape.channel]) return { ok: false, reason: C.rules.bodyLong(PB_MAX[shape.channel]) };
  const f = fieldsIn(`${subject}\n${body}`);
  if (f.unknown.length) return { ok: false, reason: C.rules.unknownField(f.unknown[0], PLAYBOOK_FIELDS.map((x) => `{${x}}`)) };
  // A brace that isn't part of a field ("{first" or "}").
  if (/[{}]/.test(`${subject}\n${body}`.replace(/\{[A-Za-z]+\}/g, ""))) return { ok: false, reason: C.rules.stray };
  const to = strictAudience(shape);
  const s = fillPlaybook(subject, values);
  const b = fillPlaybook(body, values);
  // D49's words first (the plainest reasons): no rates or percentages, no promises or claims.
  const whole = `${s}\n${b}`;
  if (RATES.test(whole) || findRateMentions(whole).length) return { ok: false, reason: C.rules.rates };
  const claim = whole.match(CLAIMS);
  if (claim) return { ok: false, reason: C.rules.claim(claim[0]) };
  // Compliance's review (D54): the draft checks paragraph by paragraph, fair housing and, for agents, RESPA.
  const r = reviewMessage(b, s, to);
  if (!r.ok) return { ok: false, reason: C.rules.it(r.reason) };
  // For agents (RESPA section 8): nothing of value at all, named so the loan officer knows which word to change.
  const value = to === "agent" ? `${s}\n${b}`.match(AGENT_VALUE) : null;
  if (value) return { ok: false, reason: C.rules.agentValue(value[0]) };
  // D97: everything Write it with M8 holds a draft for.
  const w = checkWritten(shape.channel, s, b, { names: [values.first, values.myFirst, values.myName], places: [values.area] }, to === "agent");
  if (!w.ok) return { ok: false, reason: C.rules.it(w.reason) };
  if (shape.channel === "text") {
    // What the phone shows: the words, then the sign-off and STOP line the send adds to a marketing text.
    // A service text gets it on the first text too, so it is always counted.
    const seg = segmentInfo(toGsm(b.includes("STOP") ? b : `${b}\n\n${signOff}`));
    if (seg.segments > MAX_TEXT_SEGMENTS) return { ok: false, reason: C.rules.segments(seg.segments, MAX_TEXT_SEGMENTS, seg.encoding === "UCS-2") };
  }
  return { ok: true, subject, body };
}

/** The text a team send puts in a text box, with its sign-off (exactly what `sendText` adds for a marketing text). */
export function textAsSent(actor: User, body: string, purpose: Playbook["purpose"], firstText: boolean): string {
  const text = body.trim();
  return toGsm(purpose === "marketing" || firstText ? (text.includes("STOP") ? text : `${text}\n\n${signature(actor)}`) : text);
}
