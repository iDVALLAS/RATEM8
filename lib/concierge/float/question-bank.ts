/**
 * lib/concierge/float/question-bank.ts — real phrasings for the floating Concierge, each with where it must go (D100).
 * Pure data. lib/concierge/float/question-bank.test.ts runs every row through the rule-based router on every build;
 * tests/concierge-eval-remote.spec.ts sends a sample to a deployed preview's real AI.
 *
 * `dest` is the exact place (path plus #anchor; the ?focus= part isn't compared) or "unsure": the not-sure path, which
 * shows the closest places instead of guessing. Kinds: plain, typo, synonym, followup (asked after `after`), status
 * ("is my … set?"), ambiguous (must be "unsure", never a wrong page). `admin` rows use the owner's guide.
 *
 * Add a row whenever a question in the owner's "Not quite right" list on /mlo/pilot went somewhere wrong.
 */
export type BankKind = "plain" | "typo" | "synonym" | "followup" | "status" | "ambiguous";
export type BankRow = { q: string; dest: string; kind: BankKind; after?: string; admin?: boolean };

const BOOK = "/mlo/welcome#booking-link";
const APP = "/mlo/welcome#application-link";
const PHONE = "/mlo/welcome#phone";
const DETAILS = "/mlo/welcome#details";
/** D101 */
const MAKE_LIST = "/mlo/contacts#ask-list";
const TEAM_LIST = "/mlo/agents/setup#team-ask";

const rows = (dest: string, kind: BankKind, qs: string[], admin = false): BankRow[] => qs.map((q) => ({ q, dest, kind, ...(admin ? { admin } : {}) }));

export const QUESTION_BANK: BankRow[] = [
  // The owner's question, permanently.
  { q: "How do I add my booking link?", dest: BOOK, kind: "plain" },

  // ---- Your details: booking link, application link, phone, NMLS ----
  ...rows(BOOK, "plain", ["where do I put my calendly", "update my calendar link", "change my booking link", "set my booking link", "where does my booking link go", "Booking link says not set yet, how do I fix it?", "how do clients book time with me", "my scheduling link is wrong"]),
  ...rows(BOOK, "typo", ["where do i put my calendy", "add my calandly link", "set up my bookng link", "change my bookin link", "update my calender link", "my schedualing link"]),
  ...rows(BOOK, "synonym", ["where do I put my cal link", "add my booking page", "change my scheduling page", "set my appointment link", "where's my scheduler link", "put in my acuity link", "add my cal.com link"]),
  ...rows(APP, "plain", ["set my application link", "How do I change my ARIVE portal link?", "where do borrowers upload documents, I want to set the upload link", "add my secure application link", "change my borrower portal", "where does my application link go"]),
  ...rows(APP, "typo", ["set my aplication link", "change my applicaton link", "add my portl link", "update my applcation link"]),
  ...rows(APP, "synonym", ["add my app link", "where do I put my 1003 link", "set my POS link", "change my document upload link", "my loan app link"]),
  ...rows(PHONE, "plain", ["change my phone number", "update my cell number", "my direct line is wrong", "where do I change my office phone", "add my mobile number"]),
  ...rows(PHONE, "typo", ["chnage my phone numbr", "update my phnoe number"]),
  ...rows(DETAILS, "plain", ["My NMLS number is wrong", "where are my details", "my license number is wrong on my NMLS", "check my NMLS ID"]),

  // ---- Settings ----
  ...rows("/mlo/signature", "plain", ["add my photo to my signature", "edit my email signature", "put my logo in my sign-off", "paste my outlook signature", "how do I change my signature", "my signature looks wrong"]),
  ...rows("/mlo/signature", "typo", ["edit my signiture", "add a signatur", "change my sigature", "my emial signature"]),
  ...rows("/mlo/email", "plain", ["connect my outlook", "connect gmail", "send emails from my own address", "connect my email", "hook up my mailbox", "link my microsoft account for email"]),
  ...rows("/mlo/email", "typo", ["conect my outlok", "connect my gmial", "connect my outlock", "hook up my mailbx"]),
  ...rows("/mlo/email", "synonym", ["connect office 365", "connect my o365", "use my hotmail", "connect my m365 email", "connect my exchange account"]),
  ...rows("/mlo/text-setup", "plain", ["turn on texting", "how do I set up texting for my company", "10DLC registration", "register for business texting", "get a texting number", "enable texting"]),
  ...rows("/mlo/text-setup", "typo", ["turn on textng", "set up textin", "register for texitng"]),
  ...rows("/mlo/text-setup", "synonym", ["turn on sms", "set up text messages for my company", "set up SMS", "get A2P approved"]),
  ...rows("/mlo/security#face-id", "plain", ["turn on Face ID", "set up Face ID on my phone", "sign in with Touch ID"]),
  ...rows("/mlo/security#face-id", "synonym", ["use a passkey to sign in", "set up a passkey"]),
  ...rows("/mlo/security#face-id", "typo", ["turn on face id plese"]),
  ...rows("/mlo/security", "plain", ["how do I set up the phone code at sign-in", "forget my remembered devices", "set up an authenticator", "turn on two-factor", "change my sign-in security"]),
  ...rows("/mlo/security", "typo", ["set up an authenticater", "turn on the securty code", "remember this devise"]),
  ...rows("/mlo/security", "synonym", ["turn on 2FA", "set up MFA", "two-step sign in"]),
  ...rows("/mlo/settings#timezone", "plain", ["change my time zone", "I moved, update my time zone", "my times are in the wrong time zone"]),
  ...rows("/mlo/settings#timezone", "typo", ["change my timezone", "update my timezoen"]),
  ...rows("/mlo/settings#alerts", "plain", ["stop the new lead alerts by text", "how do I get new lead alerts by email", "change my notifications", "turn off alerts at night"]),
  ...rows("/mlo/settings#alerts", "typo", ["change my notifcations", "new lead alrets"]),
  ...rows("/mlo/settings", "plain", ["my settings", "open my settings"]),
  ...rows("/mlo/team", "plain", ["invite my assistant", "add a team member", "change someone's role", "invite a teammate", "add my processor"]),
  ...rows("/mlo/team", "typo", ["invte a teammate", "add a teamate"]),
  ...rows("/mlo/export", "plain", ["download everything as a backup", "export my book", "back up my contacts", "download my data as a zip"]),
  ...rows("/mlo/export", "typo", ["exprot my book", "make a bakup of everything"]),
  ...rows("/mlo/connections", "plain", ["How do I connect ARIVE?", "hook up my loan system", "connect Encompass", "connect LendingPad", "how do loans get here", "set up Zapier"]),
  ...rows("/mlo/connections", "typo", ["connect encompas", "connect lendingpd", "set up zappier"]),
  ...rows("/mlo/setup-help", "plain", ["open the setup assistant", "help me set it up", "I need setup help"]),
  ...rows("/mlo/messages", "plain", ["what automatic messages do clients get", "show me the messages clients get", "change the message wording"]),
  ...rows("/mlo/rules", "plain", ["What happens when someone texts STOP?", "what are my quiet hours", "is it legal to text past clients", "RESPA rules", "how do opt-outs work", "my contact rules"]),

  // ---- People ----
  ...rows("/mlo/contacts/import", "plain", ["how do I import contacts", "upload my spreadsheet of past clients", "bring over my contacts from my old CRM", "add my phone contacts", "import a CSV", "bring in my database", "import my past clients"]),
  ...rows("/mlo/contacts/import", "typo", ["how do I imprt contacts", "upload my spredsheet", "inport my clients", "import a spreadshet"]),
  ...rows("/mlo/contacts/import", "synonym", ["upload my excel file of clients", "upload an xlsx of my book", "bring in a vcard"]),
  ...rows("/mlo/contacts/permission", "plain", ["How do I record permission I already have?", "Why can't I text Priya?", "record consent for my past clients", "check do-not-call", "how do I add opt-in", "why can't I call this person"]),
  ...rows("/mlo/contacts/permission", "typo", ["record permision", "record consnt for my clients"]),
  ...rows("/mlo/contacts/cleanup", "plain", ["clean up duplicates", "merge duplicate contacts", "tidy my contacts", "dedupe my book"]),
  ...rows("/mlo/contacts/cleanup", "typo", ["clean up duplicats", "find dupicates"]),
  ...rows("/mlo/contacts", "plain", ["filter my contacts", "search my contacts", "show my saved lists", "tag some people"]),

  // ---- D101: Ask M8 for a list (Contacts), or a list for the team (Set up your team › Lists for your team) ----
  ...rows(MAKE_LIST, "plain", ["make a list of my contacts by tag", "build a list of past clients with ARMs", "make me a list of clients in Bothell who closed before 2022", "I need a list of leads from Zillow who never replied", "pull a list of past clients with an ARM changing in the next 12 months", "a list of past clients who closed in 2021", "can you make a list of everyone who refinanced last year", "create a list of FHA loans closed in 2023"]),
  ...rows(TEAM_LIST, "plain", ["make me a list of agents I closed with", "build a list of agents I closed a loan with in 2024", "make a list of realtors I haven't talked to in 90 days", "create a list for my team of past clients with ARMs", "I need a list of agents for the Partner to work", "give my team a list of leads from Zillow", "get me a list of real estate agents I've worked with"]),
  ...rows(TEAM_LIST, "typo", ["make me a list of realtors I clsoed with", "build a list of agnets I closed loans with"]),
  // D107: the partner portal (Agent M8).
  ...rows("/mlo/partners", "plain", ["invite an agent to my partner portal", "how do I invite my realtors to Agent M8", "which agents joined my portal", "where is Agent M8"]),
  ...rows("/mlo/partners", "typo", ["invite my realtrs to the partner portl", "agent m8 invites"]),
  // D114: how Agent Finder and Agent M8 work together, and partnership health.
  ...rows("/mlo/partners#health", "plain", ["how do Agent Finder and Agent M8 work together", "explain Agent M8 and Agent Finder", "partnership health", "how are my agent partnerships doing", "which of my agent partners went quiet", "where do I see my realtor partnerships"]),
  ...rows("/mlo/partners#health", "typo", ["partnrship health", "how do agent findr and agent m8 work"]),
  ...rows("/mlo/contacts?kind=agent", "plain", ["which agents should I call", "show me my realtors", "the real estate agents I work with", "my realtor list"]),
  ...rows("/mlo/contacts?kind=agent", "typo", ["show my realters", "my realtor lsit"]),
  // D106: Agent Finder and its vendor feed.
  ...rows("/mlo/finder", "plain", ["open agent finder", "find new real estate agents to work with", "which agents moved brokerages", "agents whose loan officer left", "show me top producing realtors"]),
  ...rows("/mlo/finder", "typo", ["open agent findr", "find new realters"]),
  ...rows("/mlo/finder/data#connect", "plain", ["connect my RETR account", "where do I paste my MMI link"]),
  ...rows("/mlo/leads", "plain", ["what does each lead source cost me", "How do I plan my lead budget?", "is Zillow worth it", "add a lead vendor", "my lead scorecard", "set up a web form for leads"]),
  ...rows("/mlo/leads", "typo", ["my lead scorcard", "add a lead vender"]),
  ...rows("/mlo/campaigns", "plain", ["start a drip campaign for new leads", "set up a follow-up sequence", "make a newsletter campaign", "nurture my past clients with a campaign"]),
  ...rows("/mlo/campaigns", "typo", ["start a campain", "make a campaing for leads"]),
  ...rows("/mlo/cards", "plain", ["mail a postcard", "connect Thanks.io", "mail a neighborhood"]),
  // D118: one sentence → a card order (the words ride along as ?ask=).
  ...rows("/mlo/cards#ask", "plain", ["send holiday cards to my past clients", "mail holiday season cards to this real estate agent list", "mail holiday cards to my agents", "send thanksgiving cards to my past clients", "mail new year postcards to my sphere list", "order holiday notecards for all my realtors", "holiday cards for my past clients"]),
  ...rows("/mlo/cards#ask", "typo", ["mail holliday cards to my agent list", "send holiday crads to my past clients"]),
  ...rows("/mlo/cards#ask", "synonym", ["mail season's greetings cards to my realtor partners", "send christmas cards to my clients"]),
  ...rows("/mlo/cards", "typo", ["send postcrds", "send holidy cards"]),
  ...rows("/mlo/videos", "plain", ["record a video message", "send a video to a client", "who watched my video"]),
  ...rows("/mlo/videos", "typo", ["record a vidoe", "send a viedo"]),
  ...rows("/mlo/voicemail", "plain", ["leave a voicemail drop", "record a voicemail", "send voicemails"]),
  ...rows("/mlo/voicemail", "typo", ["leave a voicemial", "record a voicemale"]),
  ...rows("/mlo/templates", "plain", ["open house templates", "show me the templates", "a template for following up", "rebuttals to objections templates"]),
  ...rows("/mlo/templates", "typo", ["open the templtes", "show me templats"]),
  ...rows("/mlo/scripts", "plain", ["help me practice an objection", "what should I say on a call", "give me a call script", "role-play a call"]),
  ...rows("/mlo/scripts", "typo", ["give me a scirpt for calls", "help me practise objections"]),
  ...rows("/mlo/calls", "plain", ["Who should I call first today?", "start a call session", "who should I reach today", "find more business", "drum up business"]),

  // ---- Your day ----
  ...rows("/mlo/inbox", "plain", ["who replied to me", "open my inbox", "answer people who wrote back", "messages waiting for me", "show my conversations"]),
  ...rows("/mlo/inbox", "typo", ["open my inobx", "who repled"]),
  ...rows("/mlo/concierge", "plain", ["where are my drafts", "approve my drafts", "my reminders", "write a check-in to my past clients", "draft anniversary notes", "open the concierge desk"]),
  ...rows("/mlo/concierge", "typo", ["approve my drafs", "my remiders"]),
  ...rows("/mlo/agents", "plain", ["turn on my AI assistants", "what does my AI team do", "approve the playbooks", "make social media posts", "ideas for Instagram posts"]),
  ...rows("/mlo/agents", "typo", ["approve the playbooks plaese", "my ai asistants"]),
  ...rows("/mlo/loa", "plain", ["send escrow the fees on the purchase agreement", "read my title commitment", "what are the conditions on the approval", "when is the closing disclosure due", "upload a lender overlay"]),
  ...rows("/mlo/loa", "typo", ["send escrw the fees", "check the apraisal"]),
  ...rows("/mlo", "plain", ["plan my day", "what are my top three", "take me to the dashboard", "what's my priority", "go to the home screen"]),

  // ---- D102: birthdays (month and day only) ----
  ...rows("/mlo#reach", "plain", ["who has a birthday today", "any birthdays today?", "whose birthday is it today", "birthdays this week", "show me today's birthdays"]),
  ...rows("/mlo#reach", "typo", ["who has a birtday today", "any bithdays today"]),
  ...rows("/mlo/agents/setup#playbooks", "plain", ["send birthday texts", "send birthday emails to my clients", "turn on birthday messages", "approve the birthday playbook", "text my clients happy birthday"]),
  ...rows("/mlo/agents/setup#playbooks", "typo", ["send birtday texts", "aprove the birthday playbok"]),
  ...rows("/mlo/agents/setup#playbooks", "synonym", ["send bday texts", "automatic birthday wishes"]),

  // ---- D103: edit, a new version with M8, brainstorm and preview playbooks ----
  ...rows("/mlo/agents/setup#playbooks", "plain", ["edit my birthday text", "change the wording of my anniversary email", "edit a playbook", "reword the check-in email", "customize my playbooks", "fix the wording on the new lead text"]),
  ...rows("/mlo/agents/setup#playbooks", "plain", ["write a new version of the anniversary email", "give me three versions of my birthday email", "rewrite my check-in email with M8", "a fresh take on the welcome email"]),
  ...rows("/mlo/agents/setup#playbooks", "plain", ["preview a playbook", "preview my birthday text with a real name", "see what a client would get from the anniversary email", "test a playbook before I approve it"]),
  ...rows("/mlo/agents/setup#pb-brainstorm", "plain", ["brainstorm holiday messages", "brainstorm new playbooks", "ideas for new playbooks", "tax season emails for my clients", "brainstorm a thank-you for agents", "new year messages"]),
  ...rows("/mlo/agents/setup#playbooks", "typo", ["edit my birtday text", "preveiw a playbok"]),
  ...rows("/mlo/agents/setup#pb-brainstorm", "typo", ["brainstrom holiday messages"]),

  // ---- Loans and business ----
  ...rows("/mlo/pipeline", "plain", ["show my pipeline", "which loans are stuck", "locks expiring", "closings coming up", "the milestones on my loans"]),
  ...rows("/mlo/pipeline", "typo", ["show my pipline", "my pipeine"]),
  ...rows("/mlo/automations", "plain", ["turn on automations", "automatic loan updates", "set up my automations"]),
  ...rows("/mlo/automations", "typo", ["turn on automatons", "set up automtions"]),
  ...rows("/mlo/refi", "plain", ["which past clients could refinance", "show refi watch", "who's worth a refinance look"]),
  ...rows("/mlo/refi", "typo", ["who could refinanse"]),
  ...rows("/mlo/academy", "plain", ["open training", "the CORE lessons", "show my academy lessons"]),
  ...rows("/mlo/academy", "typo", ["open trainng", "my lesons"]),
  ...rows("/mlo/network", "plain", ["my membership", "recruiting credit", "my production share", "what's my fee"]),
  ...rows("/mlo/network", "typo", ["my membrship", "my membersip"]),
  ...rows("/mlo/expenses", "plain", ["snap a receipt for my expenses", "receipts for my CPA", "track my mileage", "what's my profit", "my taxes"]),
  ...rows("/mlo/expenses", "typo", ["snap a reciept", "add an expence", "track my milage"]),
  ...rows("/mlo/report", "plain", ["my weekly report", "show my numbers"]),
  ...rows("/mlo/report", "typo", ["my weekley report", "my weekly reprot"]),
  ...rows("/mlo/welcome", "plain", ["getting started", "my first day steps", "report a problem"]),

  // ---- Platform pages (owner) ----
  ...rows("/mlo/signups", "plain", ["approve new loan officer sign-ups", "who signed up", "review sign ups"], true),
  ...rows("/mlo/pilot", "plain", ["open the pilot reports", "who has signed in", "problem reports from the pilot"], true),
  ...rows("/mlo/launch", "plain", ["open the launch checklist", "what's left before we go live", "the hosting settings checklist"], true),
  ...rows("/mlo/texting", "plain", ["set up the Twilio messaging service", "connect Twilio", "my messaging service"], true),
  ...rows("/mlo/setup", "plain", ["edit the lender list", "change the rate rule", "the lender playbook"], true),
  ...rows("/mlo/pricing", "plain", ["add today's pricing snapshots", "enter daily pricing", "price the scenarios"], true),
  ...rows("/mlo/voice", "plain", ["change M8's voice", "pick the M8 voice", "how M8 reads replies aloud"], true),
  ...rows("/mlo/training", "plain", ["edit the M8 training", "instructions for the public chat", "train M8"], true),

  // ---- What's set up right now (answered from live facts) ----
  ...rows(BOOK, "status", ["is my booking link set?", "is my calendly set up?", "did I add my booking link?"]),
  ...rows(APP, "status", ["is my application link set?", "have I added my portal link?"]),
  ...rows(PHONE, "status", ["is my phone number set?"]),
  ...rows("/mlo/signature", "status", ["is my signature set up?", "did I add my email signature?"]),
  ...rows("/mlo/email", "status", ["is my email connected?", "is my outlook connected?", "is gmail connected"]),
  ...rows("/mlo/text-setup", "status", ["is texting on?", "is texting turned on for my company?", "is sms set up?"]),
  ...rows("/mlo/security", "status", ["is my phone code on?", "is two-factor turned on?"]),
  ...rows("/mlo/security#face-id", "status", ["is face id set up?"]),
  ...rows("/mlo/contacts/import", "status", ["are my contacts imported?"]),
  ...rows("/mlo/connections", "status", ["is my loan system connected?", "is ARIVE connected?"]),

  // ---- Follow-ups (asked right after `after`, in the same panel) ----
  { q: "and my application link?", after: "How do I add my booking link?", dest: APP, kind: "followup" },
  { q: "what about my phone", after: "How do I add my booking link?", dest: PHONE, kind: "followup" },
  { q: "and the phone?", after: "is my booking link set?", dest: PHONE, kind: "followup" },
  { q: "and my application link?", after: "is my booking link set?", dest: APP, kind: "followup" },
  { q: "and texting?", after: "is my email connected?", dest: "/mlo/text-setup", kind: "followup" },
  { q: "what about email", after: "is texting on?", dest: "/mlo/email", kind: "followup" },
  { q: "and my signature?", after: "connect my outlook", dest: "/mlo/signature", kind: "followup" },
  { q: "also face id", after: "change my time zone", dest: "/mlo/security#face-id", kind: "followup" },
  { q: "how about the alerts", after: "change my time zone", dest: "/mlo/settings#alerts", kind: "followup" },
  { q: "and the time zone?", after: "stop the new lead alerts by text", dest: "/mlo/settings#timezone", kind: "followup" },
  { q: "and booking?", after: "set my application link", dest: BOOK, kind: "followup" },
  { q: "and my calendly", after: "change my phone number", dest: BOOK, kind: "followup" },
  { q: "same for cards", after: "start a drip campaign for new leads", dest: "/mlo/cards", kind: "followup" },
  { q: "and my contacts?", after: "connect my outlook", dest: "/mlo/contacts/import", kind: "followup" },
  { q: "and permission?", after: "how do I import contacts", dest: "/mlo/contacts/permission", kind: "followup" },
  { q: "and arive?", after: "is my email connected?", dest: "/mlo/connections", kind: "followup" },

  // ---- Too vague to place: the not-sure path, never a wrong page ----
  ...rows("unsure", "ambiguous", ["How do I add it?", "how do I set this", "change it", "how do I", "update my stuff", "add", "set up", "my link", "zzqx", "help", "where is it", "it's broken", "fix it", "what about this one", "settings thing"]),
];
