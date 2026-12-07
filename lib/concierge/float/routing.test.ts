import { describe, expect, it } from "vitest";
import { DESTS } from "@/app/mlo/nav";
import { GUIDE, INTENTS, guideAnswer, routeFor, scoreIntents, visibleGuide } from "./guide";
import { floatPageOf } from "./pages";
import { INTENT_COPY } from "@/lib/content/concierge-float";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * D100: the floating Concierge routes whole intents, not single words. On /mlo/welcome the owner asked "How do I add
 * my booking link?" and was sent to Import ("add"). Each row: a real phrasing → the exact place (href, with its
 * #anchor) and who it's handed to.
 */
const LO = visibleGuide({ admin: false, signedIn: true });
const TABLE: [string, string, string?][] = [
  ["How do I add my booking link?", "/mlo/welcome#booking-link", "concierge"],
  ["where do I put my calendly", "/mlo/welcome#booking-link", "concierge"],
  ["set my application link", "/mlo/welcome#application-link", "concierge"],
  ["change my phone number", "/mlo/welcome#phone", "concierge"],
  ["add my photo to my signature", "/mlo/signature", "concierge"],
  ["how do I import contacts", "/mlo/contacts/import", "concierge"],
  ["connect my outlook", "/mlo/email", "concierge"],
  ["turn on texting", "/mlo/text-setup", "concierge"],
  ["Booking link says not set yet, how do I fix it?", "/mlo/welcome#booking-link"],
  ["where's my scheduling link go", "/mlo/welcome#booking-link"],
  ["update my calendar link", "/mlo/welcome#booking-link"],
  ["How do I change my ARIVE portal link?", "/mlo/welcome#application-link"],
  ["where do borrowers upload documents, I want to set the upload link", "/mlo/welcome#application-link"],
  ["update my cell number", "/mlo/welcome#phone"],
  ["My NMLS number is wrong", "/mlo/welcome#details"],
  ["edit my email signature", "/mlo/signature"],
  ["put my logo in my sign-off", "/mlo/signature"],
  ["connect gmail", "/mlo/email"],
  ["send emails from my own address", "/mlo/email"],
  ["how do I set up texting for my company", "/mlo/text-setup"],
  ["10DLC registration", "/mlo/text-setup"],
  ["turn on Face ID", "/mlo/security#face-id", "concierge"],
  ["how do I set up the phone code at sign-in", "/mlo/security"],
  ["forget my remembered devices", "/mlo/security"],
  ["change my time zone", "/mlo/settings#timezone", "concierge"],
  ["stop the new lead alerts by text", "/mlo/settings#alerts"],
  ["upload my spreadsheet of past clients", "/mlo/contacts/import"],
  ["bring over my contacts from my old CRM", "/mlo/contacts/import"],
  ["add my phone contacts", "/mlo/contacts/import"],
  ["How do I record permission I already have?", "/mlo/contacts/permission", "compliance"],
  ["Why can't I text Priya?", "/mlo/contacts/permission", "compliance"],
  ["start a drip campaign for new leads", "/mlo/campaigns", "marketing"],
  ["send holiday cards to my past clients", "/mlo/cards?ask=send%20holiday%20cards%20to%20my%20past%20clients#ask", "marketing"],
  ["mail a neighborhood", "/mlo/cards", "marketing"],
  ["record a video message", "/mlo/videos", "marketing"],
  ["leave a voicemail drop", "/mlo/voicemail", "marketing"],
  ["what does each lead source cost me", "/mlo/leads", "business"],
  ["snap a receipt for my expenses", "/mlo/expenses", "business"],
  ["send escrow the fees on the purchase agreement", "/mlo/loa", "loa"],
  ["How do I connect ARIVE?", "/mlo/connections", "concierge"],
  ["hook up my loan system", "/mlo/connections"],
  ["invite my assistant", "/mlo/team", "concierge"],
  ["add a team member", "/mlo/team"],
  ["download everything as a backup", "/mlo/export", "concierge"],
  ["export my book", "/mlo/export"],
  ["clean up duplicates", "/mlo/contacts/cleanup", "chief"],
  ["which past clients could refinance", "/mlo/refi", "finder"],
  ["What happens when someone texts STOP?", "/mlo/rules", "compliance"],
  ["Who should I call first today?", "/mlo/calls", "chief"],
];

describe("D100 Concierge routing: whole intents, never a generic verb", () => {
  it(`routes ${TABLE.length} real phrasings to the exact place`, () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(40);
    const wrong: string[] = [];
    for (const [q, href, member] of TABLE) {
      const r = routeFor(q, floatPageOf("/mlo/welcome"), LO);
      if (!r.confident || r.route.href.replace(/[?&]focus=[^&#]*/, "") !== href || (member && r.route.member !== member)) wrong.push(`${q} → ${r.route.href} (${r.route.member}, ${r.confident ? "sure" : "unsure"})`);
    }
    expect(wrong).toEqual([]);
  });

  it("generic verbs alone decide nothing", () => {
    for (const q of ["How do I add it?", "how do I set this", "change it", "how do I", "update my stuff", "add", "set up"]) {
      expect(scoreIntents(q, LO).filter((s) => s.n >= 5), q).toEqual([]);
      expect(routeFor(q, null, LO).confident, q).toBe(false);
    }
  });

  it("never routes a settings question to Import", () => {
    for (const q of ["How do I add my booking link?", "add my application link", "add my phone", "add my signature", "add my time zone", "add Face ID", "add my Outlook", "add my details"]) {
      expect(routeFor(q, null, LO).route.key, q).not.toBe("import");
    }
  });

  it("when nothing matches confidently it says so and offers the two or three closest places", () => {
    const a = guideAnswer("zzqx", null, LO);
    expect(a.matched).toBe(false);
    expect(a.options.length).toBeGreaterThanOrEqual(2);
    expect(a.options.length).toBeLessThanOrEqual(3);
    for (const o of a.options) expect(o.href.startsWith("/mlo")).toBe(true);
    // Two different places, equally likely: offered both, not a guess.
    const tie = routeFor("my link", null, LO);
    expect(tie.confident).toBe(false);
  });

  it("the guide answers the booking question with the exact steps", () => {
    const a = guideAnswer("How do I add my booking link?", floatPageOf("/mlo/welcome"), LO);
    expect(a.matched).toBe(true);
    expect(a.route).toMatchObject({ member: "concierge", key: "welcome", href: "/mlo/welcome?focus=booking-link#booking-link", place: INTENT_COPY.booking.place });
    expect(a.lines.join(" ")).toMatch(/Edit beside Booking link/);
    expect(a.lines.join(" ")).not.toMatch(/Import/);
  });

  it("every intent points at a real destination and a real page", () => {
    const keys = new Set(DESTS.map((d) => d.key));
    for (const i of INTENTS) {
      expect(keys.has(i.key), i.id).toBe(true);
      const href = (i.href ?? GUIDE.find((g) => g.key === i.key)!.href).split(/[?#]/)[0];
      const dir = join(process.cwd(), "app", ...href.replace(/^\//, "").split("/"));
      expect(existsSync(join(dir, "page.tsx")), `${i.id}: ${href}`).toBe(true);
    }
    // The anchors exist on Getting started.
    for (const id of ["booking-link", "application-link", "phone"]) expect(INTENTS.some((i) => i.href === `/mlo/welcome?focus=${id}#${id}`)).toBe(true);
  });
});
