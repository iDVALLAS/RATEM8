/**
 * lib/content/partner-learn.ts — D112 words: lessons for agents, the loan officer's monthly market note, and the
 * loan officer's check-in reminders. Client-safe. The portal's name comes from partner-portal.ts (one place to rename).
 *
 * Lessons are general financing education (12 CFR 1024.14(g)(1)(vi): normal educational activity), never a thing of
 * value tied to referrals, never a rate, a payment, a dollar figure or a promise about timing. Every string here is
 * swept by lib/partners/d112.test.ts (portalCopyIssue, the M8 guard, fair housing and the check:copy words).
 */
import { PORTAL_NAME } from "./partner-portal";

export type Lesson = {
  id: string;
  title: string;
  minutes: number;
  summary: string;
  sections: { heading: string; body: string }[];
  /** One plain line the agent can pass on to a buyer. */
  tellBuyers: string;
  /** Questions an agent might ask their loan officer about it. */
  askIdeas: string[];
};

export const LESSONS: Lesson[] = [
  {
    id: "pre-approval",
    title: "Pre-qualified, pre-approved, and what a letter means",
    minutes: 3,
    summary: "The difference between an early estimate and a reviewed file, and what a pre-approval letter does and doesn't say.",
    sections: [
      { heading: "Pre-qualified", body: "An early estimate from what the buyer tells the loan officer. Nothing has been checked yet, so it's a starting point, not a decision." },
      { heading: "Pre-approved", body: "The loan officer has reviewed the buyer's income and assets, pulled a credit report and checked the file against a loan program. It's much stronger than a pre-qualification, and it's still not a commitment to lend: the home, the appraisal and underwriting have to check out." },
      { heading: "The letter", body: "A pre-approval letter names a purchase price the file supports and a good-through date. When an offer needs a different price or the date has passed, ask for an updated letter rather than editing one." },
    ],
    tellBuyers: "Before you write offers, get pre-approved, not just pre-qualified, and keep your finances steady until closing.",
    askIdeas: ["What do you review before you issue a pre-approval?", "How do I ask you for an updated letter?"],
  },
  {
    id: "contract-to-closing",
    title: "From contract to closing: the usual steps",
    minutes: 4,
    summary: "What happens on the loan side between a signed contract and the keys, in the order it usually happens.",
    sections: [
      { heading: "Right after the contract", body: "The buyer sends earnest money and the loan officer starts the full application. The Loan Estimate goes out within three business days of the application." },
      { heading: "Orders and review", body: "The lender orders the appraisal and the title work, and underwriting reviews the file. Underwriting usually answers with a list of conditions: items it needs before it signs off." },
      { heading: "Clear to close and closing", body: "Once every condition is met the loan is clear to close. The buyer must receive the Closing Disclosure at least three business days before signing, then the closing office sets the signing, and the loan funds and records." },
    ],
    tellBuyers: "Answer your loan officer's requests quickly and check with them before any big purchase or job change.",
    askIdeas: ["Which step tends to take the longest for your files?", "What can I do on my side to keep a file moving?"],
  },
  {
    id: "clear-to-close",
    title: "What does clear to close mean?",
    minutes: 2,
    summary: "The underwriter's final sign-off, what still happens after it, and what can still change it.",
    sections: [
      { heading: "What it means", body: "Underwriting has signed off on every condition. The loan can go to closing once the timing rules are met." },
      { heading: "What still happens", body: "The final Closing Disclosure goes to the buyer, who must receive it at least three business days before signing. The closing office prepares documents and schedules the signing. Some lenders re-check employment shortly before closing." },
      { heading: "What can still change it", body: "New debt, a job change, a large deposit that isn't explained, or a change to the contract. Any of these can send the file back to underwriting." },
    ],
    tellBuyers: "Clear to close is great news. Keep everything steady (no new accounts, no big purchases) until you have the keys.",
    askIdeas: ["After clear to close, what could still move the signing date?", "When will the closing office reach out to schedule?"],
  },
  {
    id: "appraisal",
    title: "Why the appraisal can take a week",
    minutes: 3,
    summary: "Who orders it, why nobody can pick the appraiser, and what makes some take longer than others.",
    sections: [
      { heading: "Independence", body: "The lender orders the appraisal, usually through an appraisal management company, so the appraiser stays independent. Nobody on the deal may choose the appraiser or press them on value." },
      { heading: "What takes the time", body: "The appraiser fits the visit into their schedule, inspects the home, researches recent comparable sales, writes the report, and the lender reviews it. Busy seasons, rural areas and one-of-a-kind homes often take longer." },
      { heading: "What helps", body: "Easy access to the home on the first try, and a list of improvements the seller made, passed through the usual channel. If the value comes in below the price, the buyer and seller work out the difference; the loan officer can explain the options for a shared buyer." },
    ],
    tellBuyers: "The appraisal protects you too: it checks the home's value against the price you agreed to.",
    askIdeas: ["How long are appraisals taking in our area right now?", "If the appraisal comes in low, what are the usual options?"],
  },
  {
    id: "conditions",
    title: "Conditions: what underwriting asks for and why",
    minutes: 2,
    summary: "Why underwriters ask for more paperwork after a file looks approved, and the requests that come up most.",
    sections: [
      { heading: "Why they ask", body: "Underwriting checks that the file meets the loan program's rules and that nothing has changed since the application. A condition is a specific item it needs to sign off." },
      { heading: "Common ones", body: "An updated pay stub or bank statement, a letter explaining a deposit, homeowners insurance details, association documents, or a repair the appraiser noted." },
      { heading: "What keeps it moving", body: "Complete answers sent quickly. A partial answer often means a second round of questions." },
    ],
    tellBuyers: "When your loan officer asks for a document, send all of it at once, every page.",
    askIdeas: ["Which conditions slow your files down the most?", "Is there anything I should remind the buyer about?"],
  },
  {
    id: "cash-to-close",
    title: "Closing costs and cash to close, in plain words",
    minutes: 3,
    summary: "What the buyer brings to closing, where each part comes from, and why the money has to be documented.",
    sections: [
      { heading: "The parts", body: "Cash to close is the down payment, plus closing costs, plus prepaid items such as insurance and the first property taxes for escrow, minus the earnest money already paid and anything the seller agreed to pay." },
      { heading: "Where it's shown", body: "The Loan Estimate gives the first figures. The Closing Disclosure gives the final ones, at least three business days before signing." },
      { heading: "Documented funds", body: "Lenders need to see where the money comes from. Money a relative gives usually needs a signed letter saying it doesn't have to be paid back, and large deposits need an explanation." },
    ],
    tellBuyers: "Don't move money between accounts or deposit cash without asking your loan officer first.",
    askIdeas: ["What do you need when a relative is helping with the down payment?", "When does the buyer see the final cash to close?"],
  },
  {
    id: "down-payment-help",
    title: "Down payment help and first-time programs",
    minutes: 3,
    summary: "What down payment assistance is, the rules that usually come with it, and why to ask early.",
    sections: [
      { heading: "What it is", body: "Many states, counties and cities run programs that help with the down payment or closing costs. Some are grants, some are second loans that are repaid later or forgiven over time." },
      { heading: "The usual rules", body: "Income and price limits, a homebuyer education class, the home being the buyer's main residence, and a lender approved for that program. Rules and funding change during the year." },
      { heading: "Ask early", body: "Programs can add steps and time. Knowing at the start which ones fit keeps the offer and the timeline realistic." },
    ],
    tellBuyers: "Ask your loan officer which programs you might qualify for before you start writing offers.",
    askIdeas: ["Which programs do you work with in our area?", "How do these programs change the timeline?"],
  },
  {
    id: "wire-fraud",
    title: "Wire fraud: the one rule to repeat",
    minutes: 2,
    summary: "How closing-money scams work and the habit that stops them.",
    sections: [
      { heading: "How it works", body: "Scammers watch for closings and send an email that looks like it's from the title or escrow company, with new wiring instructions." },
      { heading: "The rule", body: "Never wire money based on an email alone. Call the title or escrow company at a number you already know, not one in the email, and confirm the instructions before sending anything." },
      { heading: "If something feels off", body: "Stop, call the title company and the loan officer, and call the bank right away if money was already sent." },
    ],
    tellBuyers: "Before you wire any money, call the title company at a number you already know to confirm the instructions.",
    askIdeas: ["Do you send buyers a wire fraud warning?", "Who should a buyer call if instructions change?"],
  },
];

export const lessonById = (id: string): Lesson | null => LESSONS.find((l) => l.id === id) ?? null;

/** The agent's side: Learn. */
export const PP_LEARN = {
  title: "Learn",
  lede: (lo: string) => `Short lessons on how financing works, and ${lo || "your loan officer"}'s monthly market note. General education only: no rates, and nothing here is tied to sending anyone business.`,
  lessonsHeading: "Lessons",
  minutes: (n: number) => `${n} min read`,
  open: "Read it",
  back: "Learn",
  tellBuyersHeading: "Tell your buyers",
  askHeading: (lo: string) => `Ask ${lo || "your loan officer"}`,
  askNote: (lo: string) => `Your question goes to ${lo || "your loan officer"} in Messages. Leave out a buyer's private details.`,
  askIdeasHeading: "Questions you might ask",
  askLabel: "Your question",
  askGo: "Send my question",
  asked: "Sent. You'll find the answer in Messages.",
  askPrefix: (title: string) => `About the lesson "${title}":`,
  noLesson: "That lesson isn't here.",
  general: "These lessons are general. Each buyer's loan is different; their loan officer can speak to their own file.",
  tile: "Learn",
  tileNote: (lo: string) => `Short lessons on financing, and ${lo || "your loan officer"}'s market note.`,
  noteHeading: (lo: string) => `This month from ${lo || "your loan officer"}`,
  noteNone: (lo: string) => `No market note from ${lo || "your loan officer"} this month yet.`,
  noteFrom: (lo: string, day: string) => `From ${lo || "your loan officer"} · ${day}`,
  earlier: "Earlier notes",
  homeNote: (title: string) => `New market note: ${title}`,
  homeRead: "Read it",
};

/** The loan officer's side: the monthly market note. */
export const PP_NOTES = {
  title: "Market notes",
  sub: "One note a month for the agents in your portal: what you're seeing in your area. You approve every word before they see it.",
  how: [
    "Write it yourself or let M8 draft it from your notes. Nothing goes to an agent until you share it.",
    "Never rates or rate forecasts, no promises, nothing about who a neighborhood is for, and nothing of value tied to referrals.",
    "Sharing shows it in each active agent's Learn page and sends one email a month that it's there. It's never texted.",
  ],
  link: "Market notes",
  linkNote: "One note a month for your agents, approved by you.",
  monthHeading: (month: string) => `This month: ${month}`,
  status: { draft: "Draft · agents don't see it", shared: "Shared", withdrawn: "Taken down · agents don't see it" } as Record<string, string>,
  sharedOn: (day: string, n: number, held: number) => `Shared ${day}. ${n === 1 ? "1 agent was emailed" : `${n} agents were emailed`}${held ? `; the gate held ${held}` : ""}.`,
  none: "No note this month yet. Write one below or let M8 draft it.",
  fArea: "Your area",
  fAreaHint: "A city, neighborhood or county, as you'd say it.",
  fTitle: "Title",
  fBody: "The note",
  fBodyHint: "What you're seeing: new listings, days on market, open house traffic, local events. Plain facts, no rates.",
  defaultTitle: (area: string) => (area ? `This month in ${area}` : "This month in our area"),
  save: "Save",
  saved: "Saved. Agents don't see it until you share it.",
  draftHeading: "Draft it with M8",
  disclosure: "M8 is an AI. It drafts only from your notes below and your area; you read and change every word before anything is shared. Its draft replaces the words in the note.",
  fNotes: "Your notes for M8",
  fNotesHint: "A few lines: numbers you know, what buyers are asking, what's happening locally. M8 uses only figures you give it.",
  draftGo: "Draft it with M8",
  drafted: "M8's draft is in the note. Read it, change anything, then Save or Share.",
  templated: "M8 couldn't draft one just now, so the note starts from your own words. Read it, change anything, then Save or Share.",
  share: "Share with my agents",
  shareSheet: "Share this month's note",
  shareNote: (n: number) => `It shows in ${n === 1 ? "1 active agent's" : `${n} active agents'`} Learn page now. Each gets one email that it's there (once a month, through your sending rules); it's never texted.`,
  shareAgain: "It shows in your agents' Learn page again. They were already emailed this month, so no email goes out.",
  shared: (n: number, held: number) => `Shared. ${n === 1 ? "1 agent was emailed" : `${n} agents were emailed`}${held ? `; the gate held ${held}` : ""}.`,
  noAgents: "No active agents yet. Invite one first; the note waits here.",
  withdraw: "Take it down",
  withdrawWhy: "Agents won't see it any more. You can change it and share it again this month; no second email goes out.",
  withdrawn: "Taken down. Agents don't see it.",
  rulesHeading: "What never goes in a note",
  rules: [
    "Rates, payments or where rates are headed.",
    "Promises about prices, approvals or timing, or any pressure to decide quickly.",
    "Who a home or neighborhood is right for (family status, religion, origin, age or any other protected trait); talk about homes and places.",
    "Anything of value tied to referrals.",
    "A client's name or private details.",
  ],
  earlierHeading: "Earlier notes",
  assistant: "Only the loan officer writes and shares market notes.",
  many: "That's enough M8 drafts for today. Write it yourself, or try again tomorrow.",
  back: PORTAL_NAME,
  invite: "Invite an agent",
  writeHeading: (has: boolean) => (has ? "Change the note" : "Write it"),
  loFallback: "Your loan officer",
  errors: {
    none: "That note isn't here.",
    state: "That can't be done to this note now.",
    shared: "It's shared. Take it down first to change it.",
    area: "Add your area, up to 60 characters.",
    title: "Give it a title, up to 80 characters.",
    body: "Write the note: at least a couple of sentences, up to 1,500 characters.",
    notes: "Give M8 a few lines of notes, up to 1,500 characters.",
    rate: "Market notes never carry rates, payments or where rates are headed. Take that part out.",
    urgency: "It reads as pressure or a promise. Say what you're seeing instead.",
    private: "It carries a Social Security number, birth date or account number. Leave those out.",
    fairHousing: (why: string) => `It touches ${why}. Talk about homes and places, never who they're for.`,
    respa: (why: string) => `It ${why} (RESPA). Take that part out.`,
    advice: (why: string) => `It ${why}. Take that part out.`,
    portalOff: "Agent M8 is off for your account. Turn it on in Your settings first.",
  },
  notice: {
    subject: (lo: string) => `${lo || "Your loan officer"} shared this month's market note`,
    body: (agentFirst: string, lo: string) => `Hi ${agentFirst || "there"},\n\nI shared this month's market note in ${PORTAL_NAME}.\n\n${lo}`,
    after: (link: string) => `Read it: ${link}`,
    logNote: "Market note notice with a portal link",
  },
};

/** The loan officer's side: check-in reminders. */
export const PP_CHECKIN = {
  heading: "Time to check in",
  note: "Active agents you haven't written to in 30 days. A note about their week goes a long way; nothing of value, just staying in touch.",
  quiet: (days: number) => `${days} days since your last message`,
  never: (days: number) => `No message from you yet · joined ${days} days ago`,
  write: (first: string) => `Write to ${first || "them"}`,
  later: "Remind me in 2 weeks",
  snoozed: (day: string) => `We'll remind you again on ${day}.`,
  homeTitle: (n: number) => (n === 1 ? "1 agent to check in with" : `${n} agents to check in with`),
  homeLine: (days: number) => `${days} days since your last message`,
  none: "",
};
