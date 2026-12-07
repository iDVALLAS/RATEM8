/**
 * lib/content/concierge-float.ts — the words of the floating Concierge (D98): the button on every Command Center page,
 * its panel (the page's top job, the four ways in, the ask box), the "point at something" tips and the platform
 * guide's how-tos. Client-safe: no data, no secrets.
 *
 * Birthdays (D102, owner decision 2026-12-02): kept as month and day only. Home leads with today's birthdays ("Draft or
 * send N birthday notes"), and Drum up business counts this week's. The dated reasons after that are home anniversaries,
 * people gone quiet, new leads and replies.
 */
import { AGENTS, type AgentKey } from "@/lib/agents/team";

export type BatchTopic = "anniversary" | "checkin" | "agents" | "birthday";

/** Short marks for each team member's round badge (D100: and the Concierge itself, for how-to answers). */
export const MEMBER_MARK: Record<AgentKey | "concierge", string> = { loa: "LA", chief: "CS", finder: "BF", pipeline: "PL", partner: "PA", coach: "CO", marketing: "MK", business: "BM", compliance: "CP", concierge: "M8" };

const s = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const floatCopy = {
  button: "Concierge",
  buttonLabel: "Open the Concierge: ask anything, or get help on this page",
  title: "Concierge",
  sub: "Knows every part of Command Center",
  close: "Close the Concierge",
  back: "← Back",
  loading: "Looking at your book…",
  working: "Working on it…",
  error: "That didn't work just now. Try again in a moment.",
  signIn: "Sign in with your email to use the Concierge.",
  disclosure: "The Concierge is AI. It drafts and plans; you approve anything that goes to a person. Nothing is sent from here.",
  onPage: (where: string) => `On this page · ${where}`,
  also: "Also waiting",
  drafts: (n: number) => (n ? `Your drafts (${n})` : "Your drafts"),
  draftsNote: "Drafts, reminders and your Concierge settings.",
  where: {
    home: "Home",
    contacts: "Contacts",
    contact: "A contact's page",
    loan: "A loan",
    pipeline: "Pipeline",
    inbox: "Inbox",
    import: "Import",
    leads: "Lead sources",
    concierge: "Concierge desk",
    cleanup: "Clean up",
    calls: "Call session",
    teamsetup: "Set up your team",
  },

  /** The page's top job (lib/concierge/float/pages.ts picks one). */
  suggest: {
    // D102
    birthday: (n: number) => ({ title: `Draft or send ${s(n, "birthday note", "birthday notes")}`, note: `${s(n, "person has", "people have")} a birthday today. Approved birthday playbooks go out on their own through each person's contact rules; Marketing drafts the rest for you to send.`, label: `Draft ${s(n, "birthday note", "birthday notes")}` }),
    anniversary: (n: number) => ({ title: `${s(n, "home anniversary", "home anniversaries")} in the next two weeks`, note: "Marketing can write each one a short note, checked against each person's contact rules. They land in your drafts; you review and send.", label: `Draft ${s(n, "anniversary note", "anniversary notes")}` }),
    checkin: (n: number) => ({ title: `${s(n, "person", "people")} you haven't been in touch with in 90 days`, note: "Marketing can write each one a short check-in, checked against their contact rules. They land in your drafts; you review and send.", label: `Draft ${s(n, "check-in", "check-ins")}` }),
    replies: (n: number) => ({ title: `${s(n, "reply", "replies")} waiting for you`, note: "Your Chief of Staff puts people who wrote to you first. Open a conversation and press Draft a reply for me.", label: "Open the Inbox" }),
    newLeads: (n: number) => ({ title: `${s(n, "new lead", "new leads")} not reached yet`, note: "Your Business Finder says speed matters most in the first hours. The call session takes you through them.", label: "Start a call session" }),
    drafts: (n: number) => ({ title: `${s(n, "draft", "drafts")} waiting for your OK`, note: "Each one is checked against your contact rules again when you approve it.", label: "Review drafts" }),
    empty: { title: "Start with your book", note: "Import your past clients, leads and agents. Then the team finds who to reach each day.", label: "Import contacts" },
    caughtUp: { title: "You're caught up", note: "Nothing dated is waiting. Ask the team for ideas, or tell me what you want done.", label: "Team brainstorm" },
    cleanup: (n: number) => ({ title: `${s(n, "tidy-up", "tidy-ups")} to look at`, note: "Tags and sources written different ways, people listed twice, and more. You approve each one.", label: "Clean up my contacts" }),
    askList: { title: "Find the people you want", note: "Ask M8 for a list in plain words, like \"past clients who closed in 2021\".", label: "Ask M8 for a list" },
    contact: (first: string) => ({ title: `Write to ${first || "this person"}`, note: "Write it with M8 drafts a text or email from a quick pick or a few words, checked first. It fills your own box; you send it.", label: "Write it with M8" }),
    agentContact: (first: string) => ({ title: `A note to ${first || "this agent"}`, note: "Your Partner keeps it useful: help with their buyers' financing, never anything of value for referrals.", label: "Write it with M8" }),
    loan: (who: string) => ({ title: `${who || "This loan"}: ask your LOA`, note: "Your Loan Officer Assistant keeps the deadlines on this file and drafts the emails to escrow and title for you to send.", label: "Open the LOA on this loan" }),
    loaTasks: (n: number) => ({ title: `${s(n, "item", "items")} on your loans need you`, note: "Deadlines, drafts to escrow and title, and conditions, from your Loan Officer Assistant.", label: "See what needs you" }),
    pipeline: { title: "Keep loans moving", note: "Your Pipeline watches each loan's pace, locks and closings. Your LOA works the files.", label: "Open your LOA" },
    inbox: { title: "Answer people who wrote", note: "Open a conversation and press Draft a reply for me. Nothing goes out until you press Send.", label: "Stay on the Inbox" },
    import: { title: "Bring in your contacts", note: "Excel, CSV or phone contacts. I'll go through the four steps with you.", label: "Show me the steps" },
    leads: { title: "Ask about your lead sources", note: "Your Business Manager answers from your own scorecard: what each source costs and what to do next.", label: "Ask your Concierge" },
    other: (label: string, desc: string) => ({ title: label, note: desc, label: "Help me here" }),
    // D101
    teamList: { title: "Make a list for your team", note: "Ask M8 for a list in plain words, like \"agents I closed a loan with in 2024\". Save it and give it to a team member to work.", label: "Ask M8 for a list" },
  },

  tiles: {
    brainstorm: { title: "Team brainstorm", note: "All 9 team members give you one idea each" },
    help: { title: "Help me here", note: "Point at anything, or ask, and I'll walk you through it" },
    import: { title: "Import contacts", note: "I'll take you through it step by step" },
    business: { title: "Drum up business", note: "Who to reach this week, and how" },
  },

  batch: {
    working: "Marketing is writing them…",
    title: "Handed to Marketing",
    titleAgents: "Handed to your Partner",
    wrote: (n: number) => `Wrote ${s(n, "note", "notes")}, each with their first name and nothing about rates.`,
    wroteNone: "Nothing new to write: everyone here already has a draft waiting, or can't be reached.",
    checked: "Checked every note, and each person's contact rules.",
    youLabel: "You",
    you: (texts: number, emails: number) => `${[texts ? s(texts, "is ready as a text", "are ready as texts") : "", emails ? `${s(emails, "is drafted as an email", "are drafted as emails")} because there's no texting permission` : ""].filter(Boolean).join("; ") || "Nothing new to review"}. Nothing has been sent.`,
    skipped: (n: number) => `${s(n, "person was", "people were")} left out:`,
    reasons: {
      permission: (n: number) => `${s(n, "has", "have")} no permission for a text or an email`,
      stopped: (n: number) => `${s(n, "asked", "asked")} to stop`,
      personal: (n: number) => `${s(n, "needs", "need")} a personal reply from you first`,
      waiting: (n: number) => `${s(n, "already has", "already have")} a draft waiting`,
      held: (n: number) => `${s(n, "is", "are")} on hold`,
      other: (n: number) => `${s(n, "couldn't", "couldn't")} be written`,
    },
    over: (n: number) => `${s(n, "more wasn't", "more weren't")} drafted this time (the most at once is 25). Run it again after you've sent these.`,
    agents: "Agents get a plain hello and an offer to help with their buyers' financing. Nothing of value (RESPA).",
    review: "Review and send",
    reviewAssistant: "They're on the Concierge desk of the loan officer you assist, for them to review and send.",
    why: { anniversary: "Home anniversary coming up", checkin: "Not in touch in 90 days", agents: "An agent you've worked with, quiet for 90 days", birthday: "Birthday today" } as Record<BatchTopic, string>,
    emailInstead: "No texting permission on file; email is allowed, so this one is drafted as an email.",
    none: "There's no one to write to for this right now.",
  },

  brainstorm: {
    goalLabel: "Your goal",
    goalDefault: "More closed loans from my own book this month",
    goalFromCoach: (perMonth: number) => `Close ${s(perMonth, "loan", "loans")} this month`,
    goalNote: "Change the goal if you like. Each idea uses your own book and numbers, never a client's name.",
    go: "Ask the team",
    working: "The team is thinking…",
    add: "Add to Today",
    added: "On Today",
    addAll: "Add all to Today",
    addedLine: (n: number, already: number) => (n ? `Added ${s(n, "step", "steps")} to Today on Home.${already ? ` ${s(already, "was", "were")} already there.` : ""}` : already ? "Those are already on Today." : "Nothing to add."),
    reminder: "A reminder, not a step",
    byAi: "Worded by M8 from your numbers; every figure is checked against your book.",
    byRules: (why: string) => `From your team's rules (${why}).`,
    open: "Open",
  },

  help: {
    title: "Show me, or tell me",
    note: "Point at anything on this page and I'll explain it. Or ask below: \"how do I import my past clients\" or \"why can't I text someone\".",
    point: "Point at something",
    asked: "People ask on this page",
    pointBar: "Tap anything outlined and I'll explain it",
    pointDone: "Done",
    noHelp: "There's nothing outlined on this page yet. Ask me below instead.",
    tipClose: "Close",
  },

  import: {
    steps: [
      { title: "Add your files", note: "Excel, CSV or phone contacts, from any CRM. Say what kind of people they are and where they came from." },
      { title: "Check the columns", note: "M8 matches your columns to Command Center's. You look at anything marked \"Check this\"." },
      { title: "Fix and tag", note: "Fix what needs a look, one at a time or all together with M8, and add tags." },
      { title: "Record permission", note: "After a client import, the pop-up asks whether they agreed to be contacted. You decide; nothing is assumed." },
    ],
    start: "Start an import",
    history: "Past imports and undo",
  },

  business: {
    title: "Handed to Business Finder",
    lead: "Business Finder · this week",
    empty: "Nothing to work yet. Import your book and the Business Finder starts looking.",
    items: {
      refi: (n: number) => ({ title: `${s(n, "past client", "past clients")} may be worth a refinance look`, note: "From Refi watch, for your eyes only. Price their real scenario before you say anything about rates." }),
      refiUnpriced: (n: number) => ({ title: `${s(n, "past client has", "past clients have")} a closed loan on file`, note: "Refi watch compares them once today's priced example is in." }),
      anniversary: (n: number) => ({ title: `${s(n, "home anniversary", "home anniversaries")} in the next two weeks`, note: "A short note from you, written by Marketing." }),
      quiet: (n: number) => ({ title: `${s(n, "person", "people")} quiet for 90 days`, note: "A check-in call, or a note written by Marketing." }),
      agents: (n: number) => ({ title: `${s(n, "agent", "agents")} you've worked with, quiet for 90 days`, note: "Your Partner drafts a short, useful check-in. Nothing of value for referrals." }),
      newLeads: (n: number) => ({ title: `${s(n, "new lead", "new leads")} waiting`, note: "Call them while it's fresh." }),
      permission: (n: number) => ({ title: `${s(n, "past client has", "past clients have")} no permission on file`, note: "Call and ask how they'd like to hear from you, then record it." }),
      cleanup: (n: number) => ({ title: `${s(n, "tidy-up", "tidy-ups")} in your contacts`, note: "Cleaner lists find more people." }),
      // D102
      birthdays: (n: number, today: number) => ({ title: `${s(n, "birthday", "birthdays")} this week`, note: `${today ? `${s(today, "is", "are")} today. ` : ""}A short note on the day from Marketing, and a call from you. Approve the birthday playbooks once and they go out on their own.` }),
    },
    actions: { callList: "Start a call list", draft: "Draft them", open: "Open the list", refi: "Open Refi watch", record: "Record permission", cleanup: "Clean up", calls: "Call session", draftToday: "Draft today's", playbooks: "Birthday playbooks" },
  },

  ask: {
    placeholder: "Ask, or tell me what you want done",
    label: "Ask the Concierge",
    send: "Send",
    talk: "Talk",
    stopTalk: (s: number) => `Stop (${s}s)`,
    hearing: "Writing it down…",
    you: "You asked",
    handed: (name: string) => `Handed to ${name}`,
    /** D100: how-to answers about Command Center itself come from the Concierge, not a hand-off. */
    self: "Your Concierge · how to",
    options: "The closest places:",
    open: (label: string) => `Open ${label}`,
    byAi: "Answered by M8 from Command Center's guide and your live setup.",
    byGuide: "From Command Center's guide.",
    nothingSent: "Nothing was sent. The work happens on the page above, where you review it.",
    refusedRate: "I can't talk about rates here. Price the scenario in your pricing engine; Refi watch shows estimates for your eyes only.",
    refusedValue: "I can't help with that: nothing of value for referrals (RESPA). I can help you share something useful with your agents instead.",
    refusedPermission: "I can't help reach people without their permission. Record the permission you already hold on the Permission page.",
    refusedTopic: (t: string) => `I stay away from ${t}. That's a conversation for you to have personally.`,
    refusedOther: (why: string) => `I can't help with that one (it ${why}).`,
    stopped: (first: string) => `${first || "They"} asked to stop, so there's nothing to write. I won't draft anything for them.`,
    personal: (first: string) => `${first || "This person"} needs a personal reply from you. I'll stay out of this one.`,
    empty: "Type a question first.",
    tooMany: "That's a lot of questions in an hour. Take a short break and try again.",
    noMatch: "I'm not sure which you mean. These are the closest; pick one, or ask again with a few more words.",
    /** D100: the one button under an answer says where it goes. */
    fixHere: (place: string) => `Fix it here: ${place}`,
    factWhere: "Here's where, and I can open it for you.",
    /** D100: the server call failed or took too long: the guide's own keyword answer instead of a blank panel. */
    failed: "I couldn't answer just now. Here's what Command Center's guide says:",
    byFact: "From your setup, as it is right now.",
    byOffline: "From Command Center's guide, without the server.",
    notRight: "Not quite right",
    sentMiss: "Thanks. The owner sees the question (with names, numbers and emails masked) so the Concierge learns where it belongs.",
    setupNext: "Still to do on your setup checklist:",
    /** D105: Pilot and the Launch checklist are the owner's; anyone else asking gets this instead of a link. */
    ownerOnly: (label: string) => `Only the owner sees ${label === "Pilot" ? "the Pilot page" : `the ${label}`}. If you need something from it, ask them with Report a problem.`,
    todo: (label: string) => `${label.replace(/\.$/, "")}: not done yet.`,
  },
};

/** Home's list of steps added from a team brainstorm. */
export const HOME_IDEAS = {
  title: (n: number) => `From your team brainstorm (${n})`,
  from: (agent: AgentKey) => AGENTS[agent].name,
  done: "Done",
  doneLabel: (title: string) => `Done: ${title}`,
};

/**
 * "Point at something" (D98): what each outlined part of a page is. Pages put `data-cc-help="<key>"` on their main
 * sections; a key with no entry here is never outlined.
 */
export const HELP_TIPS: Record<string, { title: string; text: string }> = {
  "home.today": { title: "Today", text: "How many people the team says to reach today, your drafts, replies and loans. The call button says how many are ready to call, or what needs fixing first." },
  "home.concierge": { title: "Your Concierge", text: "Drafts it wrote overnight for people on today's list. Each one is checked against the person's contact rules again when you approve it." },
  "home.reach": { title: "Who to reach", text: "Each person's best reason today: a reply waiting, a new lead, a birthday, a home anniversary, a check-in, a loan clock. The pill is the one next step; the send button beside it opens a draft to read, then hold to send." },
  "concierge.drafts": { title: "Drafts for you", text: "Your Concierge's drafts. Tap one to read it, change it, switch to email, ask M8 for another version or skip it; hold the button to send. Review all sends them all after you've read them." },
  "home.steps": { title: "Steps you added", text: "Steps you added to Today from Lead sources or a team brainstorm. Press Done when you've done one." },
  "home.cleanup": { title: "Clean up your contacts", text: "The weekly look at your book: tags written different ways, people listed twice and more. Nothing changes until you approve it." },
  "home.tiles": { title: "Everything in Command Center", text: "Every area, with what's waiting in each. The same list is in the menus at the top." },
  "contacts.kinds": { title: "Clients and agents", text: "Your clients and the real estate agents you work with are kept apart, so messages and rules fit each." },
  "contacts.lists": { title: "Lists", text: "Ready-made lists and the ones you saved. They're live: anyone who fits shows up on their own." },
  "contacts.ask": { title: "Ask M8 for a list", text: "Say who you want in plain words. M8 turns it into filters you can see and change. It never builds a list by who people are." },
  "team.playbooks": { title: "Playbooks", text: "The messages your team may send on its own. Approve the exact words; edit them, write a new version with M8, or preview one with a real name first. New words wait for your approval again." },
  "team.brainstorm": { title: "Brainstorm with M8", text: "Ideas for new playbooks from a theme. Each is checked by Compliance; add the ones you like, then edit and approve them." },
  "team.lists": { title: "Lists for your team", text: "Ask M8 for a list from your own contacts, check the rules, save it, then give it to a team member. They work it each morning; nothing goes out unless its playbook is approved and your contact rules allow it." },
  "contacts.table": { title: "Your people", text: "Each person with what you may do for them. Tick people to tag them, add them to a campaign, check do-not-call or record permission." },
  "contact.actions": { title: "Call, text, email, note", text: "Every call and message goes through your contact rules first: quiet hours, permission and stops." },
  "contact.conversation": { title: "Conversation", text: "Everything with this person, newest first. Write it with M8 drafts a message into the box; you press Send." },
  "contact.tabs": { title: "Their page", text: "Conversation, details, their loan and agent, and permission, one tab each." },
  "contact.permission": { title: "Permission", text: "What they agreed to, how you know, and when. A stop always wins, and is honored right away." },
  "inbox.tabs": { title: "Needs reply, All, Done", text: "Needs reply is everyone whose last message came in. Mark one Done, or snooze it to tomorrow at 9." },
  "inbox.list": { title: "Conversations", text: "Every reply in one place, newest first. A STOP reads \"Said stop\" and nothing more goes to them." },
  "inbox.reply": { title: "Reply", text: "Your reply goes through your contact rules like every message. Draft a reply for me writes one for you to read first." },
  "pipeline.list": { title: "Your loans", text: "Loans from your loan system, each with its journey, clocks and your LOA. Late, lock and closing alerts show on Home." },
  "pipeline.connect": { title: "Your loan system", text: "How loans get here: Zapier for ARIVE, or a key for LendingPad and Encompass, on the Connections page." },
  "import.tabs": { title: "Import or history", text: "Start a new import, or look at past imports. An import can be undone for 30 days." },
  "import.start": { title: "The import", text: "Four steps: add files, check columns, fix and tag, then where they came from. Nothing is imported until you confirm." },
  "leads.ask": { title: "Ask your Concierge", text: "Questions about your lead sources, answered from your own scorecard. Every number is checked against it." },
  "leads.scorecard": { title: "The scorecard", text: "Each source's spend, leads, leads you can call and loans, over 30 days, 90 days or the year." },
  "leads.add": { title: "Add a lead source", text: "Connect a vendor or your web form so each lead arrives with its permission saved." },
  "leads.recent": { title: "Recent leads", text: "The newest leads and where they came from." },
};

/** Suggested questions for each page in Help me here (each a real button that asks). */
export const PAGE_QUESTIONS: Record<string, string[]> = {
  home: ["Who should I call first today?", "How do I import my past clients?", "What does my team do on its own?"],
  contacts: ["How do I make a list of past clients?", "How do I record permission I already have?", "How do I add people to a campaign?"],
  contact: ["Why can't I text this person?", "How do I write them a note?", "How do I add a reminder?"],
  loan: ["What does my LOA do on this loan?", "How do I send escrow the fees?", "Where are this loan's deadlines?"],
  pipeline: ["How do loans get here?", "What does my LOA watch?", "How do I connect ARIVE?"],
  inbox: ["How do I mark a conversation done?", "What happens when someone texts STOP?", "Can M8 draft my reply?"],
  import: ["What files can I import?", "Can I undo an import?", "How is permission recorded?"],
  leads: ["How do I add a lead source?", "What does the scorecard show?", "How do I plan my lead budget?"],
  other: ["What can I do on this page?", "How do I set up texting?", "Who on my team does what?"],
};

/**
 * D100: the guide's answers for settings people ask about by name: where exactly it lives (the #anchor), the
 * button's words, and how to do it.
 */
export const INTENT_COPY: Record<string, { label: string; place?: string; how: string }> = {
  booking: { label: "Your booking link", place: "Your details", how: "On Getting started, under Your details, press Edit beside Booking link (or Add your booking link). Paste your Calendly or other scheduling link (it starts with https://) and press Save. Your messages, client pages and M8 use it right away." },
  application: { label: "Your application link", place: "Your details", how: "On Getting started, under Your details, press Edit beside Application link. Paste your secure borrower portal or document upload link (https://) and press Save. Application texts and document requests point there." },
  phone: { label: "Your phone", place: "Your details", how: "On Getting started, under Your details, press Edit beside Phone, type your direct number and press Save. It's where clients can call you, like the Call button in M8 chat." },
  details: { label: "Your details", place: "Your details", how: "Your booking link, application link and phone are yours to change there with Edit. Your name, NMLS ID, licenses and sponsor come from your NMLS record: if one is wrong, use Report a problem and the owner fixes it." },
  // D101: a list from your own contacts, by asking for it.
  cardask: { label: "Ask M8 to put a mailing together", place: "Ask M8 to put a mailing together", how: "Open it and your words are waiting. Check the occasion, who and the card, then Put it together: M8 builds it from your own contacts with the card library's words and your NMLS sign-off, and Thanks.io prices it. You review it and hold to buy (or, with Full-auto on, it goes inside your limits and you get an email with Stop)." },
  makelist: { label: "Ask M8 for a list", place: "Ask M8 for a list", how: "Open it and your words are waiting in the box at the top of Contacts. Press Ask: M8 turns them into rules you can change (it never sees your contacts), then save the list." },
  pbedit: { label: "Edit a playbook", place: "Playbooks", how: "Open the playbook's card and press Edit. Change the words, use the fields like {first}, then Save: Compliance checks it, and you approve the new wording before your team sends it." },
  pbwrite: { label: "Write a new version with M8", place: "Playbooks", how: "On the playbook's card, press Write a new version with M8. Pick one of the three versions in your voice, change anything, Save, then approve it." },
  pbbrainstorm: { label: "Brainstorm with M8", place: "Brainstorm with M8", how: "Type a theme or tap one (tax season, the holidays, an agent thank-you). Add the ideas you like; each starts unapproved, so edit it, give it a list if it needs one, then approve it." },
  pbpreview: { label: "Preview with a real name", place: "Playbooks", how: "On the playbook's card, press Preview with a real name and pick someone from your book: you see exactly what they'd get and whether their contact rules allow it now. Nothing is sent." },
  // D114: Agent Finder and Agent M8 for loan officers, in plain words.
  agentshowto: { label: "Agent Finder and Agent M8", place: "Partnership health", how: "Agent Finder shows real estate agents worth meeting and how we know (your own closed loans, your own agent data, public state files). Invite to Agent M8 sends your invite. Once an agent joins, they see only the deals a buyer said yes to: milestones, messages with you, letters you approve and marketing you share at a fair split. Partnership health on Agent M8 is yours alone: deals shared, buyers sent with their yes, loans closed together, last contact and portal visits, in name order, never a ranking. Agents never see it, and nothing of value is ever tied to the buyers they send." },
  teamlist: { label: "Lists for your team", place: "Lists for your team", how: "Open it and your words are waiting in the box. Press Ask M8, check the rules, save the list, then give it to a team member to work each morning: drafts for you, or approved playbooks through your contact rules." },
};

/**
 * D100: questions about what's set up right now ("is my booking link set?"), answered from the same facts as the setup
 * checklist and the fix-it statuses. `yes` when it's set, `no` when it isn't (with a Fix it here button).
 */
export const FACT_COPY: Record<string, { yes: string; no: string }> = {
  booking: { yes: "Yes: your booking link is set.", no: "No: your booking link isn't set yet." },
  portal: { yes: "Yes: your application link is set.", no: "No: your application link isn't set yet." },
  phone: { yes: "Yes: your phone is set.", no: "No: your phone isn't set yet." },
  signature: { yes: "Yes: your email signature is set.", no: "No: you haven't added an email signature yet." },
  mailbox: { yes: "Yes: your own email is connected.", no: "No: your own Gmail or Microsoft 365 isn't connected yet." },
  texting: { yes: "Yes: texting is on for your company.", no: "No: texting isn't on for your company yet." },
  mfa: { yes: "Yes: the code from your phone is on.", no: "No: the code from your phone isn't on yet." },
  contacts: { yes: "Yes: your contacts are imported.", no: "No: you haven't imported contacts yet." },
  permission: { yes: "Yes: permission is on file for some of your people.", no: "No: there's no permission on file yet." },
  loan_system: { yes: "Yes: loans are coming in from your loan system.", no: "No: your loan system isn't connected yet." },
  cards: { yes: "Yes: Thanks.io is connected for cards by mail.", no: "No: Thanks.io isn't connected yet." },
  concierge: { yes: "Yes: your Concierge is on.", no: "No: your Concierge isn't on yet, or doesn't know how you sound." },
};

/** Short how-tos the guide answers with (by nav key), besides each page's one-line description. */
export const HOWTO: Record<string, string> = {
  signature: "Open Email signature, paste your signature from Outlook or Gmail (or type it), add your photo or logo, and press Save. It goes under every email you send from here, above the lines the law asks for.",
  security: "Open Sign-in security to turn on a code from your phone, set up Face ID on this device, or forget the devices you told it to remember.",
  mysettings: "Open Your settings to pick your time zone and how you hear about new leads: text, email, both or off, in the hours you choose.",
  team: "Open People & roles to invite a teammate, give them a role, and pick whose book an assistant works in.",
  export: "Open Download everything and press the button: your whole book comes as a zip of spreadsheets, and you get an email that it was made.",
  welcome: "Open Getting started for your first-day steps, your details (with Edit for your links and phone), what's on right now, and Report a problem.",
  expenses: "Open Expenses and say or snap a receipt. Command Center files it, and keeps a tax-ready report for your CPA.",
  videos: "Open Video messages, record or upload up to two minutes, let the words be checked, then send each person their own link.",
  voicemail: "Open Voicemail drops, record your message once in the browser, let the words be checked, then leave it for people through your contact rules.",
  scripts: "Open Call scripts and pick a person: the script is built from their loan and situation, every line checked.",
  academy: "Open Training for the CORE lessons on working with agents, and practice calls with your Coach.",
  pipeline: "Open Pipeline to see each loan from your loan system with its journey, clocks and your LOA.",
  automations: "Open Automations and turn on the loan updates and follow-ups you want; each row has its own switch.",
  messages: "Open Messages clients get to read every automatic message, word for word.",
  agentlist: "Open Agents to see the real estate agents you work with and the agent lists you've imported.",
  import: "Open Import, add your file (Excel, CSV or phone contacts), check the columns, fix what needs a look, then say where they came from. After a client import, the pop-up asks about permission. You can undo an import for 30 days.",
  permission: "Open Permission to record consent you already hold for many people at once, or tick people on Contacts and press Record permission.",
  campaigns: "Open Campaigns, start from a starter, set the steps and waits, then add people from a list, a tag or an import. Every step goes through your contact rules; a reply ends the follow-ups.",
  cards: "Open Cards by mail, connect your own Thanks.io account, pick people and a design. You see the price before anything is sent.",
  textsetup: "Open Texting for your company and fill in the company once. The owner approves the fees; Command Center does the carrier paperwork.",
  email: "Open Email and connect your Gmail or Microsoft 365. Command Center can only send, never read your inbox.",
  connections: "Open Connections and pick your loan system. ARIVE connects through Zapier; LendingPad and Encompass take a key.",
  calls: "Open Call session. It shows the next person, why, and one tap for how it went. Calls are dialed by you.",
  inbox: "Open Inbox. Needs reply is everyone waiting on you. Open one, press Draft a reply for me, read it, then send.",
  cleanup: "Open Clean up. Each group shows what would change; Approve, Review or Skip. A run can be undone for 30 days.",
  leads: "Open Lead sources to see each source's cost and results, add your monthly spend, and ask your Concierge what to do next.",
  agents: "Open AI assistants to turn your team on, pick what they work from and approve the playbooks that may send on their own.",
  loa: "Open Your LOA and drop in the purchase agreement, title commitment or approval. It reads them, keeps the deadlines and drafts the emails for you to send.",
  rules: "Open Contact rules to see the quiet hours, caps, do-not-call and state rules every message passes.",
  setuphelp: "Open Setup assistant. It walks you through texting, email and your loan system one step at a time.",
  refi: "Open Refi watch to see past clients whose loans may be worth a review. Estimates for your eyes only; price their real scenario first.",
  contacts: "Open Contacts. Pick a list or filter, or ask M8 for a list in plain words, then tick people to act on them.",
  agentfinder: "Open Agent Finder to see real estate agents worth meeting and why: their loan partner left, they moved firms, or they're new. Each one says how we know. Not a fit hides one; Invite to Agent M8 sends your invite.",
  partners: "Open Agent M8 to invite an agent, see who joined, and share a deal's updates once the buyer says yes. Partnership health shows you, and only you, what you've done together and who could use a hello.",
  concierge: "Open the Concierge desk to approve or skip drafts, close reminders and change what the Concierge may do.",
};

/** D100: the owner's list of "Not quite right" answers on /mlo/pilot. */
export const MISSES = {
  title: (n: number) => `Concierge answers marked "Not quite right" (${n})`,
  note: "The last 90 days, newest first. Names, phone numbers, emails and anything like an SSN, birth date or account number are masked before they're kept; who asked is never kept. Add the ones that went somewhere wrong to the question bank.",
  none: "None yet.",
  when: "When",
  question: "Question (masked)",
  page: "Asked on",
  went: "Sent them to",
  dest: (d: string) => (d === "unsure" ? "Not sure (closest choices)" : d === "refused" ? "Refused" : d),
  by: { ai: "AI", guide: "rules", fact: "live facts", offline: "the panel's own guide", refused: "refused" },
};
