import { describe, expect, it } from "vitest";
import { QUESTION_BANK } from "./question-bank";
import { guideAnswer, visibleGuide, type AskContext } from "./guide";
import { floatPageOf } from "./pages";

/**
 * D100: the question bank, on every build. The rule-based router must send every phrasing to its exact place, or
 * (for the truly vague ones) to the not-sure path, never to a wrong page.
 */
const LO = visibleGuide({ admin: false, signedIn: true });
const OWNER = visibleGuide({ admin: true, owner: true, signedIn: true });
/** The place without the parts that ride along: ?focus= (D100) and ?ask= (D101, the person's own words for the box). */
const noQuery = (href: string) => href.replace(/[?&](focus|ask)=[^&#]*/g, "").replace(/^([^?#]*)&/, "$1?");

export function bankRoute(q: string, admin = false, after?: string): string {
  const entries = admin ? OWNER : LO;
  const ref = floatPageOf("/mlo/welcome");
  let ctx: AskContext | null = null;
  if (after) {
    const prev = guideAnswer(after, ref, entries, null);
    ctx = prev.intent ? { intent: prev.intent, status: prev.status } : null;
  }
  const a = guideAnswer(q, ref, entries, ctx);
  return a.matched ? noQuery(a.route.href) : "unsure";
}

describe("D100 the Concierge question bank", () => {
  it("holds 300+ phrasings, the owner's booking question among them", () => {
    expect(QUESTION_BANK.length).toBeGreaterThanOrEqual(300);
    expect(QUESTION_BANK.some((r) => r.q === "How do I add my booking link?" && r.dest === "/mlo/welcome#booking-link")).toBe(true);
    for (const k of ["plain", "typo", "synonym", "followup", "status", "ambiguous"]) expect(QUESTION_BANK.some((r) => r.kind === k), k).toBe(true);
  });

  it("the rule-based router gets every one right (or says it isn't sure, for the vague ones)", () => {
    const wrong = QUESTION_BANK.flatMap((r) => {
      const got = bankRoute(r.q, r.admin, r.after);
      return got === r.dest ? [] : [`[${r.kind}] "${r.q}"${r.after ? ` (after "${r.after}")` : ""} → ${got}, expected ${r.dest}`];
    });
    expect(wrong).toEqual([]);
  });

  it("never sends a vague question to a page", () => {
    for (const r of QUESTION_BANK.filter((x) => x.kind === "ambiguous")) expect(bankRoute(r.q), r.q).toBe("unsure");
  });

  it("an owner-only page is never offered to a loan officer", () => {
    for (const r of QUESTION_BANK.filter((x) => x.admin)) {
      const got = bankRoute(r.q, false);
      expect(["/mlo/signups", "/mlo/pilot", "/mlo/launch", "/mlo/texting", "/mlo/setup", "/mlo/pricing", "/mlo/voice", "/mlo/training"], r.q).not.toContain(got);
    }
  });
});
