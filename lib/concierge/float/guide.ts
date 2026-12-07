/**
 * lib/concierge/float/guide.ts — the floating Concierge's platform guide and its rules for handing work to a team
 * member (D98, D100). Pure and client-safe.
 *
 *  - GUIDE: every destination in app/mlo/nav.ts with what it does (its menu line, plus a how-to from
 *    lib/content/concierge-float.ts where there is one) and the words people use for it.
 *  - D100 robustness: typos are corrected to known keywords (one edit up to seven letters, two from eight) and synonyms
 *    rewritten ("cal link" → booking link, "office 365" → outlook, "sms" → texting) before scoring; "is my … set?"
 *    questions are answered from live facts (factAnswer); a follow-up ("and my application link?") keeps the last topic
 *    and mode, in the panel's memory only; every answer has one button that names where it goes; offlineAnswer is the
 *    panel's own answer when the server can't be reached.
 *  - INTENTS (D100): what people actually ask for, each scored as a whole: a distinctive thing ("booking link",
 *    "signature", "Outlook", "import") decides the place. Generic verbs ("add", "set", "change", "how do I") carry no
 *    weight at all, so "How do I add my booking link?" can never land on Import. The best intent must clear a bar and
 *    beat the runner-up; otherwise the answer says it isn't sure and offers the two or three closest places.
 *  - routeAsk: the team member (or the Concierge itself, for how to use Command Center) and the place the work
 *    happens. The model may only pick from the same members and destinations (lib/concierge/float/service.ts).
 *  - guideAnswer: the answer without the AI.
 *
 * Nothing here sends anything: a route is a link to the page where the loan officer does or approves the work.
 */
import { AGENT_KEYS, AGENTS, type AgentKey } from "@/lib/agents/team";
import { DESTS, type Dest } from "@/app/mlo/nav";
import { FACT_COPY, floatCopy as F, HOWTO, INTENT_COPY } from "@/lib/content/concierge-float";
import { floatPageOf, type PageRef } from "./pages";

/** Who an answer is handed to: one of the nine, or the Concierge itself for how to use Command Center (D100). */
export type Member = AgentKey | "concierge";
export const MEMBERS = [...AGENT_KEYS, "concierge"] as const satisfies readonly Member[];

/** More words people use for a destination than its label and menu line (used for the closest-places list). */
const WORDS: Record<string, string> = {
  home: "home today dashboard",
  concierge: "concierge drafts approve draft desk reminders",
  loa: "loa escrow title purchase agreement contract conditions closing disclosure deadline appraisal underwriting fannie freddie overlay",
  agents: "assistants playbook playbooks",
  inbox: "inbox reply replies replied texts messages wrote answer conversation",
  calls: "call calls calling dial session talk",
  contacts: "contacts people clients book lists filter tag tags search",
  agentlist: "agent agents realtor realtors partner partners brokerage",
  partners: "portal invite invites invited agent agents realtor realtors shared deals",
  agentfinder: "agent finder producers relocated moved brokerage loan partner retr mmi modex prospect",
  import: "import csv excel spreadsheet crm",
  permission: "permission consent opt-in agree agreed dnc do-not-call",
  cleanup: "clean cleanup tidy duplicates duplicate merge typos",
  leads: "leads lead source sources vendor zillow spend cost scorecard budget",
  campaigns: "campaign campaigns drip follow-up sequence nurture newsletter",
  cards: "cards card mail postcard holiday thanks.io neighborhood",
  videos: "video videos",
  voicemail: "voicemail voicemails",
  templates: "templates template open house objection objections rebuttal",
  scripts: "script scripts",
  pipeline: "pipeline loans loan stage milestone journey",
  automations: "automations automation automatic updates",
  refi: "refi refinance refinancing",
  academy: "training academy lesson lessons core learn",
  network: "membership share production usage",
  expenses: "expenses expense receipt receipts tax taxes cpa mileage",
  report: "report weekly numbers",
  mysettings: "settings time zone alerts notifications",
  textsetup: "texting register registration 10dlc carrier",
  connections: "connections arive lendingpad encompass zapier crm",
  email: "email gmail outlook microsoft mailbox",
  signature: "signature sign-off photo headshot logo",
  messages: "automatic messages wording",
  rules: "rules quiet hours caps limits",
  team: "people roles invite assistant lead teammate",
  setuphelp: "setup help",
  export: "download export backup zip",
  welcome: "getting started first day pilot booking application calendly portal details",
  security: "security sign-in phone code face id passkey password authenticator",
};

/** Which team member owns each destination (the one a hand-off names). How-to-use-it pages are the Concierge's. */
const OWNER: Record<string, Member> = {
  loa: "loa", pipeline: "pipeline", automations: "pipeline", refi: "finder", calls: "chief", inbox: "chief", concierge: "chief", home: "chief",
  leads: "business", expenses: "business", report: "business", network: "business",
  campaigns: "marketing", cards: "marketing", videos: "marketing", voicemail: "marketing", templates: "marketing",
  scripts: "coach", academy: "coach", agents: "coach",
  agentlist: "partner", partners: "partner", agentfinder: "partner", contacts: "chief", cleanup: "chief",
  rules: "compliance", permission: "compliance", messages: "compliance",
  import: "concierge", connections: "concierge", email: "concierge", signature: "concierge", textsetup: "concierge", mysettings: "concierge",
  security: "concierge", team: "concierge", setuphelp: "concierge", export: "concierge", welcome: "concierge",
};

/** `owner` is the team member who answers for the page; `ownerOnly` (D105) means only the platform owner may open it. */
export type GuideEntry = { key: string; href: string; label: string; does: string; howto: string | null; words: string[]; owner: Member; admin: boolean; ownerOnly: boolean; account: boolean };

const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2);
/** Words that never decide anything: generic verbs, question words and filler (D100). */
const STOP = new Set([
  "the", "and", "for", "you", "your", "with", "what", "how", "can", "who", "where", "one", "each", "from", "that", "this", "are", "does", "into", "all", "get", "set", "out", "any", "every", "here", "they", "them", "their", "its", "it's", "you've", "more", "show", "shows", "see",
  "add", "adding", "change", "changing", "update", "updating", "edit", "make", "put", "turn", "need", "want", "help", "find", "use", "using", "link", "links", "page", "pages", "please", "don't", "doesn't", "there", "about", "should", "would", "could", "have", "has", "new", "my", "mine", "our", "way", "thing", "things", "work", "works", "working", "start", "open", "go", "why", "when", "which", "will", "just", "now", "also", "some", "like",
]);

export const GUIDE: GuideEntry[] = DESTS.filter((d) => d.key !== "rates").map((d: Dest) => ({
  key: d.key,
  href: d.href,
  label: d.label,
  does: d.desc,
  howto: HOWTO[d.key] ?? null,
  words: [...new Set([...tokens(d.label), ...tokens(WORDS[d.key] ?? ""), ...tokens(d.desc)].filter((w) => !STOP.has(w)))],
  owner: OWNER[d.key] ?? "chief",
  admin: !!d.admin,
  ownerOnly: !!d.owner,
  account: !!d.account,
}));

export const guideEntry = (key: string) => GUIDE.find((g) => g.key === key) ?? null;

/** Destinations this person may open (the same rule as the menus; D105: owner-only pages only when `owner` is true). */
export const visibleGuide = (o: { admin: boolean; owner?: boolean; signedIn: boolean }) => GUIDE.filter((g) => (!g.admin || o.admin) && (!g.ownerOnly || o.owner === true) && (!g.account || o.signedIn));

/** D105: the pages only the owner opens (Pilot, Launch checklist), for "only the owner sees that". */
export const OWNER_ONLY_GUIDE = GUIDE.filter((g) => g.ownerOnly);

/**
 * D105: a question that plainly asks for an owner-only page, from someone who isn't the owner: "Only the owner sees
 * the Pilot page." instead of a link (or a guess at a different page). Null when the question is about anything else,
 * and null whenever the person's own pages (`mine`) already answer it for sure ("when does my texting go live" stays
 * with Texting for your company, though "go live" also points at the launch checklist).
 */
export function ownerOnlyAsk(question: string, ref: PageRef | null, mine: GuideEntry[], ctx: AskContext | null = null): GuideEntry | null {
  const a = guideAnswer(question, ref, visibleGuide({ admin: true, owner: true, signedIn: true }), ctx);
  const only = a.matched ? (OWNER_ONLY_GUIDE.find((g) => g.key === a.route.key) ?? null) : null;
  return only && !guideAnswer(question, ref, mine, ctx).matched ? only : null;
}

function scoreGuide(question: string, entries: GuideEntry[]): { g: GuideEntry; n: number }[] {
  const q = tokens(question).filter((w) => !STOP.has(w));
  if (!q.length) return [];
  return entries
    .map((g) => {
      let n = 0;
      const strong = new Set([...tokens(g.label), ...tokens(WORDS[g.key] ?? "")].filter((w) => !STOP.has(w)));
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

export type Route = { member: Member; key: string; href: string; label: string; place?: string; cta?: string };

/** D100: the one button under an answer. Its words always say where it goes. */
export const buttonText = (r: Pick<Route, "label" | "place" | "cta">) => r.cta ?? F.ask.open(r.place ?? r.label);

/**
 * D100: what people ask for. Each signal is a distinctive word or phrase with a weight; an intent's score is the sum
 * of its signals found in the question (after typos are fixed, below). No signal is a generic verb. `follow` counts only
 * in a follow-up ("and my application link?"), where a bare word is enough because the earlier question set the topic.
 */
export type Intent = { id: string; key: string; member: Member; href?: string; signals: [RegExp, number][]; follow?: RegExp };

/**
 * D101: "make me a list of …": a list-making verb and the word list, or "a list of <people>". Not an upload (that's
 * Import), and not the do-not-call list or a hot sheet.
 */
const LIST_VERB = String.raw`\b(make|build|create|pull|put together|give|get|find|generate|draw up|need|want|run|start|whip up)\b[^.?!]{0,30}\blists?\b`;
const LIST_OF = String.raw`(^|\b(a|me a|new)\s)lists? (of|for) (my |all |the |every )?(agents?|realtors?|real estate agents?|past clients?|clients?|leads?|people|borrowers|homeowners|everyone|folks|sphere|contacts)\b`;
const NOT_LIST = String.raw`\b(upload|import|csv|spreadsheet|excel|do[- ]not[- ]call|dnc|hot ?sheet|lender list|saved lists|my lists)\b`;
export const LIST_ASK = new RegExp(`^(?![\\s\\S]*${NOT_LIST})[\\s\\S]*(${LIST_VERB}|${LIST_OF})`, "i");
/** D101: a list for the team: about agents, or naming the team or a team member. */
export const TEAM_LIST_ASK = new RegExp(`^(?=[\\s\\S]*(${LIST_VERB}|${LIST_OF}))(?![\\s\\S]*${NOT_LIST})[\\s\\S]*\\b(agents?|realtors?|brokers?|my team|the team|team members?|partner|business finder|marketing|pipeline|coach|give it to|hand it to|for (my |the )?team)\\b`, "i");

/**
 * D103: changing the team's playbooks on Set up your team. What a playbook is called in plain words ("my birthday
 * text", "the anniversary email"), and the four things people ask to do with one: edit it, get a new version from M8,
 * brainstorm new ones, preview one with a real name.
 */
const PB_WORDS = String.raw`playbooks?|birthday (texts?|e-?mails?|notes?|messages?|wish\w*)|anniversary (e-?mails?|notes?|messages?|texts?)|check-?in (e-?mails?|texts?|messages?)|(welcome|follow-?up|first hello|listing|new lead) (e-?mails?|texts?|messages?)|playbook wording|team (messages?|e-?mails?|texts?)`;
export const PB_EDIT = new RegExp(String.raw`\b(edit|edits|editing|change|changing|reword|rewording|tweak|fix|update|customi[sz]e|personali[sz]e)\b[^.?!]{0,40}\b(${PB_WORDS})\b`, "i");
export const PB_WRITE = new RegExp(String.raw`\b(new|another|different|fresh|better|three|3) (versions?|takes?|wordings?|drafts? of)\b|\b(write|rewrite|reword)\b[^.?!]{0,40}\bwith m8\b|\brewrite\b[^.?!]{0,40}\b(${PB_WORDS})\b`, "i");
export const PB_BRAINSTORM = new RegExp(String.raw`\bbrainstorm\w*\b[^.?!]{0,40}\b(playbooks?|messages?|e-?mails?|texts?|notes?|greetings?|holidays?|tax season|seasonal|new year|spring|school year|anniversar\w*|thank[- ]?yous?)\b|\b(ideas?|suggestions?)\b[^.?!]{0,20}\b(new )?(playbooks?|messages to send|e-?mails to send|texts to send)\b|\bnew playbooks?\b|\b(holiday|holidays|tax season|seasonal|new year'?s?|spring market|school year|thanksgiving) (messages?|e-?mails?|texts?|notes?|playbooks?|greetings?)\b`, "i");
export const PB_PREVIEW = new RegExp(String.raw`\bpreview\w*\b[^.?!]{0,40}\b(playbooks?|messages?|e-?mails?|texts?|wording|birthday|anniversary|check-?in)\b|\bsee (exactly )?what (a |my |the )?(clients?|agents?|people|borrowers?) (would )?(gets?|sees?|receives?)\b|\btest (a |my |the )?playbooks?\b`, "i");
/** D103: which playbook a question names, for the card to open (`?focus=pb-<mode>-<id>`). Ids are lib/agents/playbooks.ts's. */
export const PB_NAMED: [RegExp, string][] = [
  // D113: the Agent M8 partners' check-in.
  [/\b(agent m8|portal|partner portal)\b[^.?!]{0,30}\bcheck-?in\b|\bcheck-?in\b[^.?!]{0,30}\b(agent m8|portal)\b/i, "portal-check-in"],
  [/\bagents?\b[^.?!]{0,20}\bcheck-?in\b|\bcheck-?in\b[^.?!]{0,20}\bagents?\b/i, "list-agent-check-in"],
  [/\bbirthday (texts?|sms)\b|\btexts?\b[^.?!]{0,20}\bbirthday\b/i, "birthday-text"],
  [/\bbirthday\b/i, "birthday-email"],
  [/\banniversar/i, "anniversary-email"],
  [/\b(first hello|new lead|lead first touch)\b/i, "lead-first-touch"],
  [/\b(new agents?|welcome)\b/i, "new-agent-welcome"],
  [/\b(listing|expired|canceled|cancelled)\b/i, "listing-agent-intro"],
  [/\bfollow-?up\b/i, "list-lead-follow-up"],
  [/\bcheck-?in\b|\bquiet\b/i, "check-in-email"],
];
const PB_MODE: Record<string, "edit" | "write" | "preview"> = { pbedit: "edit", pbwrite: "write", pbpreview: "preview" };

/** D118: mail or send cards (postcards, notecards) to someone or a list: the one-sentence card order. */
export const CARD_ASK = /\b(mail|mailing|send|sending|ship|order)\b[^.?!]{0,50}\b(cards?|post ?cards?|note ?cards?|greeting cards?|mailers?)\b[^.?!]{0,50}\bto\b|\b(holiday|thanksgiving|new year'?s?|seasonal|season'?s greetings|christmas) (cards?|post ?cards?|note ?cards?)\b[^.?!]{0,30}\b(for|to) (my|all|the|every|our)\b/i;

export const INTENTS: Intent[] = [
  // D103: edit, a new version with M8, brainstorm new ones, preview with a real name. Ahead of the birthday ones.
  { id: "pbwrite", key: "agents", member: "marketing", href: "/mlo/agents/setup#playbooks", signals: [[PB_WRITE, 18]] },
  { id: "pbbrainstorm", key: "agents", member: "marketing", href: "/mlo/agents/setup?focus=pb-brainstorm#pb-brainstorm", signals: [[PB_BRAINSTORM, 16]] },
  { id: "pbpreview", key: "agents", member: "compliance", href: "/mlo/agents/setup#playbooks", signals: [[PB_PREVIEW, 16]] },
  { id: "pbedit", key: "agents", member: "marketing", href: "/mlo/agents/setup#playbooks", signals: [[PB_EDIT, 16]] },
  // D114: how Agent Finder and Agent M8 work together, and partnership health (the LO's own view). Ahead of both.
  { id: "agentshowto", key: "partners", member: "partner", href: "/mlo/partners#health", signals: [[/\bpartnership health\b|\bhealth of my (agent |realtor )?partnerships?\b|\b(agent|realtor) partnerships?\b/i, 22], [/\bagent ?finder\b[^.?!]{0,40}\bagent ?m8\b|\bagent ?m8\b[^.?!]{0,40}\bagent ?finder\b/i, 26], [/\b(agents?|realtors?|partners?)\b[^.?!]{0,30}\b(gone|went|going|gotten) quiet\b/i, 18]] },
  // D106: Agent Finder (agents to meet: their loan partner left, they moved, producers) and its vendor feed.
  { id: "agentdata", key: "agentfinder", member: "partner", href: "/mlo/finder/data#connect", signals: [[/\b(retr|mmi|modex)\b/i, 12]] },
  { id: "agentfinder", key: "agentfinder", member: "partner", href: "/mlo/finder", signals: [[/\bagent ?finder\b/i, 20], [/\b(find|meet|discover|new|more|top|producing|producers?|prospect\w*)\b[^.?!]{0,20}\b(real estate agents?|agents|realtors?)\b/i, 15], [/\b(agents?|realtors?) (who |that )?(moved|switched|changed|left|relocated)\b/i, 15], [/\b(their|whose) (loan officer|lender|lo) (left|moved|changed)\b/i, 10]] },
  // D101: Ask M8 for a list (Contacts), or Lists for your team (agents, or named for the team). First, so they win ties.
  // D107: the partner portal (Agent M8): invite an agent, or see who joined. Ahead of the list and team ones.
  { id: "partners", key: "partners", member: "partner", signals: [[/\bagent ?m8\b|\bpartner portal\b|\b(realtor|agent) portal\b/i, 14], [/\b(agents?|realtors?)\b[^.?!]{0,30}\bportal\b/i, 12], [/\b(invite|invited|inviting|bring)\b[^.?!]{0,30}\b(agents?|realtors?)\b(?! (list|lists))/i, 9]] },
  { id: "teamlist", key: "agents", member: "partner", href: "/mlo/agents/setup#team-ask", signals: [[TEAM_LIST_ASK, 15]] },
  { id: "makelist", key: "contacts", member: "finder", href: "/mlo/contacts#ask-list", signals: [[LIST_ASK, 11]] },
  // D102: birthdays (month and day only). Sending them is the Marketing assistant's playbooks; today's are on Home's Who to reach.
  { id: "birthdaysend", key: "agents", member: "marketing", href: "/mlo/agents/setup#playbooks", signals: [[/\b(send|sending|text|texting|e-?mail|approve|turn on|set ?up|automat\w*|schedule)\b[^.?!]{0,30}\b(birthdays?|b-?days?)\b|\b(birthday|b-?day) (texts?|texting|e-?mails?|notes?|messages?|wishes|greetings?|playbooks?)\b/i, 13]] },
  { id: "birthdays", key: "home", member: "marketing", href: "/mlo#reach", signals: [[/\b(birthdays?|b-?days?)\b/i, 11]] },
  // Your own details (Getting started → Your details): the booking link, the application link, the phone.
  { id: "booking", key: "welcome", member: "concierge", href: "/mlo/welcome?focus=booking-link#booking-link", follow: /\b(booking|calendly|calendar|scheduling|schedule)\b/i, signals: [[/\bbooking\b/i, 6], [/\bcalendly\b|\bcal\.com\b|\bacuity\b|\bhubspot meetings?\b|\bscheduler\b/i, 7], [/\b(calendar|cal|scheduling|schedule|appointment|meeting)s? (link|page|url)\b/i, 7], [/\bbook (a )?(call|time|meeting|appointment)s?\b/i, 6]] },
  { id: "application", key: "welcome", member: "concierge", href: "/mlo/welcome?focus=application-link#application-link", follow: /\b(application|apply|portal|upload|app|1003|pos)\b/i, signals: [[/\b(application|apply|app|1003|loan app|portal|upload|document upload|doc upload|pos)( link| url| page)\b/i, 8], [/\b(borrower|arive|secure) portal\b/i, 6], [/\bportal\b/i, 3], [/\b1003\b|\bpos\b/i, 4]] },
  { id: "phone", key: "welcome", member: "concierge", href: "/mlo/welcome?focus=phone#phone", follow: /\b(phone|cell|number|line)\b/i, signals: [[/\b(my|direct|cell|office|work|mobile|business) (phone|cell|line|number)( number)?\b(?! (code|contacts?|app|export))/i, 6], [/\bphone number\b(?! (code|contacts?))/i, 3]] },
  { id: "details", key: "welcome", member: "concierge", href: "/mlo/welcome#details", follow: /\b(nmls|licen[cs]es?|sponsor)\b/i, signals: [[/\b(my|your) details\b/i, 5], [/\bnmls\b/i, 6], [/\b(my )?licen[cs]es?\b/i, 3], [/\bsponsor(ing company)?\b/i, 3]] },
  { id: "signature", key: "signature", member: "concierge", href: "/mlo/signature?focus=signature", follow: /\bsignature\b/i, signals: [[/\bsignatures?\b/i, 10], [/\bsign[- ]?off\b/i, 5], [/\b(photo|headshot|logo|picture)\b/i, 2]] },
  { id: "email", key: "email", member: "concierge", href: "/mlo/email?focus=email", follow: /\b(e-?mail|gmail|outlook|mailbox|inbox)\b/i, signals: [[/\b(gmail|outlook|microsoft( 365)?|office ?365|o365|m365|hotmail|google workspace|mailbox)\b/i, 7], [/\bconnect\w* (my |an |the )?(e-?mail|inbox)\b/i, 7], [/\b(my )?e-?mail\b.{0,15}\bconnected\b/i, 7], [/\b(send|sending) (e-?mails? )?from my (own )?(address|e-?mail|account)\b/i, 6]] },
  { id: "textsetup", key: "textsetup", member: "concierge", href: "/mlo/text-setup?focus=texting", follow: /\b(text(ing|s)?|sms)\b/i, signals: [[/\b(10dlc|a2p|sms|text messaging|business texting)\b/i, 7], [/\b(turn on|set ?up|setup|register|enable|activate|get)\b.{0,24}\b(text(ing|s)?|sms)\b/i, 6], [/\btexting\b/i, 4], [/\btext(ing|s)? (on|set ?up|working|turned on|ready)\b/i, 3], [/\b(carriers?|registration)\b/i, 3], [/\btext(ing)? number\b/i, 5]] },
  { id: "faceid", key: "security", member: "concierge", href: "/mlo/security?focus=face-id#face-id", follow: /\b(face ?id|passkey|touch ?id)\b/i, signals: [[/\bface ?id\b|\bpasskeys?\b|\btouch ?id\b/i, 8]] },
  { id: "security", key: "security", member: "concierge", follow: /\b(code|security|2fa)\b/i, signals: [[/\b(phone|sign[- ]?in|log ?in|security|verification|6-digit) codes?\b/i, 7], [/\b(two[- ]factor|2fa|mfa|authenticator)\b/i, 7], [/\bremember(ed)? (this |my )?(device|computer)s?\b/i, 7], [/\bsign[- ]?in security\b/i, 7], [/\bsecurity\b/i, 4], [/\bpassword\b/i, 3]] },
  { id: "timezone", key: "mysettings", member: "concierge", href: "/mlo/settings?focus=timezone#timezone", follow: /\btime ?zones?\b/i, signals: [[/\btime ?zones?\b/i, 8]] },
  { id: "alerts", key: "mysettings", member: "concierge", href: "/mlo/settings?focus=alerts#alerts", follow: /\b(alerts?|notifications?)\b/i, signals: [[/\bnotifications?\b|\bnotification hours\b/i, 6], [/\b(new[- ]?leads?|lead) alerts?\b/i, 7], [/\balerts?\b/i, 5]] },
  { id: "mysettings", key: "mysettings", member: "concierge", signals: [[/\bmy settings\b/i, 6]] },
  { id: "import", key: "import", member: "concierge", follow: /\b(contacts|import|clients)\b/i, signals: [[/\bimport\w*\b/i, 8], [/\b(csv|excel|spreadsheet|xlsx|vcard|vcf)\b/i, 6], [/\bupload\b.{0,20}\b(contacts|clients|list|file|book|database|leads)\b/i, 6], [/\bbring (in |over )?my\b/i, 6], [/\b(contacts|clients|past clients|book|database|sphere|list) (in|into|over)\b/i, 3], [/\bphone contacts\b/i, 6], [/\bfrom my (old )?crm\b/i, 6]] },
  { id: "permission", key: "permission", member: "compliance", follow: /\b(permission|consent)\b/i, signals: [[/\bwhy can'?t i (text|call|email|message)\b/i, 9], [/\b(permission|consent|opt[- ]?in|do[- ]not[- ]call|dnc)\b/i, 7]] },
  { id: "rules", key: "rules", member: "compliance", signals: [[/\b(respa|compliance|allowed to|is it legal|quiet hours|state rules?|opt[- ]?outs?|unsubscrib\w*|contact rules)\b/i, 7], [/\btext(s|ed)? stop\b|\bsays? stop\b|\bstop (texts?|messages?)\b/i, 7], [/\b(stops?|stopped)\b/i, 4]] },
  { id: "cleanup", key: "cleanup", member: "chief", signals: [[/\b(clean ?up|duplicates?|tidy|merge|dedupe|de-dupe)\b/i, 7]] },
  { id: "loa", key: "loa", member: "loa", signals: [[/\b(loa|escrow|title (company|commitment)|purchase agreement|contract|conditions?|closing disclosure|loan estimate|appraisal|underwrit\w*|overlays?|voe)\b/i, 7]] },
  { id: "connections", key: "connections", member: "concierge", follow: /\b(loan system|arive|encompass|lendingpad|zapier)\b/i, signals: [[/\b(arive|lendingpad|encompass|zapier|loan system|los|bonzo|total expert|shape crm)\b/i, 8], [/\bloans? get (here|in)\b/i, 7], [/\bsync\w*\b/i, 3], [/\bconnect\w*\b/i, 2]] },
  { id: "pipeline", key: "pipeline", member: "pipeline", signals: [[/\b(pipeline|milestones?|stage|locks?|closings?(?! disclosure)|loans?( are| is)? (late|stuck|behind))\b/i, 6]] },
  { id: "refi", key: "refi", member: "finder", signals: [[/\b(refi\w*|rate gap)\b/i, 7]] },
  { id: "leads", key: "leads", member: "business", signals: [[/\b(lead sources?|vendors?|zillow|web form|lead (spend|budget|cost)|scorecard|budget)\b/i, 7], [/\bleads?\b/i, 2]] },
  { id: "expenses", key: "expenses", member: "business", signals: [[/\b(expenses?|receipts?|tax(es)?|cpa|profit|mileage)\b/i, 7]] },
  // D118: "mail holiday cards to my agent list": the words go to Ask M8 on Cards by mail (?ask=), which puts the order together.
  { id: "cardask", key: "cards", member: "marketing", href: "/mlo/cards#ask", signals: [[CARD_ASK, 16]] },
  { id: "cards", key: "cards", member: "marketing", follow: /\b(cards?|thanks\.?io)\b/i, signals: [[/\b(cards?|postcards?|mailers?|holiday cards?|neighborhood|thanks\.?io)\b/i, 7]] },
  { id: "campaigns", key: "campaigns", member: "marketing", signals: [[/\b(campaigns?|drip|follow[- ]?ups?|sequence|nurture|newsletter)\b/i, 7]] },
  { id: "videos", key: "videos", member: "marketing", signals: [[/\bvideos?\b/i, 7]] },
  { id: "voicemail", key: "voicemail", member: "marketing", signals: [[/\bvoicemails?\b|\bvoicemail drops?\b/i, 8]] },
  { id: "templates", key: "templates", member: "marketing", signals: [[/\btemplates?\b|\bopen house\b|\brebuttals?\b/i, 8]] },
  { id: "inbox", key: "inbox", member: "chief", signals: [[/\b(repl(y|ies)|replied|inbox|wrote back|texted (me|back)|messages? waiting|conversations?)\b/i, 6]] },
  { id: "social", key: "agents", member: "marketing", signals: [[/\b(posts?|social|instagram|facebook|linkedin)\b/i, 6]] },
  { id: "assistants", key: "agents", member: "coach", signals: [[/\bai (assistants?|team)\b|\bplaybooks?\b/i, 7], [/\bmy team do\b|\bwho (on my team )?does what\b/i, 6]] },
  { id: "write", key: "concierge", member: "marketing", signals: [[/\b(anniversar\w*|check[- ]?ins?|write|notes? to|thank[- ]you|market update)\b/i, 5]] },
  { id: "drafts", key: "concierge", member: "chief", signals: [[/\b(drafts?|reminders?|concierge desk)\b/i, 6], [/\bapprove\b/i, 3]] },
  { id: "lists", key: "contacts", member: "chief", signals: [[/\b(lists?|filters?|tags?|search)\b/i, 5], [/\b(my contacts|contact list|my book)\b/i, 3]] },
  { id: "agentlist", key: "agentlist", member: "partner", signals: [[/\b(realtors?|real estate agents?|brokerages?)\b/i, 7], [/\b(agents?|partners?)\b(?! (do|does))/i, 5]] },
  { id: "scripts", key: "scripts", member: "coach", signals: [[/\b(goals?|practice|role[- ]?play|coach|habits?|scripts?|what (do|should) i say|objections?)\b/i, 6]] },
  { id: "academy", key: "academy", member: "coach", signals: [[/\b(training|lessons?|core way|academy)\b/i, 6]] },
  { id: "finder", key: "calls", member: "finder", signals: [[/\b(prospect\w*|find (more )?business|drum up( business)?|more business)\b/i, 6], [/\b(new leads?|past clients?)\b/i, 3]] },
  { id: "calls", key: "calls", member: "chief", signals: [[/\bwho (should|do|can) i (call|reach)\b|\bcall session\b|\bcalling hour\b/i, 7], [/\b(call|calls|calling|dial)\b/i, 3]] },
  { id: "team", key: "team", member: "concierge", signals: [[/\b(team members?|teammates?|invite|roles?(?![- ]?play)|people & roles|processor)\b/i, 7], [/\b(an?|my) (assistant|loan officer|team lead)\b(?! (do|does))/i, 5]] },
  { id: "export", key: "export", member: "concierge", signals: [[/\b(export|download (everything|my|all)|backup|back up|zip)\b/i, 7]] },
  { id: "setuphelp", key: "setuphelp", member: "concierge", signals: [[/\bset ?up (help|assistant)\b|\bhelp me set (it |things )?up\b/i, 7]] },
  { id: "messages", key: "messages", member: "compliance", signals: [[/\b(automatic messages|messages clients get|message wording)\b/i, 7]] },
  { id: "automations", key: "automations", member: "pipeline", signals: [[/\bautomations?\b|\bautomatic (loan )?updates?\b/i, 7]] },
  { id: "report", key: "report", member: "business", signals: [[/\bweekly report\b|\bmy numbers\b/i, 7]] },
  { id: "network", key: "network", member: "business", signals: [[/\b(membership|my fee|recruit\w*|production share)\b/i, 7]] },
  { id: "welcome", key: "welcome", member: "concierge", signals: [[/\b(getting started|first day|report a problem)\b/i, 6]] },
  { id: "home", key: "home", member: "chief", signals: [[/\b(my day|plan my day|top three|priorit\w*|dashboard|home (page|screen))\b/i, 6], [/\btoday\b/i, 3]] },
  // Platform pages (owners and team leads only; an LO's guide doesn't list them, so these never match for an LO).
  { id: "signups", key: "signups", member: "concierge", signals: [[/\bsign[- ]?ups?\b|\bsigned up\b|\bapprove (new )?loan officers?\b/i, 9]] },
  { id: "pilot", key: "pilot", member: "concierge", signals: [[/\bpilot (page|reports?|triage)\b|\bwho (has )?signed in\b|\b(reported problems|problem reports)\b/i, 8]] },
  { id: "launch", key: "launch", member: "concierge", signals: [[/\blaunch checklist\b|\b(before|until) (we|i|you) go live\b|\bhosting settings\b/i, 8]] },
  { id: "texting", key: "texting", member: "concierge", signals: [[/\btwilio\b|\bmessaging service\b/i, 8]] },
  { id: "setup", key: "setup", member: "concierge", signals: [[/\b(lender list|lenders|rate rule|lender playbook)\b/i, 9]] },
  { id: "pricing", key: "pricing", member: "concierge", signals: [[/\bpricing snapshots?\b|\bdaily pric\w*\b|\bprice (the )?scenarios?\b/i, 8]] },
  { id: "voice", key: "voice", member: "concierge", signals: [[/\bm8'?s voice\b|\bm8 voice\b|\breads? (replies )?aloud\b/i, 8]] },
  { id: "training", key: "training", member: "concierge", signals: [[/\bm8 training\b|\binstructions for (the )?(public )?(m8|chat)\b|\btrain m8\b/i, 9]] },
];

/** The best intent must reach this, and beat the runner-up for another place by this much. */
export const CONFIDENT_AT = 5;
export const MARGIN = 2;
/** A follow-up's bare topic word counts this much. */
const FOLLOW_W = 6;

// ---- Synonyms and typos (D100) ----

/** Ways people say the same thing, rewritten to the words the intents know. */
export const SYNONYMS: [RegExp, string][] = [
  [/\bcal(endar)? links?\b|\bbooking pages?\b|\bscheduling pages?\b|\bschedule links?\b|\bappointment links?\b/gi, "booking link"],
  [/\bapp links?\b|\b1003 links?\b|\bpos links?\b|\bupload links?\b|\bloan app links?\b/gi, "application link"],
  [/\boffice ?365\b|\bo365\b|\bm365\b|\boutlook\.com\b|\bhotmail\b|\bexchange\b/gi, "outlook"],
  [/\bsms\b|\btext messages?\b/gi, "texting"],
  [/\b2fa\b|\bmfa\b|\btwo[- ]step\b/gi, "phone code"],
  [/\be-mail\b/gi, "email"],
  [/\bxlsx\b|\bxls\b/gi, "spreadsheet"],
];

/** Words a typo is corrected to (only words longer than four letters). */
const VOCAB = [
  "calendly", "booking", "scheduling", "calendar", "appointment", "application", "portal", "upload", "signature", "outlook", "gmail", "microsoft", "mailbox",
  "texting", "import", "spreadsheet", "permission", "consent", "campaign", "campaigns", "voicemail", "voicemails", "video", "videos", "expenses", "expense",
  "receipt", "receipts", "security", "authenticator", "password", "passkey", "notifications", "alerts", "connect", "connected", "connections", "encompass",
  "lendingpad", "zapier", "pipeline", "refinance", "escrow", "appraisal", "duplicates", "cleanup", "export", "download", "backup", "template", "templates",
  "scripts", "training", "postcard", "postcards", "cards", "notecards", "holiday", "holidays", "thanksgiving", "invite", "teammate", "membership", "settings", "registration", "carriers", "contacts", "inbox",
  "replies", "details", "license", "licenses", "sponsor", "phone", "number", "signups", "pricing", "launch", "checklist", "automations", "report", "weekly",
  "budget", "vendor", "sources", "mileage", "dictation", "assistant", "assistants", "anniversary", "realtor", "realtors", "agents", "clients",
  "device", "devices", "computer", "timezone", "scorecard", "script", "replied", "reminders", "drafts", "lessons", "lesson", "playbooks", "please", "milestones",
  "birthday", "birthdays", "playbook", "approve", "brainstorm", "preview", "version", "versions", "wording",
  // D106
  "finder", "brokerage", "brokerages", "relocated", "producers",
  // D114
  "partnership", "partnerships", "health", "quiet",
];
/** Words that are fine as they are (never "corrected"). */
const KNOWN = new Set<string>([
  ...VOCAB,
  ...[...STOP],
  ...GUIDE.flatMap((g) => g.words),
  ..."where there their these those which would could should about after again always people person place please thing things write draft drafts texts calls email emails lists links leads loans money house homes today agent check change number clients contact business borrower borrowers buyer buyers seller sellers phones calling called loan setup turned working ready really still never maybe great thanks thank hello first second third right wrong other another every before later since until while being doing using making taking given going coming showing notes notice nobody someone something anything nothing everything client message messages page pages field fields where's what's doesn't isn't aren't haven't hasn't won't can't don't didn't couldn't shouldn't wouldn't".split(/\s+/),
]);

/** Whether a word is one Command Center knows (a page, a setting, a common word): never a person's name. */
export const isKnownWord = (w: string) => KNOWN.has(w.toLowerCase()) || KNOWN.has(w.toLowerCase().replace(/s$/, ""));

/** Optimal string alignment distance (a swap of two letters counts as one). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** One word's correction: the single nearest known keyword (same first letter; 1 edit up to 7 letters, 2 from 8). */
export function correctWord(w: string): string {
  const low = w.toLowerCase();
  if (low.length <= 4 || !/^[a-z]+$/.test(low) || KNOWN.has(low) || KNOWN.has(low.replace(/(es|s)$/, ""))) return w;
  const max = low.length >= 8 ? 2 : 1;
  let near: string[] = [];
  let bestD = Infinity;
  for (const v of new Set(VOCAB)) {
    if (v[0] !== low[0] || Math.abs(v.length - low.length) > max) continue;
    const dist = editDistance(low, v);
    if (dist > max || dist > bestD) continue;
    if (dist < bestD) [near, bestD] = [[], dist];
    near.push(v);
  }
  // Two equally near words are a tie, unless they're one word and its plural ("template", "templates").
  const stem = (x: string) => x.replace(/s$/, "");
  if (!near.length || new Set(near.map(stem)).size > 1) return w;
  return near.sort((a, b) => Math.abs(a.length - low.length) - Math.abs(b.length - low.length) || a.length - b.length)[0];
}

/** The question as the intents read it: typos fixed, then synonyms rewritten. */
export function normalizeAsk(question: string): string {
  let q = String(question ?? "").replace(/[A-Za-z]+/g, (w) => correctWord(w));
  for (const [re, to] of SYNONYMS) q = q.replace(re, to);
  return q;
}

// ---- Routing ----

/** "Is my booking link set?", "is texting on?": a question about what's set up right now (D100). */
export const STATUS_Q = /\b(is|are|did|have|has|am)\b(?![^?.!]*\bhow\b)[^?.!]{0,40}\b(set|set up|on|connected|turned on|working|done|ready|linked|imported|recorded|added)\b/i;
/** "And my application link?", "what about texting": a follow-up to the last answer in this panel (D100). */
export const FOLLOW_UP = /^\s*(and|what about|how about|also|same (for|with)|plus|ok,? and|then)\b/i;

/** What the panel remembers between asks, in memory only: the last topic and whether it was a status question. */
export type AskContext = { intent: string; status: boolean };
export const isAskContext = (v: unknown): v is AskContext => !!v && typeof v === "object" && typeof (v as AskContext).intent === "string" && INTENTS.some((i) => i.id === (v as AskContext).intent) && typeof (v as AskContext).status === "boolean";

export type Scored = { intent: Intent; n: number };
export function scoreIntents(question: string, entries: GuideEntry[] = GUIDE, followUp = false): Scored[] {
  const q = normalizeAsk(question);
  return INTENTS.filter((i) => entries.some((e) => e.key === i.key))
    .map((intent) => ({ intent, n: intent.signals.reduce((t, [re, w]) => t + (re.test(q) ? w : 0), 0) + (followUp && intent.follow?.test(q) ? FOLLOW_W : 0) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || INTENTS.indexOf(a.intent) - INTENTS.indexOf(b.intent));
}

const routeOf = (i: Intent, entries: GuideEntry[]): Route => {
  const g = entries.find((e) => e.key === i.key) ?? GUIDE.find((e) => e.key === i.key)!;
  const c = INTENT_COPY[i.id];
  return { member: i.member, key: g.key, href: i.href ?? g.href, label: c?.label ?? g.label, place: c?.place ?? g.label };
};

/** D101: a list intent's route, with the person's own words in the address so they land in the box (?ask=…, never asked by itself). */
export const MAX_LIST_ASK = 300;
function listRoute(i: Intent, entries: GuideEntry[], words: string): Route {
  const r = routeOf(i, entries);
  const [path, hash] = r.href.split("#");
  const ask = String(words ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LIST_ASK);
  // Agents are the Partner's; a list of people is the Business Finder's.
  const member: Member = /\b(agents?|realtors?|brokers?)\b/i.test(ask) ? "partner" : "finder";
  return { ...r, member, href: `${path}${ask ? `?ask=${encodeURIComponent(ask)}` : ""}${hash ? `#${hash}` : ""}` };
}

/** D118: the card order's route: the person's words ride along to Ask M8 on Cards by mail (never ordered by itself). */
function askRoute(i: Intent, entries: GuideEntry[], words: string): Route {
  const r = routeOf(i, entries);
  const [path, hash] = r.href.split("#");
  const ask = String(words ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LIST_ASK);
  return { ...r, href: `${path}${ask ? `?ask=${encodeURIComponent(ask)}` : ""}${hash ? `#${hash}` : ""}` };
}

/** D103: a playbook intent's route, opening the named playbook's card in the right mode (?focus=pb-<mode>-<id>). */
function playbookRoute(i: Intent, entries: GuideEntry[], words: string): Route {
  const r = routeOf(i, entries);
  const mode = PB_MODE[i.id];
  const id = mode ? PB_NAMED.find(([re]) => re.test(words))?.[1] : undefined;
  if (!mode || !id) return r;
  const [path, hash] = r.href.split("#");
  return { ...r, href: `${path}?focus=pb-${mode}-${id}${hash ? `#${hash}` : ""}` };
}

/** Whether a request asks for something written (on a contact's page that's Write it with M8). */
export const WRITE_WORDS = /\b(write|draft|text|email|note|message|send|reach out|check in|thank)\b/i;

export type RouteResult = { route: Route; confident: boolean; options: Route[]; intent: string | null; status: boolean; followUp: boolean };

/** The full routing decision: the place, whether it's sure, the closest places when it isn't, and whether it asks what's set up. */
export function routeFor(question: string, ref: PageRef | null = null, entries: GuideEntry[] = GUIDE, ctx: AskContext | null = null): RouteResult {
  const raw = String(question ?? "");
  const q = normalizeAsk(raw);
  const followUp = !!ctx && (FOLLOW_UP.test(raw) || raw.trim().split(/\s+/).length <= 4);
  const status = STATUS_Q.test(q) || (followUp && !!ctx?.status);
  const sure = (route: Route, intent: string | null): RouteResult => ({ route, confident: true, options: [], intent, status, followUp });
  if (ref?.page === "contact" && ref.id && WRITE_WORDS.test(q) && !/\b(signature|booking|application link|import)\b/i.test(q)) return sure({ member: "marketing", key: "contacts", href: `/mlo/contacts/${ref.id}#conversation`, label: "Write it with M8", place: "Write it with M8" }, "write");
  if (ref?.page === "loan" && ref.id && /\b(escrow|title|fees?|deadlines?|conditions?|documents?|loa|this loan|this file|closing)\b/i.test(q)) return sure({ member: "loa", key: "loa", href: `/mlo/pipeline/${ref.id}#loa`, label: "Your LOA on this loan", place: "Your LOA on this loan" }, "loa");
  const scored = scoreIntents(raw, entries, followUp);
  const top = scored[0];
  const rival = scored.find((x) => x.intent.key !== top?.intent.key || (x.intent.href ?? "") !== (top?.intent.href ?? ""));
  // D101: a list ask on Set up your team fills that page's box in place; anywhere else, the ask rides along (?ask=).
  if (LIST_ASK.test(q) && ref?.page === "teamsetup") return sure(listRoute(INTENTS.find((i) => i.id === "teamlist")!, entries, raw), "teamlist");
  if (top && top.n >= CONFIDENT_AT && (!rival || top.n - rival.n >= MARGIN)) return sure(top.intent.id === "cardask" ? askRoute(top.intent, entries, raw) : top.intent.id === "teamlist" || top.intent.id === "makelist" ? listRoute(top.intent, entries, raw) : top.intent.id in PB_MODE ? playbookRoute(top.intent, entries, q) : routeOf(top.intent, entries), top.intent.id);
  // "What can I do on this page?": the page's own owner.
  if (/\bthis (page|screen)\b/i.test(q) && ref?.navKey && entries.some((e) => e.key === ref.navKey)) {
    const g = entries.find((e) => e.key === ref.navKey)!;
    return sure({ member: g.owner, key: g.key, href: g.href, label: g.label, place: g.label }, null);
  }
  // Not sure: say so, and offer the closest two or three places (intents first, then the guide's words). Never a guess.
  const seen = new Set<string>();
  const options: Route[] = [];
  const push = (r: Route) => {
    if (seen.has(r.href) || options.length >= 3) return;
    seen.add(r.href);
    options.push(r);
  };
  for (const s of scored) push(routeOf(s.intent, entries));
  for (const g of guideMatches(q, entries, 3, 2)) push({ member: g.owner, key: g.key, href: g.href, label: g.label, place: g.label });
  if (options.length < 2) for (const k of ["setuphelp", "welcome", "home"]) {
    const g = entries.find((e) => e.key === k);
    if (g) push({ member: g.owner, key: g.key, href: g.href, label: g.label, place: g.label });
  }
  const home = entries.find((e) => e.key === "home") ?? GUIDE.find((e) => e.key === "home")!;
  return { route: options[0] ?? { member: "concierge", key: home.key, href: home.href, label: home.label, place: home.label }, confident: false, options, intent: null, status, followUp };
}

export function routeAsk(question: string, ref: PageRef | null = null, entries: GuideEntry[] = GUIDE, ctx: AskContext | null = null): Route {
  return routeFor(question, ref, entries, ctx).route;
}

/** A team member's name for "Handed to …". */
export const memberName = (k: Member) => (k === "concierge" ? "your Concierge" : k === "chief" ? "your Chief of Staff" : k === "loa" ? "your Loan Officer Assistant" : `your ${AGENTS[k].name}`);

/** The guide as the model reads it (constants only; no person's data). */
export function guideText(entries: GuideEntry[]): string {
  const extra = INTENTS.filter((i) => i.href && entries.some((e) => e.key === i.key) && INTENT_COPY[i.id]?.how).map((i) => `- ${i.key} (${i.href}) · owner: ${i.member} · ${INTENT_COPY[i.id]!.label}: ${INTENT_COPY[i.id]!.how}`);
  return [...entries.map((g) => `- ${g.key} · ${g.label} (${g.href}) · owner: ${g.owner} · ${g.does}${g.howto ? ` How: ${g.howto}` : ""}`), ...extra].join("\n");
}

export type GuideAnswer = { route: Route; lines: string[]; matched: boolean; options: Route[]; intent: string | null; status: boolean; followUp: boolean };

/** The answer without the AI: the route's page and how-to, or (when unsure) the closest places to look. */
export function guideAnswer(question: string, ref: PageRef | null, entries: GuideEntry[] = GUIDE, ctx: AskContext | null = null): GuideAnswer {
  const r = routeFor(question, ref, entries, ctx);
  const { route } = r;
  const g = entries.find((e) => e.key === route.key);
  const lines: string[] = [];
  if (!r.confident) {
    for (const o of r.options) {
      const og = entries.find((e) => e.key === o.key);
      const how = INTENTS.find((i) => i.href === o.href)?.id;
      lines.push(`${o.label}: ${(how && INTENT_COPY[how]?.how) || og?.does || ""}`.replace(/: $/, ""));
    }
    return { route, lines, matched: false, options: r.options, intent: null, status: r.status, followUp: r.followUp };
  }
  const how = r.intent ? INTENT_COPY[r.intent]?.how : undefined;
  if (route.label === "Write it with M8") lines.push("Write it with M8 sits above the text box on this person's page: pick a quick pick or type a few words, read the draft, then press Send.");
  else if (how) lines.push(`${route.label}: ${how}`);
  else if (g) lines.push(`${g.label}: ${g.howto ?? g.does}`);
  return { route, lines, matched: true, options: [], intent: r.intent, status: r.status, followUp: r.followUp };
}

// ---- Live setup facts (D100) ----

/** Which fact answers "is my … set?" for an intent. */
export const FACT_OF: Record<string, FactKey> = { booking: "booking", application: "portal", phone: "phone", signature: "signature", email: "mailbox", textsetup: "texting", security: "mfa", import: "contacts", permission: "permission", connections: "loan_system", cards: "cards", drafts: "concierge" };
export type FactKey = "booking" | "portal" | "phone" | "signature" | "mailbox" | "texting" | "mfa" | "contacts" | "permission" | "loan_system" | "cards" | "concierge";
/** Where each one is fixed: the exact page and #anchor, and the place's name for the button. */
export const FACT_FIX: Record<FactKey, { href: string; place: string }> = {
  booking: { href: "/mlo/welcome?focus=booking-link#booking-link", place: "Your details" },
  portal: { href: "/mlo/welcome?focus=application-link#application-link", place: "Your details" },
  phone: { href: "/mlo/welcome?focus=phone#phone", place: "Your details" },
  signature: { href: "/mlo/signature?focus=signature", place: "Email signature" },
  mailbox: { href: "/mlo/email?focus=email", place: "Email" },
  texting: { href: "/mlo/text-setup?focus=texting", place: "Texting for your company" },
  mfa: { href: "/mlo/security?focus=phone-code#setup", place: "Sign-in security" },
  contacts: { href: "/mlo/contacts/import", place: "Import" },
  permission: { href: "/mlo/contacts/permission", place: "Permission" },
  loan_system: { href: "/mlo/connections", place: "Connections" },
  cards: { href: "/mlo/cards", place: "Cards by mail" },
  concierge: { href: "/mlo/concierge", place: "Concierge" },
};
/** What's set up right now: true, false, or null when it doesn't apply or can't be told. */
export type Facts = Partial<Record<FactKey, boolean | null>>;

/** "Is my booking link set?" from the facts: yes, or no with a Fix it here button to the exact place. Null when no fact applies. */
export function factAnswer(intent: string | null, facts: Facts, base: Route): { route: Route; line: string; set: boolean } | null {
  const key = intent ? FACT_OF[intent] : undefined;
  if (!key) return null;
  const v = facts[key];
  if (v === null || v === undefined) return null;
  const fix = FACT_FIX[key];
  const route: Route = v ? { ...base, place: base.place ?? fix.place } : { ...base, href: fix.href, place: fix.place, cta: F.ask.fixHere(fix.place) };
  return { route, line: v ? FACT_COPY[key].yes : FACT_COPY[key].no, set: v };
}

// ---- The answer the panel shows (client-safe; the server's answer has the same shape) ----

export type AnswerBy = "ai" | "guide" | "refused" | "fact" | "offline";
export type Handoff = { member: Member; name: string; href: string; label: string; cta: string };
export type AnswerView = { ok: true; by: AnswerBy; question: string; lines: string[]; handoff: Handoff | null; options?: { href: string; label: string }[]; context?: AskContext | null; dest: string };

export const handoffOf = (r: Route): Handoff => ({ member: r.member, name: memberName(r.member), href: r.href, label: r.label, cta: buttonText(r) });
export const optionsOf = (rs: Route[]) => rs.map((o) => ({ href: o.href, label: buttonText(o) }));

/** The guide's answer as the panel shows it: one exact button when sure, the closest choices when not. */
export function viewOf(q: string, a: GuideAnswer, by: AnswerBy, lead: string[] = []): AnswerView {
  return {
    ok: true,
    by,
    question: q,
    lines: [...lead, ...(a.matched ? [] : [F.ask.noMatch]), ...a.lines],
    handoff: a.matched ? handoffOf(a.route) : null,
    ...(a.matched ? {} : { options: optionsOf(a.options) }),
    context: a.intent ? { intent: a.intent, status: a.status } : null,
    dest: a.matched ? a.route.key : "unsure",
  };
}

/** D100: the panel's own answer when the server call fails or times out: "I couldn't answer just now" plus the guide. */
export function offlineAnswer(question: string, path: string, ctx: AskContext | null = null): AnswerView {
  const ref = floatPageOf(path);
  const a = guideAnswer(question, ref, visibleGuide({ admin: false, signedIn: true }), ctx);
  return viewOf(String(question ?? "").slice(0, 500), a, "offline", [F.ask.failed]);
}
