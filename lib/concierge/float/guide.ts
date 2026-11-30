/**
 * lib/concierge/float/guide.ts — the floating Concierge's platform guide and its rules for handing work to a team
 * member (D98). Pure and client-safe.
 *
 *  - GUIDE: every destination in app/mlo/nav.ts with what it does (its menu line, plus a how-to from
 *    lib/content/concierge-float.ts where there is one) and the words people use for it.
 *  - routeAsk: keywords → one of the nine team members and the place the work happens. Rules first; the model may
 *    only pick from the same members and destinations (lib/concierge/float/service.ts checks it).
 *  - guideAnswer: the answer without the AI, by keyword matching (the D50 setup assistant's no-AI path, for the whole
 *    platform).
 *
 * Nothing here sends anything: a route is a link to the page where the loan officer does or approves the work.
 */
import { AGENTS, type AgentKey } from "@/lib/agents/team";
import { DESTS, type Dest } from "@/app/mlo/nav";
import { HOWTO } from "@/lib/content/concierge-float";
import type { PageRef } from "./pages";

/** More words people use for a destination than its label and menu line. */
const WORDS: Record<string, string> = {
  home: "home today dashboard start",
  concierge: "concierge drafts approve draft desk reminders",
  loa: "loa assistant file escrow title purchase agreement contract conditions closing disclosure deadline appraisal underwriting fannie freddie overlay",
  agents: "team assistants agents ai playbook playbooks turn on who does what",
  inbox: "inbox reply replies replied texts messages wrote answer conversation stop",
  calls: "call calls calling dial phone session talk",
  contacts: "contacts people clients book list lists filter tag tags search past client clients",
  agentlist: "agents agent realtor realtors partner partners brokerage",
  import: "import upload file csv excel spreadsheet phone contacts crm add people bring in",
  permission: "permission consent opt in opt-in agree agreed record dnc do not call",
  cleanup: "clean cleanup tidy duplicates duplicate merge typos",
  leads: "leads lead source sources vendor zillow web form spend cost scorecard budget",
  campaigns: "campaign campaigns drip follow up follow-up sequence nurture newsletter",
  cards: "cards card mail postcard holiday thanks.io neighborhood",
  videos: "video videos record",
  voicemail: "voicemail drop voicemails",
  templates: "templates template open house objection objections rebuttal",
  scripts: "script scripts what to say",
  pipeline: "pipeline loans loan stage milestone journey",
  automations: "automations automation automatic updates",
  refi: "refi refinance refinancing rate gap",
  academy: "training academy lesson lessons core learn",
  network: "membership share production ai usage",
  expenses: "expenses expense receipt receipts tax taxes cpa mileage",
  report: "report weekly numbers",
  mysettings: "settings time zone alerts notifications",
  textsetup: "texting text setup register registration 10dlc number carrier",
  connections: "connect connections arive lendingpad encompass zapier loan system crm",
  email: "email gmail outlook microsoft mailbox",
  signature: "signature sign-off",
  messages: "automatic messages wording",
  rules: "rules quiet hours caps limits state rules",
  team: "people roles invite assistant team lead",
  setuphelp: "setup set up help",
  export: "download export backup zip",
  welcome: "getting started first day pilot",
  security: "security sign-in phone code face id password",
};

/** Which team member owns each destination (the one a hand-off names). */
const OWNER: Record<string, AgentKey> = {
  loa: "loa", pipeline: "pipeline", automations: "pipeline", refi: "finder", calls: "chief", inbox: "chief", concierge: "chief", home: "chief",
  leads: "business", expenses: "business", report: "business", network: "business",
  campaigns: "marketing", cards: "marketing", videos: "marketing", voicemail: "marketing", templates: "marketing",
  scripts: "coach", academy: "coach", agents: "coach",
  agentlist: "partner",
  rules: "compliance", permission: "compliance", messages: "compliance",
};

export type GuideEntry = { key: string; href: string; label: string; does: string; howto: string | null; words: string[]; owner: AgentKey; admin: boolean; account: boolean };

const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2);
const STOP = new Set(["the", "and", "for", "you", "your", "with", "what", "how", "can", "who", "where", "one", "each", "from", "that", "this", "are", "does", "into", "all", "get", "set", "out", "any", "every", "here", "they", "them", "their", "its", "it's", "you've", "more", "show", "shows", "see"]);

export const GUIDE: GuideEntry[] = DESTS.filter((d) => d.key !== "rates").map((d: Dest) => ({
  key: d.key,
  href: d.href,
  label: d.label,
  does: d.desc,
  howto: HOWTO[d.key] ?? null,
  words: [...new Set([...tokens(d.label), ...tokens(WORDS[d.key] ?? ""), ...tokens(d.desc)].filter((w) => !STOP.has(w)))],
  owner: OWNER[d.key] ?? "chief",
  admin: !!d.admin,
  account: !!d.account,
}));

export const guideEntry = (key: string) => GUIDE.find((g) => g.key === key) ?? null;

/** Destinations this person may open (the same rule as the menus). */
export const visibleGuide = (o: { admin: boolean; signedIn: boolean }) => GUIDE.filter((g) => (!g.admin || o.admin) && (!g.account || o.signedIn));

function scoreGuide(question: string, entries: GuideEntry[]): { g: GuideEntry; n: number }[] {
  const q = tokens(question).filter((w) => !STOP.has(w));
  if (!q.length) return [];
  return entries
    .map((g) => {
      let n = 0;
      const strong = new Set([...tokens(g.label), ...tokens(WORDS[g.key] ?? "")]);
      for (const w of q) {
        const stem = w.replace(/(ies|es|s|ing|ed)$/, "");
        if (strong.has(w)) n += 3;
        else if ([...strong].some((x) => stem.length > 3 && x.startsWith(stem))) n += 2;
        else if (g.words.includes(w)) n += 1;
      }
      return { g, n };
    })
    .sort((a, b) => b.n - a.n || a.g.label.localeCompare(b.g.label));
}

/** The best few destinations for a question, by the words in it. Label and extra words count more than the menu line. */
export function guideMatches(question: string, entries: GuideEntry[] = GUIDE, limit = 3, min = 2): GuideEntry[] {
  return scoreGuide(question, entries).filter((x) => x.n >= min).slice(0, limit).map((x) => x.g);
}

export type Route = { member: AgentKey; key: string; href: string; label: string };

/**
 * Keywords → the team member and the destination, most specific first. On a contact's page, a request to write
 * goes to Marketing (Partner for an agent) on that person's page; on a loan's page, file work goes to that loan's LOA.
 */
const RULES: [RegExp, AgentKey, string][] = [
  [/\b(import|upload|spreadsheet|csv|excel|bring (in )?my|add my (contacts|clients|book))\b/i, "chief", "import"],
  [/\bwhy can'?t i (text|call|email|message)\b|\b(permission|consent|opt[- ]?in|do[- ]not[- ]call|dnc)\b/i, "compliance", "permission"],
  [/\b(respa|compliance|allowed to|is it legal|quiet hours|state rules?|stops?|opt[- ]?outs?|unsubscrib\w*)\b/i, "compliance", "rules"],
  [/\b(clean ?up|duplicates?|tidy|merge)\b/i, "chief", "cleanup"],
  [/\b(loa|escrow|title (company|commitment)|purchase agreement|contract|conditions?|closing disclosure|loan estimate|appraisal|underwrit\w*|overlays?|voe)\b/i, "loa", "loa"],
  [/\bloans? get (here|in)\b|\b(sync|arive|lendingpad|encompass|zapier|loan system)\b/i, "chief", "connections"],
  [/\b(pipeline|milestones?|stage|locks?|closings?|loans? (late|stuck))\b/i, "pipeline", "pipeline"],
  [/\b(refi\w*|rate gap)\b/i, "finder", "refi"],
  [/\b(lead sources?|vendors?|zillow|web form|lead (spend|budget|cost)|scorecard|budget)\b/i, "business", "leads"],
  [/\b(expenses?|receipts?|tax(es)?|cpa|profit|mileage)\b/i, "business", "expenses"],
  [/\b(cards?|postcards?|mailers?|holiday cards?|neighborhood)\b/i, "marketing", "cards"],
  [/\b(campaigns?|drip|follow[- ]?ups?|sequence|nurture|newsletter)\b/i, "marketing", "campaigns"],
  [/\b(videos?)\b/i, "marketing", "videos"],
  [/\b(voicemails?)\b/i, "marketing", "voicemail"],
  [/\b(repl(y|ies)|inbox|wrote back|texted (me|back)|messages? waiting|conversations?)\b/i, "chief", "inbox"],
  [/\b(posts?|social|instagram|facebook|linkedin)\b/i, "marketing", "agents"],
  [/\b(anniversar\w*|check[- ]?ins?|write|draft|notes? to|thank[- ]you|market update)\b/i, "marketing", "concierge"],
  [/\b(lists?|filters?|tags?|search)\b/i, "chief", "contacts"],
  [/\b(agents?|realtors?|brokerages?|partners?)\b/i, "partner", "agentlist"],
  [/\b(goals?|practice|role[- ]?play|coach|habits?|scripts?|what (do|should) i say|objections?)\b/i, "coach", "scripts"],
  [/\b(training|lessons?|core way|academy)\b/i, "coach", "academy"],
  [/\b(new leads?|leads?|prospect\w*|find (more )?business|drum up|more business|past clients?)\b/i, "finder", "calls"],
  [/\b(call|calls|calling|dial)\b/i, "chief", "calls"],
  [/\b(texting|text setup|set ?up text\w*|register\w*|10dlc|carriers?)\b/i, "chief", "textsetup"],
  [/\b(gmail|outlook|microsoft|mailbox|email setup|connect (my )?email)\b/i, "chief", "email"],
  [/\bconnect\w*\b/i, "chief", "connections"],
  [/\b(today|my day|first|priorit\w*|top three|plan my)\b/i, "chief", "home"],
];

/** Whether a request asks for something written (on a contact's page that's Write it with M8). */
export const WRITE_WORDS = /\b(write|draft|text|email|note|message|send|reach out|check in|thank)\b/i;

export function routeAsk(question: string, ref: PageRef | null = null, entries: GuideEntry[] = GUIDE): Route {
  const at = (member: AgentKey, key: string, href?: string): Route => {
    const g = entries.find((e) => e.key === key) ?? GUIDE.find((e) => e.key === "home")!;
    return { member, key: g.key, href: href ?? g.href, label: g.label };
  };
  const q = String(question ?? "");
  if (ref?.page === "contact" && ref.id && WRITE_WORDS.test(q)) return { member: "marketing", key: "contacts", href: `/mlo/contacts/${ref.id}#conversation`, label: "Write it with M8" };
  if (ref?.page === "loan" && ref.id && /\b(escrow|title|fees?|deadlines?|conditions?|documents?|loa|this loan|this file|closing)\b/i.test(q)) return { member: "loa", key: "loa", href: `/mlo/pipeline/${ref.id}#loa`, label: "Your LOA on this loan" };
  for (const [re, member, key] of RULES) if (re.test(q) && entries.some((e) => e.key === key)) return at(member, key);
  // "What can I do on this page?": the page's own owner.
  if (/\bthis (page|screen)\b/i.test(q) && ref?.navKey && entries.some((e) => e.key === ref.navKey)) return at(OWNER[ref.navKey] ?? "chief", ref.navKey);
  const best = guideMatches(q, entries, 1)[0];
  if (best) return at(best.owner, best.key);
  return at("chief", "home");
}

/** A team member's name for "Handed to …". */
export const memberName = (k: AgentKey) => (k === "chief" ? "your Chief of Staff" : k === "loa" ? "your Loan Officer Assistant" : `your ${AGENTS[k].name}`);

/** The guide as the model reads it (constants only; no person's data). */
export function guideText(entries: GuideEntry[]): string {
  return entries.map((g) => `- ${g.key} · ${g.label} (${g.href}) · owner: ${g.owner} · ${g.does}${g.howto ? ` How: ${g.howto}` : ""}`).join("\n");
}

/** The answer without the AI: the route's page and how-to, then one or two other places that match. */
export function guideAnswer(question: string, ref: PageRef | null, entries: GuideEntry[] = GUIDE): { route: Route; lines: string[]; matched: boolean } {
  const route = routeAsk(question, ref, entries);
  const g = entries.find((e) => e.key === route.key);
  // At most one other place, and only a strong match (its name or its own words, not just its menu line).
  const others = guideMatches(question, entries, 3, 6).filter((x) => x.key !== route.key && x.key !== "home").slice(0, 1);
  const matched = route.key !== "home" || /\b(today|my day|first|priorit\w*|top three|plan my|home)\b/i.test(question);
  const lines: string[] = [];
  if (route.label === "Write it with M8") lines.push("Write it with M8 sits above the text box on this person's page: pick a quick pick or type a few words, read the draft, then press Send.");
  else if (g) lines.push(`${g.label}: ${g.howto ?? g.does}`);
  for (const o of others) lines.push(`${o.label}: ${o.does}`);
  return { route, lines, matched };
}
