/**
 * lib/content/agent-finder.ts — every word on Agent Finder (D106): /mlo/finder, an agent's page,
 * "Where the data comes from", the Connections section and the public /agents/remove page.
 * Pure, client-safe.
 *
 * Rules for these words: plain, calm and specific; every reason says how we know; nothing of value
 * is offered to agents and there is no referral language (RESPA); nothing about who an agent is as
 * a person or about neighborhoods (fair lending, fair housing); no "he"/"she" (an agent is "they");
 * borrowers are only ever "a client of yours". Daily pages say "connection link", never the
 * technical name; technical steps sit in the owner's folded TechSteps.
 */
import type { FinderEvent, FinderEventKind, SourceId, VendorId } from "@/lib/finder/types";
import type { Tier } from "@/lib/finder/signals";
import type { Coverage } from "@/lib/finder/types";
import type { RosterAccess } from "@/lib/finder/coverage";
import { usStateName } from "@/lib/us-states";

const DAY = 86400000;
const parse = (iso: string) => Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);
const monthOf = (iso: string, withYear: boolean) => new Date(parse(iso)).toLocaleDateString("en-US", { month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
/** "Nov 18" or "Nov 18, 2025". */
export const shortDate = (iso: string, now = new Date()) =>
  new Date(parse(iso)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(iso.slice(0, 4) !== now.toISOString().slice(0, 4) ? { year: "numeric" } : {}), timeZone: "UTC" });
/** "today", "5 days ago", "3 weeks ago", "in October", "in March 2025". */
export function ago(iso: string, now = new Date()): string {
  const d = Math.floor((now.getTime() - parse(iso)) / DAY);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 14) return `${d} days ago`;
  if (d < 63) return `${Math.round(d / 7)} weeks ago`;
  return `in ${monthOf(iso, iso.slice(0, 4) !== now.toISOString().slice(0, 4))}`;
}
const months = (days: number) => Math.max(1, Math.round(days / 30.4));
const stateName = (st: string | null | undefined) => (st ? usStateName(st) ?? st : "their state");

export const SOURCE_NAMES: Record<SourceId, { name: string; badge: string; what: string }> = {
  own_loans: { name: "Your closed loans", badge: "Your loans", what: "The buyer's and seller's agents on your own closed loans (the Closing Disclosure's contact page), from your loan system and the files you import. Only their business details; for your clients, only that it was a client of yours." },
  own_contacts: { name: "Your contacts", badge: "Your contacts", what: "Agents already in your Contacts, and the clients you've linked to an agent." },
  vendor_retr: { name: "Your RETR feed", badge: "RETR", what: "What your own RETR account sends: the agent's company, email and mobile, buyer and seller deals and volume, and the loan officers their buyers used. Your subscription, your book only." },
  vendor_mmi: { name: "Your MMI feed", badge: "MMI", what: "What your own MMI account sends about agents and the loan officers they close with. Your subscription, your book only." },
  vendor_modex: { name: "Your Modex feed", badge: "Modex", what: "What your own Modex account sends. Your subscription, your book only." },
  ca_dre_mlo: { name: "California loan officer list", badge: "CA list", what: "California's Department of Real Estate publishes every licensee with a loan officer endorsement each day: NMLS ID, sponsoring company and status. It's how we see a California loan officer change companies or go inactive. Names, NMLS IDs, companies and status only; addresses and phones in the file aren't kept." },
  tx_trec: { name: "Texas real estate license list", badge: "TX list", what: "TREC's list (Texas's real estate licensing agency) of sales agents and brokers: license, status, first license date, sponsoring broker and when that sponsorship started. It's how we see a Texas agent change brokerage or get licensed. No phone, email or address is in it or kept." },
  tx_trec_apps: { name: "Texas license applications", badge: "TX applications", what: "TREC's list (Texas's real estate licensing agency) of people who applied for a first sales agent or broker license, with the date. Name and date only." },
  ca_dre: { name: "California real estate license list", badge: "CA list", what: "California's Department of Real Estate list of salespersons and brokers: license, status, first license date and responsible broker. Mailing addresses in the file aren't kept." },
  ca_dre_new: { name: "California new licensees", badge: "CA new", what: "California's weekly list of newly licensed salespersons and brokers, with their responsible broker. Mailing addresses aren't kept." },
  ny_dos: { name: "New York real estate license list", badge: "NY list", what: "New York's Department of State list of active salespersons and brokers: license, type, business name and business city." },
  co_dre: { name: "Colorado real estate license list", badge: "CO list", what: "Colorado's Division of Real Estate list of brokers: license, status and first issue date. The file names no brokerage." },
  ct_dcp: { name: "Connecticut real estate license list", badge: "CT list", what: "Connecticut's Department of Consumer Protection list of salespersons: license, status, supervising broker and the date of the latest change. Street addresses aren't kept." },
  de_dpr: { name: "Delaware real estate license list", badge: "DE list", what: "Delaware's Division of Professional Regulation list of salespersons and brokers: license, type, status and issue date. The file names no brokerage." },
  fl_dbpr: { name: "Florida real estate license list", badge: "FL list", what: "Florida DBPR's weekly list of sales associates and brokers: license, rank, status and its date, first license date and employing broker. Mailing addresses aren't kept." },
  ct_dob_mlo: { name: "Connecticut loan officer list", badge: "CT loan officers", what: "Connecticut's Department of Banking list of licensed loan officers: NMLS ID, sponsoring company and status. It's how we see a Connecticut loan officer change companies or go inactive." },
  fl_ofr_mlo: { name: "Florida loan officer list", badge: "FL loan officers", what: "Florida's Office of Financial Regulation monthly list of loan officers: NMLS ID, status and its date. The file's addresses and phones are never read or kept. It names no company, so it shows only when one went inactive." },
  ny_dfs_mlo: { name: "New York DFS weekly bulletin", badge: "NY bulletin", what: "The New York Department of Financial Services' weekly bulletin: loan officer license applications received and withdrawn, by NMLS ID. A withdrawal is a weaker sign than a license ending, so it counts for less." },
  de_osbc_mlo: { name: "Delaware loan officer list", badge: "DE loan officers", what: "Delaware's approved loan officers, published as a long PDF. Coming once a reliable reading of it is checked." },
  hi_dfi_mlo: { name: "Hawaii loan officer list", badge: "HI loan officers", what: "Hawaii's licensed loan officers with their sponsoring company, published as a PDF a few times a year. Coming once a reliable reading of it is checked." },
  state_re_files: { name: "More state license lists", badge: "State list", what: "Virginia, Arizona, Nevada, Michigan, Kansas, West Virginia and Missouri also publish free license files. They're next." },
  nmls_b2b: { name: "NMLS company changes", badge: "NMLS", what: "Loan officer company and status changes in every state, once NMLS approves our use." },
  recorded_loans: { name: "Recorded loans", badge: "Recorded loans", what: "Which agent and which loan officer were on each recorded purchase, through a data company, once a contract allows showing it." },
  apollo: { name: "Your Apollo account", badge: "Apollo", what: "Business emails and phones from your own Apollo account, once Apollo agrees." },
  google_places: { name: "Google business listings", badge: "Google", what: "A brokerage office's phone and website, looked up when you ask (only the listing's ID is kept)." },
  meta_ads: { name: "Meta Ad Library", badge: "Ads", what: "Which agents are advertising homes, after a test of what the library allows." },
  mail_contacts: { name: "Agents you already email", badge: "Your email", what: "With your say-so, the agents in your own Microsoft or Google contacts." },
  agent_m8: { name: "Agent M8 sign-ups", badge: "Agent M8", what: "Agents who sign up on Agent M8 through you, with what they choose to share." },
};
export const VENDOR_NAMES: Record<VendorId, string> = { retr: "RETR", mmi: "MMI", modex: "Modex" };
export const vendorOf = (s: SourceId): string | null => (s.startsWith("vendor_") ? VENDOR_NAMES[s.slice(7) as VendorId] : null);

/** The label over a card's lead reason. */
export const KIND_CHIP: Record<FinderEventKind, string> = {
  lo_inactive: "Loan partner left",
  lo_company_change: "Loan partner left",
  loyalty_shift: "Loan partner changed",
  new_in_state: "Relocated",
  firm_change: "Relocated",
  dormant_partner: "Quiet partner",
  new_partner: "New partner",
  new_licensee: "New agent",
  status_change: "License changed",
  disappeared: "License changed",
};

export const TIER: Record<Tier, string> = { top: "Top producer", strong: "Strong producer", rising: "Rising producer" };

/** One change in plain words. */
export function reasonLine(e: FinderEvent, now = new Date()): string {
  const d = e.detail;
  switch (e.kind) {
    case "lo_inactive":
      if (d.note === "withdrawn") return `Their usual loan officer withdrew a ${stateName(d.state)} license application ${ago(e.at, now)}`;
      return d.to === null && d.from !== "active" ? `Their usual loan officer left the state's list ${ago(e.at, now)}` : `Their usual loan officer's license went inactive ${ago(e.at, now)}`;
    case "lo_company_change":
      return `Their usual loan officer moved to another company ${ago(e.at, now)}`;
    case "loyalty_shift":
      return d.count !== undefined && !Number.isNaN(Number(d.from)) ? `Their loans with their usual loan officer fell from ${d.from} to ${d.to}` : `Their main loan officer changed ${ago(e.at, now)}`;
    case "new_in_state":
      return `Moved to ${stateName(d.state)} from ${d.from ? stateName(d.from) : "another state"} ${ago(e.at, now)}`;
    case "firm_change":
      return d.to ? `Moved to ${d.to} ${ago(e.at, now)}` : `Changed brokerage ${ago(e.at, now)}`;
    case "dormant_partner":
      return `You closed ${d.count ?? 2} together; quiet for ${months(d.days ?? 180)} months`;
    case "new_partner":
      return (d.count ?? 1) > 1 ? `New partner: ${d.count} closings together since ${monthOf(e.at, e.at.slice(0, 4) !== now.toISOString().slice(0, 4))}` : `Your first closing together was ${ago(e.at, now)}`;
    case "new_licensee":
      return d.note === "applied" ? `Applied for a ${stateName(d.state)} license ${ago(e.at, now)}` : `Newly licensed ${ago(e.at, now)}`;
    case "status_change":
      return `Their license went inactive ${ago(e.at, now)}`;
    case "disappeared":
      return `No longer on ${stateName(d.state)}'s license list`;
  }
}

/** "How we know", always with the source and the date. */
export function howWeKnow(e: FinderEvent, now = new Date()): string {
  const d = e.detail;
  const when = shortDate(e.at, now);
  const src = SOURCE_NAMES[e.source].name;
  const vendor = vendorOf(e.source);
  const lo = d.loName ? d.loName : "that loan officer";
  const byName = d.matched === "name" ? (e.kind.startsWith("lo_") ?" Matched by name and company, not NMLS ID." : " Matched by name, state and brokerage, not license number.") : "";
  switch (e.kind) {
    case "lo_inactive":
      if (d.note === "withdrawn") return `${src} for ${when} lists ${lo}'s ${stateName(d.state)} license application as withdrawn. Their usual loan officer comes from your own feed${d.count ? ` (${d.count} of their loans)` : ""}.${byName}`;
      return `${src} shows ${lo} inactive since ${when}. Their usual loan officer comes from your own feed${d.count ? ` (${d.count} of their loans)` : ""}.${byName}`;
    case "lo_company_change":
      return `${src} shows ${lo} at ${d.to ?? "a new company"} since ${when}${d.from ? `, after ${d.from}` : ""}. Their usual loan officer comes from your own feed${d.count ? ` (${d.count} of their loans)` : ""}.${byName}`;
    case "new_in_state":
      return `${src} shows a new ${stateName(d.state)} license on ${when}; ${listOf(d.from)} shows an older or lapsed one with the same name. Matched by name across the two states' lists, not license number.`;
    case "new_licensee":
      if (d.note === "applied") return `${src}: application received ${when}. Not licensed yet.${byName}`;
      return `${src}: first licensed ${when}${d.to ? `, with ${d.to}` : ""}.${byName}`;
    case "loyalty_shift":
      return d.count !== undefined && !Number.isNaN(Number(d.from)) ? `Your ${vendor ?? "vendor"} feed on ${when}: loans with their usual loan officer down from ${d.from} to ${d.to}.` : `Your ${vendor ?? "vendor"} feed on ${when}: their main loan officer was ${d.from}; now it's ${d.to}.`;
    case "firm_change":
      if (e.source === "own_loans") return `Your closed loans: ${d.from ?? "another brokerage"} before, ${d.to ?? "a new one"} on your loan that closed ${when}.`;
      return `${src} on ${when}: ${d.from ?? "another brokerage"} before, ${d.to ?? "a new one"} now.${byName}`;
    case "dormant_partner":
      return `From your closed loans: ${d.count ?? 2} closings together, the last one ${months(d.days ?? 180)} months ago.`;
    case "new_partner":
      return `From your closed loans: your first closing together closed ${when}.`;
    default:
      return `${src}, ${when}.${byName}`;
  }
}

/** "the Texas list" for a two-letter state, for new_in_state's how-we-know line. */
function listOf(st: string | null | undefined): string {
  return st ? `the ${stateName(st)} list` : "another state's list";
}

export const AGENT_FINDER = {
  title: "Who to approach this week",
  sub: "Real estate agents in your states, with the three moments an introduction is most welcome at the top: their loan partner left, they moved, or they're a producer with an opening.",
  how: [
    "Agent Finder reads the agents on your own closed loans, the agents in your Contacts, your own RETR, MMI or Modex account if you connect it, and the states' public license lists the owner has turned on. Each card says what changed and how we know, with the source and the date.",
    "Ranking adds up what changed (newer counts more), how much the agent produces when your feed says so, and the closings you share. Nothing about who an agent is as a person, or about neighborhoods, is ever used.",
    "Nothing is sent from here. Draft a note opens the agent in Contacts with Write it with M8, and every text or email still goes through your contact rules and the hold to send.",
  ],
  off: "Agent Finder is turned off for everyone.",
  offTech: "Agent Finder is off while CC_FINDER is \"false\". Remove it (or set it to anything else) in the project's environment settings and redeploy.",
  noBook: "Your account isn't linked to a loan officer's book yet, so there are no agents to show. Ask the owner to link your account on People & roles.",
  basicLogin: "You're signed in with the shared login, which has no book of its own. Sign in with your own account to see your agents.",
  example: {
    banner: "These are examples. Your own agents show here once your closed loans name them, you add agents to Contacts, or you connect your RETR, MMI or Modex account.",
    tag: "EXAMPLE",
    line: "Invented agent, for illustration",
    start: "Where your agents come from",
    connect: "Connect your RETR, MMI or Modex",
    import: "Import a closed-loans file",
  },
  empty: "No agents yet. Once your loan system or a closed-loans file names a buyer's or seller's agent, or your vendor feed sends one, they show here.",
  heads: {
    partner: { prio: "Priority 1", title: "Their loan partner left", lead: "The loan officer this agent used most left, changed companies, or lost this agent's loans." },
    reloc: { prio: "Priority 2", title: "They relocated", lead: "The agent moved to a new brokerage or a new state." },
    prod: { prio: "Priority 3", title: "Producers", lead: "Agents who close the most financed buyers, from your own feed." },
    pairing: (n: number) => `Producer with an opening · ${n}`,
    see: (n: number) => (n ? `See these ${n}` : "None this week"),
    none: "None right now.",
  },
  moreTitle: "More to look at",
  more: {
    dormant: { title: "Partners who went quiet", why: "Agents you closed two or more loans with, then nothing for six months or more." },
    newPartner: { title: "Your new partners", why: "Agents you closed your first loan with in the last four months: a good time to say thanks for working together." },
    newLicensee: { title: "Newly licensed agents", why: "A first license on a state list, and no regular loan partner yet." },
  },
  filters: {
    label: "Show",
    all: "Everyone ranked",
    partner: "Loan partner left",
    reloc: "Relocated",
    prod: "Producers",
    more: "More to look at",
    state: "State",
    anyState: "Any state",
    known: "Only agents I already know",
    apply: "Show",
    hidden: (n: number) => `Not a fit (${n})`,
    back: "Back to this week's list",
  },
  rankedTitle: "Ranked for you",
  count: (n: number) => `${n} ${n === 1 ? "agent" : "agents"} · best fit first`,
  card: {
    fit: "Fit",
    rank: (n: number) => `#${n}`,
    how: "How we know",
    deals: (n: number) => `${n} buyer ${n === 1 ? "deal" : "deals"}`,
    months12: "12 months",
    volume: (m: number) => `$${m.toFixed(1)}M buyer volume`,
    closed: (n: number) => `You closed ${n} together`,
    client: "a client of yours",
    pairing: "Producer + an opening",
    draft: "Draft a note",
    add: "Add to my contacts",
    open: "Open in Contacts",
    notFit: "Not a fit",
    showAgain: "Show again",
    invite: "Invite to Agent M8",
    inviteSoon: "Agent M8 invites: coming soon",
    profile: (name: string) => `${name}'s page`,
  },
  rest: { title: "Everyone else", note: (n: number) => `${n} more ${n === 1 ? "agent" : "agents"} with nothing new this week.`, shown: 50 },
  dataLink: "Where the data comes from",
  flash: {
    added: (name: string) => `${name} is in your Contacts as an agent, tagged "Agent Finder". No permission is recorded for texts or calls.`,
    existed: (name: string) => `${name} was already in your Contacts.`,
    hidden: (name: string) => `${name} is hidden as not a fit. "Not a fit" at the top of the list brings them back.`,
    shown: (name: string) => `${name} is back on your list.`,
    removed: "That agent is removed from your Agent Finder.",
    detail: "That detail is removed and stays out.",
    gone: "That agent isn't in your Agent Finder.",
    keyRemoved: "That connection link is removed. Your vendor can't send to it any more.",
    review: "Saved.",
    off: "Agent Finder is off.",
    cant: "Your role can look but not change this.",
  },
  profile: {
    eyebrow: "Agent Finder",
    back: "Back to Agent Finder",
    changed: "What changed",
    newestFirst: "Newest first",
    nothingChanged: "Nothing has changed lately.",
    production: "Production",
    productionNone: "Production shows when your own RETR, MMI or Modex feed sends it.",
    buyer: "Buyer-side deals",
    seller: "Seller-side deals",
    buyerVol: "Buyer volume",
    sellerVol: "Seller volume",
    byType: "Loans by type",
    from: (src: string, date: string) => `From ${src}, ${date}.`,
    closeWith: "Who they close with",
    closeWithNote: "From your own closed loans and your own vendor feed only.",
    withYou: (n: number) => `With you: ${n} ${n === 1 ? "closing" : "closings"}`,
    lastWithYou: (when: string) => `Last one closed ${when} (a client of yours).`,
    partners: "Loan officers their buyers used",
    loans: (n: number) => `${n} ${n === 1 ? "loan" : "loans"}`,
    noPartners: "Your feed hasn't named their loan officers.",
    connection: "Your connection",
    inContacts: "In your Contacts",
    notInContacts: "Not in your Contacts yet",
    sources: "Where we found them",
    contact: "Business contact details",
    contactNote: "Only business details: firm, license, business email and phone. Each says where it came from and when. Texts and calls still go through your contact rules; a business number isn't permission to text.",
    wrong: "Wrong? Remove",
    wrongLabel: (v: string) => `Remove ${v}: it's wrong`,
    fields: { email: "Email", phone: "Phone", firm: "Brokerage", license: "License", city: "Office city" } as Record<string, string>,
    raw: "Other fields your vendor sent",
    rawNote: "Kept as your vendor sent them, for you only. Never shown to anyone else and never sent to AI.",
    remove: "Remove this agent",
    removeTitle: (name: string) => `Remove ${name} from Agent Finder?`,
    removeBody: "They're taken off your Agent Finder and stay off, even when your files name them again. Your Contacts and your loans aren't changed.",
    removeLabel: (name: string) => `Remove ${name} from Agent Finder: opens a preview`,
    vendorNote: "Facts from your vendor feed never go to AI. A note drafted for this agent uses a plain template.",
    stateNote: "Found on a state's public license list. Those facts never go to AI, so a note drafted for this agent uses a plain template. The list has no phone or email: add them yourself once you have them.",
  },
  data: {
    title: "Where the data comes from",
    sub: "Every place Agent Finder gets its facts, what it keeps, and what it never does.",
    sourcesTitle: "Sources",
    status: { on: "On", off: "Off", connect: "Connect", connected: "Connected", coming: "Coming" } as Record<string, string>,
    keeps: "What we keep",
    refresh: "How often",
    cost: "Cost",
    checked: (d: string) => `Checked ${d}`,
    statesTitle: "Your states",
    statesNote: "Agent Finder works in all 50 states and DC. Each state publishes different things, so here's what's used for the states you're licensed in. A state is never left blank: where a source isn't available, the row says what's used instead.",
    noStates: "Your licensed states aren't on your details yet, so every state is listed below.",
    allStates: "Every state and DC",
    cols: { state: "State", list: "Agent license list", lo: "Loan officer list", vendor: "Your vendor feed", own: "Your files", level: "Coverage" },
    level: { good: "Good", partial: "Partial", own: "Own data only" } satisfies Record<Coverage, string>,
    files: {
      title: "Public state files",
      sub: "Each is the state's own free download. Each is off until the owner turns it on, is read no more often than the state updates it, and keeps only facts about the license: never a home address, and no phone or email.",
      read: (d: string) => `Read ${d}`,
      notRead: "Not read yet",
      people: (n: number) => `${n.toLocaleString("en-US")} people on the last read`,
      stated: "What the state says about using it",
      publisher: "Published by",
      format: "File",
      layout: { confirmed: "Its columns were checked against the state's own file.", documented: "Its columns come from the state's published layout and are checked again before it's turned on." },
      lastTry: { failed: "The last try didn't download or couldn't be read, so the last good read is kept.", broken: "The last file had far fewer people than the one before, so it was set aside and the last good read is kept." } as Record<string, string>,
      reserved: "Not read yet: the state publishes it as a PDF, and a reading of it that's right every time comes first.",
      tech: (sw: string, days: number) =>
        `Turn this file on with the environment setting ${sw}="true" and redeploy. The morning run reads it at most every ${days === 1 ? "day" : `${days} days`}, compares it with the last read and adds the changes. The first read only sets the starting point (no changes shown). A file whose columns changed, or that has far fewer people than before, is set aside. Ask counsel about the terms line first.`,
      techTitle: "How to turn it on",
    },
    roster: {
      free: "Free from the state · later",
      purchase: "Sold by the state · later",
      request: "By request · later",
      barred: "Not available in bulk (state law)",
      none: "No list published",
      unknown: "Being checked",
    } satisfies Record<RosterAccess, string>,
    loList: { on: "On", ready: "Ready · off", later: "Later", none: "—" },
    rosterReady: "Ready · off",
    vendor: { on: "Connected", off: "Connect" },
    ownOn: "On",
    waNote: "Washington doesn't allow lists of licensees to be used commercially (RCW 42.56.070(8)), so there it's your own files, your vendor feed and agents who sign up: partial coverage.",
    connectTitle: "Connect your RETR, MMI or Modex",
    connectSub: "If you subscribe to RETR, MMI or Modex, they can send the agents in your lists straight here. Make a connection link, then paste it into your own account. What they send lands in your book only: other loan officers never see it, and it never goes to AI.",
    pick: "Which one do you use?",
    make: "Make my connection link",
    once: "Copy this now; it won't be shown again. Keep it private, like a password.",
    copy: "Copy the link",
    copied: "Copied",
    steps: {
      retr: ["In RETR, open Settings, then Integrations.", "Choose the option to send agents to another system (webhook or Zapier).", "Paste your connection link as the address, and pick agent contacts.", "Send one agent to test. They show on Agent Finder within a minute."],
      mmi: ["In MMI, open your integrations or CRM settings.", "Add a new destination for agent data.", "Paste your connection link as the address.", "Send a test. The agents show on Agent Finder within a minute."],
      modex: ["Ask your Modex representative to push your agent list to another system.", "Give them your connection link as the address.", "Once they send a test, the agents show on Agent Finder."],
    } satisfies Record<VendorId, string[]>,
    links: "Your connection links",
    noLinks: "No connection links yet.",
    lastUsed: (d: string | null) => (d ? `Last used ${d}` : "Not used yet"),
    removeLink: "Remove",
    removeLinkTitle: (label: string) => `Remove your ${label} connection link?`,
    removeLinkBody: "Your vendor can't send to this link any more. Agents it already sent stay until you remove them.",
    assistant: "Only your loan officer can connect a vendor feed.",
    removalTitle: "Agents can ask to be removed",
    removalBody: "Any agent can ask, through a link on our privacy page, to be left out of Agent Finder. Once they do, they're removed for every loan officer and stay out. You can also remove any single detail that's wrong with \"Wrong? Remove\".",
    removalLink: "The agents' removal page",
    reviewTitle: "Removal requests to review",
    reviewNone: "No requests waiting.",
    reviewRow: (state: string, hint: string, when: string) => `${state} license ending ${hint} · asked ${when}`,
    reviewKeep: "Confirm",
    reviewBack: "Not genuine",
    reach: {
      title: "How you can reach them",
      lines: [
        "Texts and calls still go through your contact rules. A business number on a file isn't permission to text.",
        "Emails carry your signature, your company details and an unsubscribe line. Anyone who unsubscribes gets no more email from you.",
        "M8's drafts never offer anything of value for referrals, never mention rates, and never mention an agent's former loan officer.",
      ],
    },
    neverTitle: "What Agent Finder never does",
    never: [
      "Read MLS, association, brokerage, portal or social sites, sign in anywhere as you or anyone else, or use fake accounts.",
      "Keep an agent's home address, family details or anything not about their business.",
      "Show your clients' names or what they paid: on an agent's page a borrower is only \"a client of yours\".",
      "Rank or filter agents by anything about who they are as a person, or by neighborhood.",
      "Share your book, your vendor feed or your notes with other loan officers, or send vendor data to AI.",
      "Send anything on its own. Every note is a draft until you hold to send.",
    ],
  },
  connections: {
    title: "Agent data",
    body: "Your RETR, MMI or Modex account can send its agents to Agent Finder. Make your connection link on Agent Finder's data page and paste it into your vendor account.",
    open: "Set up your agent data",
  },
  remove: {
    title: "Ask to be left out of Agent Finder",
    sub: "Real estate agents: MLO Command Center's Agent Finder helps loan officers find agents to introduce themselves to, using public license records and the loan officers' own files. You can ask to be left out for every loan officer.",
    state: "State of your license",
    pickState: "Pick a state",
    license: "License number",
    email: "Business email",
    emailHint: "We'll send a link to confirm it's you. Your email isn't stored, only a scrambled form of it for matching.",
    submit: "Leave me out",
    done: "Done. You're out of Agent Finder for every loan officer, and you'll stay out.",
    doneEmailed: "We've also sent a link to your email to confirm it was you.",
    doneReview: "We'll check the request.",
    errors: { state: "Pick the state of your license.", license: "Enter your license number.", email: "Enter a valid email address.", busy: "That's a lot of requests from here this hour. Please try again later." },
    confirmTitle: "Confirm your request",
    confirmBody: "Press the button to confirm you asked to be left out of Agent Finder.",
    confirm: "Confirm",
    confirmed: "Confirmed. Thank you.",
    confirmBad: "This link has already been used or isn't valid. If you asked to be left out, you already are.",
    privacy: "Privacy",
    mail: {
      subject: "Confirm: leave me out of Agent Finder",
      text: (link: string) => `You (or someone using this email) asked to be left out of Agent Finder in MLO Command Center.\n\nYou're already left out. To confirm it was you, open this link:\n${link}\n\nIf this wasn't you, you can ignore this email.`,
    },
    privacyLine: "Real estate agents can ask to be left out of Agent Finder here:",
  },
} as const;
