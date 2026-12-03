/**
 * lib/content/partner-portal.ts — every word of the partner portal (D107–D108), the agent's side and the loan
 * officer's. The working name "Agent M8" lives ONLY here (owner 2026-12-02, build prompt §7.1): a rename is this
 * one constant.
 *
 * Rules the words keep (build prompt §2): the portal is free and never tied to sending anyone business; agents
 * inviting agents earns nothing; an agent sees a buyer's loan progress only when that buyer said yes; no rates,
 * no promises, no "guarantee", no scarcity.
 */

export const PORTAL_NAME = "Agent M8";

/** The menu entry and home tile in Command Center (app/mlo/nav.ts). */
export const PORTAL_NAV = {
  label: PORTAL_NAME,
  desc: "Invite the agents you work with to their own portal: shared deals, messages and closings, only with each buyer's yes.",
} as const;

export const portalTitle = (loFirst: string) => (loFirst ? `Your ${PORTAL_NAME} with ${loFirst}` : `Your ${PORTAL_NAME}`);

/** The privacy line (build prompt §4, D107): in the invite email, on the join page and on the portal's Home. */
export const PRIVACY_LINE = "You'll see your shared buyers' loan progress only when they've said yes.";
/** The terms' central line (build prompt §4, D107). */
export const FREE_LINE = "This portal is free and isn't tied to sending anyone business.";
/** The text-updates box at sign-up (build prompt §7.3). Its exact words are stored with the consent. */
export const TEXT_CONSENT = {
  label: "Text me deal updates",
  proof: 'Agent M8 sign-up: ticked "Text me deal updates" (texts about shared buyers\' loan milestones; reply STOP to end them)',
  note: "Texts about your shared buyers' milestones only. Reply STOP any time to end them. Leave it unticked and updates come by email.",
} as const;

/** What the invite email says under the loan officer's own words (fixed; the loan officer can't change it). */
export function inviteAppendix(o: { loName: string; link: string }): string {
  return [
    `What it is: ${PORTAL_NAME}, a portal between you and ${o.loName}. When a buyer you share says yes, you can follow their loan's milestones, see closing dates and message ${o.loName} about the deal.`,
    FREE_LINE,
    PRIVACY_LINE,
    `Join here (this link is yours, works for 14 days and once you've joined it's no longer needed):`,
    o.link,
  ].join("\n\n");
}

export const INVITE = {
  subject: `Join me on ${PORTAL_NAME}`,
  body: (agentFirst: string, loFirst: string) =>
    `Hi ${agentFirst || "there"},\n\nI'm setting up a simple portal for the agents I work with, so you can follow your shared buyers' loans without having to ask me for updates. I'd like you to have it.\n\n${loFirst || "Thanks"}`,
  /** The Write it with M8 ask behind the "Invite" pick (the model never sees the join link). */
  writeAsk: "a short, friendly note inviting this agent to join my partner portal, where they can follow the loan progress of buyers we share once those buyers say yes; no offers",
  writePick: "Invite",
  foot: "Under your words: what Agent M8 is, that it's free and not tied to sending anyone business, the privacy line, their own join link (14 days), then your signature and the footer.",
  holdLabel: "Hold to send the invite",
  sent: (first: string) => `Invite sent to ${first}.`,
  resent: (first: string) => `New invite sent to ${first}. The old link no longer works.`,
  sentMany: (n: number, skipped: number) => `${n} invite${n === 1 ? "" : "s"} sent${skipped ? `; ${skipped} left out (see why below)` : ""}.`,
  appendixHeading: "Added under your words",
  /** What the contact's history keeps instead of the link (the link is a secret). */
  logNote: `[${PORTAL_NAME} invite: what it is, the privacy line and their own join link]`,
} as const;

/** The agent's sign-in emails (from the platform address, under the portal's name). */
export const SIGNIN_EMAIL = {
  from: PORTAL_NAME,
  subject: (code: string) => `${code} is your ${PORTAL_NAME} sign-in code`,
  text: (code: string, link: string) => `Your ${PORTAL_NAME} sign-in code is ${code}\n\nType it on the screen where you asked to sign in.\n\nOr, to sign in on the device you're reading this on, open this link:\n${link}\n\nThe code and the link each work once, for 15 minutes. If you didn't ask to sign in, ignore this email.`,
  welcome: (code: string, link: string) => `Welcome to ${PORTAL_NAME}. Your sign-in code is ${code}\n\nType it on the screen where you joined.\n\nOr open this link on this device:\n${link}\n\nThe code and the link each work once, for 15 minutes.`,
} as const;

export const PORTAL_ERRORS = {
  off: `${PORTAL_NAME} is turned off right now.`,
  loOff: `Your ${PORTAL_NAME} is turned off. Turn it on in Your settings first.`,
  notAgent: "Only agents can be invited. Mark them as an agent on their page first.",
  noEmail: "Add their email address first.",
  noSee: "No such agent in your book.",
  active: "They've already joined.",
  paused: "Their portal is paused. Resume it on the Agent M8 page.",
  tooMany: "Pick 25 agents or fewer at a time.",
  assistantManage: "The loan officer pauses or removes partners.",
} as const;

/** The loan officer's page (/mlo/partners). */
export const PARTNERS_PAGE = {
  title: PORTAL_NAME,
  sub: "The agents you've invited to their own portal. They see a buyer's loan progress only after that buyer says yes, and never anyone else's.",
  how: [
    "Invite an agent from their contact page, from Lists for your team, or from the list below. You see the email before it goes, then hold to send.",
    "Each agent gets their own link for 14 days. Resend makes a new link and the old one stops working.",
    "Agents sign in with a code we email them (no password). Their side is separate from Command Center: they never see your book, your other agents or your other loan officers.",
    "Nothing here is tied to referrals. Agents who invite other agents earn nothing; you approve each one.",
  ],
  statusLabel: { invited: "Invited", active: "Joined", paused: "Paused", removed: "Removed" } as Record<string, string>,
  empty: "No agents invited yet.",
  invitedOn: (d: string) => `Invited ${d}`,
  joinedOn: (d: string) => `Joined ${d}`,
  lastSeen: (d: string | null) => (d ? `Last seen ${d}` : "Not signed in yet"),
  resend: "Resend invite",
  inviteAgain: "Invite again",
  pause: "Pause",
  resume: "Resume",
  remove: "Remove",
  removeHold: "Hold to remove",
  removeWhy: (name: string) => `${name} loses access to this portal (their sign-in stays for any other loan officer they work with). You can invite them again later.`,
  paused: (name: string) => `${name}'s portal is paused.`,
  resumed: (name: string) => `${name}'s portal is back on.`,
  removed: (name: string) => `${name} was removed.`,
  inviteHeading: "Invite agents",
  inviteNote: "Agents in your book with an email address who haven't been invited yet.",
  inviteOne: "Invite",
  inviteMore: "More agents are on Contacts; pick them with Lists for your team to invite several at once.",
  noneToInvite: "Every agent in your book with an email address has been invited.",
  requestsHeading: "Agents asking to join",
  requestsNote: "An agent you work with suggested these people. Nothing is owed for it either way. Approve to add them as an agent and open the invite; Decline to drop it.",
  approve: "Approve and invite",
  decline: "Decline",
  declined: "Declined.",
  offLine: `Your ${PORTAL_NAME} is off: invites can't go out and your agents see "not available". Turn it on in Your settings.`,
  platformOff: `${PORTAL_NAME} is turned off for everyone right now (the owner's switch).`,
  settingsHeading: PORTAL_NAME,
  settingsNote: "Turn your own partner portal off or on. Off: your agents see \"not available\" and no invites go out. Nothing is deleted.",
  settingsOn: "On",
  settingsOff: "Off",
  saved: "Saved.",
  cardTitle: `Invite to ${PORTAL_NAME}`,
  cardNote: "Their own portal for the buyers you share, with each buyer's yes. Free, and not tied to referrals.",
  cardStatus: (s: string) => `${PORTAL_NAME}: ${s}`,
  suggestedBy: (name: string) => `Suggested on ${PORTAL_NAME} by ${name}`,
  listInvite: (n: number) => `Invite ${n === 1 ? "this agent" : `these ${n} agents`} to ${PORTAL_NAME}`,
  // D108: each partner's counts and their page.
  openDeals: (n: number) => `${n} shared deal${n === 1 ? "" : "s"} open`,
  unread: (n: number) => `${n} new message${n === 1 ? "" : "s"}`,
  open: "Open",
  openLabel: (name: string) => `Open ${name}'s deals and messages`,
  back: "Your partners",
  detailSub: (first: string) => `What ${first || "this agent"} sees: only buyers who said yes to updates, milestone names and dates, and your messages. Never amounts, rates, credit, income or documents.`,
  dealsHeading: "Shared deals",
  noDeals: "No shared deals yet. A buyer shows here once they say their agent may be kept updated (on the buyer's contact page, Loan & agent).",
  othersLine: (n: number, first: string) => `${n} more of your buyers ${n === 1 ? "has" : "have"} ${first || "this agent"} as their agent but ${n === 1 ? "hasn't" : "haven't"} said yes to updates. Ask them on their contact page.`,
  generalHeading: "General",
  messageBox: "Your message",
  messagePreview: "Preview and send",
  messageHold: "Hold to send the message",
  messageTitle: (first: string) => `Message ${first || "the agent"}`,
  messageFoot: (first: string) => `${first || "They"} will see it in their portal. We also email them that a message is waiting (through your contact rules, without the words).`,
  messageSent: (first: string) => `Sent. ${first || "They"} will see it in their portal.`,
  messageSentNoEmail: (first: string, why: string) => `Sent. ${first || "They"} will see it next time they sign in (no email notice: ${why})`,
} as const;

/** The agent's side. */
export const PORTAL = {
  notAvailable: { title: `${PORTAL_NAME} isn't available right now`, body: "Please check back later, or reach your loan officer the usual way." },
  signIn: {
    title: "Sign in",
    lede: "We'll email you a 6-digit code. No password.",
    email: "Your email",
    send: "Email me a code",
    again: "Send a new code",
    sentTitle: "Check your email",
    sentLede: "If that email has an Agent M8 account, we sent a 6-digit code. Type it here to sign in on this device.",
    code: "Sign-in code",
    go: "Sign in",
    remember: "Remember this device for 30 days",
    rememberNote: "Leave it unticked on a shared computer. Otherwise you sign in again after 12 hours.",
    linkTitle: "Sign in to Agent M8",
    linkLede: "Tap the button to finish signing in on this device.",
    expired: "That link has expired or was already used. Ask for a new code.",
    out: "You're signed out.",
    tooMany: "Too many tries. Ask for a new code.",
    badCode: "That code doesn't match, or it has expired. Check the newest email, or ask for a new code.",
    mailOff: "Sign-in email isn't set up on this site yet.",
    noPortal: "Agents join from the invite their loan officer emails them.",
  },
  join: {
    title: (lo: string) => `Join ${PORTAL_NAME} with ${lo}`,
    lede: (lo: string) => `${lo} invited you to a portal for the buyers you share.`,
    bad: "This invite link has expired, was replaced by a newer one, or was already used. Ask your loan officer to send a new one.",
    name: "Your name",
    phone: "Mobile phone (optional)",
    state: "License state (optional)",
    license: "License number (optional)",
    brokerage: "Brokerage (optional)",
    agree: "I agree to the terms",
    terms: "Read the terms",
    go: "Join and email me a code",
    already: "You already have an Agent M8 sign-in with this email. Joining adds this loan officer to it.",
    errors: {
      name: "Enter your name.",
      phone: "Enter a 10-digit US phone number, or leave it blank.",
      state: "Pick a state, or leave it blank.",
      license: "A license number is letters, digits and dashes (3 to 20), or leave it blank.",
      agree: "Tick that you agree to the terms.",
      textNoPhone: "Add a mobile number for text updates, or untick the box.",
    },
    textNotMatched: "We couldn't record text updates for that number; updates will come by email. Your loan officer can fix the number.",
  },
  terms: {
    title: `${PORTAL_NAME} terms`,
    lines: [
      FREE_LINE,
      PRIVACY_LINE,
      "You see a shared buyer's milestones, closing dates and messages about their deal only after that buyer has told your loan officer they're OK sharing updates with you. They can change their mind; updates stop when they do.",
      "Loan details you see stay between you, the buyer and your loan officer. Don't post or forward them.",
      "Nothing here pays for referrals. Inviting another agent earns nothing, and the loan officer decides each invite.",
      "No rates or loan terms are shown here. Pricing comes from your loan officer, for the buyer, when they're ready.",
      "Text updates go out only if you ticked the box, and STOP ends them. Emails have an unsubscribe link.",
      "Your loan officer or you can end this portal any time.",
    ],
  },
  tabs: { home: "Home", deals: "Deals", send: "Send a buyer", messages: "Messages", more: "More" },
  home: {
    lede: PRIVACY_LINE,
    loCard: "Your loan officer",
    book: "Book a time",
    dealsHeading: "Shared deals",
    sendHeading: "Send a buyer",
    messagesHeading: "Messages",
    inviteHeading: "Know an agent who'd use this?",
    inviteNote: "Suggest them to your loan officer, who decides whether to invite them. Nothing is earned either way.",
    inviteGo: "Suggest an agent",
    switchLabel: "Loan officer",
    allDeals: "All shared deals",
    closings: "Closings calendar",
  },
  deals: {
    title: "Shared deals",
    lede: "Buyers who said you may be kept updated. Milestones and dates only: no amounts, rates or documents.",
    empty: (lo: string) => `No shared deals yet. A buyer shows here once they tell ${lo || "your loan officer"} you may be kept updated.`,
    others: (n: number, lo: string) => `${n} more of your buyers ${n === 1 ? "is" : "are"} with ${lo || "your loan officer"}; they haven't asked to share updates.`,
    closing: (d: string) => `Closing ${d}`,
    closedOn: (d: string) => `Closed ${d}`,
    timeline: "Milestones",
    message: "Message about this deal",
    unread: (n: number) => `${n} new`,
    calendar: "Closings calendar",
    notYet: "Not yet",
  },
  closings: {
    title: "Closings calendar",
    lede: "Closing dates for your shared buyers. Dates can move; your loan officer confirms them.",
    empty: "No closing dates set yet.",
    feed: "Add to your calendar",
    feedNote: "A private link for your calendar app (Google, Apple, Outlook). Anyone with it sees these closings, so keep it to yourself.",
    copy: "Calendar link",
    renew: "Make a new link",
    renewNote: "The old link stops working.",
    renewed: "New calendar link made. The old one no longer works.",
    eventTitle: (name: string) => `Closing: ${name}`,
    eventNote: (lo: string) => `Shared on ${PORTAL_NAME}. The date can move; ${lo || "your loan officer"} confirms it.`,
    calName: (lo: string) => `${PORTAL_NAME} closings with ${lo || "your loan officer"}`,
  },
  messages: {
    title: "Messages",
    lede: (lo: string) => `Messages with ${lo || "your loan officer"} about your shared deals. Please don't send Social Security numbers, birth dates or account numbers.`,
    general: "General",
    generalNote: "Anything not about one deal.",
    empty: "No messages yet.",
    you: "You",
    box: "Your message",
    send: "Send",
    sent: "Sent.",
    back: "All messages",
    errors: {
      empty: "Write a message first.",
      long: "Keep it under 1,000 characters.",
      sensitive: "Please leave out Social Security numbers, birth dates and account numbers.",
      deal: "That deal isn't shared with you.",
      many: "That's a lot of messages today. Try again tomorrow.",
    },
  },
  m8: {
    title: "Ask M8 about financing in general",
    tile: "Ask M8",
    tileNote: "General questions about how mortgages work: what clear to close means, why appraisals take time. No rates, and nothing about a specific buyer.",
    disclosure: "M8 is an AI assistant, not a person. It explains how mortgage financing works in general. It doesn't see your buyers' files, quote rates or decide anything about a loan; your loan officer does. Don't type a buyer's personal details. Your questions aren't saved.",
    start: "I understand, start",
    box: "Your question",
    ask: "Ask",
    thinking: "M8 is answering…",
    suggest: "Common questions",
    off: "Ask M8 is turned off right now. Your loan officer can answer financing questions in Messages.",
    noAi: "M8 can't answer in its own words right now. Here's the closest general answer we have:",
    noMatch: (lo: string) => `M8 can't answer that one right now. Ask ${lo || "your loan officer"} in Messages.`,
    busy: "Too many questions at once. Wait a minute and try again.",
    refusals: {
      rate: (lo: string) => `I can't quote or compare rates here. Rates depend on each buyer's situation and the day's pricing; ${lo || "your loan officer"} gives the buyer real numbers in writing when they're ready.`,
      buyer: (lo: string) => `I can't look at or discuss a specific buyer here. Message ${lo || "your loan officer"} about the deal, and they'll share what the buyer has said you may know.`,
      promise: (lo: string) => `No one can promise an approval, a closing date or a rate before underwriting is done. ${lo || "Your loan officer"} can tell you where a shared deal stands.`,
      referral: "This portal is free and the same for every agent, whoever sends business to whom. M8 can't discuss paying for referrals or arrangements like that.",
      protected: (lo: string) => `I keep to general financing here. A buyer's family, health, age, religion, background or similar never factor into how they're treated, and questions like that go to ${lo || "your loan officer"} directly.`,
      hardship: (lo: string) => `That sounds like something to talk through with ${lo || "your loan officer"} personally. Send them a message and they'll reach out.`,
      abuse: "Let's keep it to mortgage financing questions.",
    },
    faq: [
      { q: "What does clear to close mean?", a: "Clear to close means underwriting has signed off on every condition and the lender is ready to send final documents to the closing office. Next, the closing office sets the signing. Funding follows after the signed documents go back to the lender." },
      { q: "Why can the appraisal take a week or more?", a: "The appraiser has to schedule a visit, inspect the home, find comparable sales and write the report, and the lender then reviews it. Busy seasons, rural areas and unusual homes take longer. Your loan officer sees when it's ordered and when it comes back." },
      { q: "What's the difference between pre-qualified and pre-approved?", a: "A pre-qualification is usually based on what the buyer says about income and debts. A pre-approval means a loan officer has reviewed the application, credit and documents. Neither is a final approval: underwriting still reviews the home and the file." },
      { q: "What is a conditional approval?", a: "Underwriting has reviewed the file and will sign off once a list of items is met, such as an updated pay stub, a letter explaining a deposit, or the appraisal. The buyer's quick answers keep things moving." },
      { q: "What happens between contract and closing?", a: "In general: the buyer sends earnest money, the loan officer orders disclosures, the appraisal and title, underwriting reviews the file and issues conditions, the buyer clears them, the loan becomes clear to close, and the closing office sets the signing." },
      { q: "What is an appraisal gap?", a: "When the appraisal comes in below the contract price, the loan is based on the lower value. The buyer and seller then work out the difference: renegotiate, the buyer covers it, or a mix. Your loan officer can explain the options for a shared buyer." },
    ],
  },
  coming: {
    deals: { title: "Shared deals", body: "Shared deals show here once a buyer you share says yes to updates." },
    messages: { title: "Messages", body: "Messages with your loan officer about a shared deal show here." },
  },
  invite: {
    title: "Suggest an agent",
    lede: (lo: string) => `${lo} decides whether to invite them. Nothing is earned or owed for suggesting anyone.`,
    name: "Their name",
    email: "Their email",
    brokerage: "Their brokerage (optional)",
    go: "Send to my loan officer",
    sent: (lo: string) => `Sent. ${lo} will decide whether to invite them.`,
    errors: { name: "Enter their name.", email: "Enter their email address.", self: "That's your own email.", many: "You've suggested several people today. Try again tomorrow." },
  },
  more: {
    title: "More",
    m8: "Ask M8 about financing in general",
    closings: "Closings calendar",
    details: "Your details",
    signOut: "Sign out",
    terms: "Terms",
    privacy: "Privacy",
    textOn: "Text updates: on (reply STOP to any text to end them)",
    textOff: "Text updates: off (updates come by email)",
  },
} as const;

/** D108: the milestones an agent sees (build prompt §2.2): names and dates only. */
export const MILESTONE_LABELS = {
  pre_approved: "Pre-approved",
  application: "Application in",
  appraisal_ordered: "Appraisal ordered",
  appraisal_received: "Appraisal received",
  conditional_approval: "Conditional approval",
  clear_to_close: "Clear to close",
  closing_scheduled: "Closing scheduled",
  closed: "Closed",
} as const;

/**
 * D108: the next step in plain words, by the milestone a deal last reached. No typical times (the appraisal's
 * "usually 7–10 days" waits for counsel). Never a promise, a rate or an amount.
 */
export const NEXT_STEP: Record<keyof typeof MILESTONE_LABELS, string> = {
  pre_approved: "Next: an accepted offer, then the application.",
  application: "Next: disclosures, then the appraisal.",
  appraisal_ordered: "Next: the appraisal report, then underwriting.",
  appraisal_received: "Next: underwriting's review.",
  conditional_approval: "Next: the last items for final sign-off.",
  clear_to_close: "Next: the closing office sets the signing.",
  closing_scheduled: "Next: signing, then funding.",
  closed: "Closed. Thanks for working together on this one.",
};

/**
 * D108: the milestone notice to an agent (email). Fixed words, never written by AI; they pass the same checks as a
 * typed email (no dates, no "approved", no amounts). The portal link is added by the server after the checks.
 */
export const NOTICE = {
  subject: (client: string) => `An update on ${client || "your buyer"}'s loan`,
  line: {
    application: "the application is in.",
    appraisal: "the appraisal has been ordered.",
    clear_to_close: "the loan is clear to close. The closing office will set the signing.",
    closed: "it's closed. Thanks for working together on this one.",
  } as Record<string, string>,
  body: (agentFirst: string, client: string, line: string, loFirst: string) => `Hi ${agentFirst || "there"},\n\nAn update on ${client || "your buyer"}'s loan: ${line}\n\nYou can follow it in ${PORTAL_NAME}.\n\n${loFirst}`,
  after: (link: string) => `Open ${PORTAL_NAME}: ${link}`,
  logNote: `[${PORTAL_NAME} link]`,
  why: (label: string) => `${PORTAL_NAME}: ${label}`,
  emailInstead: `${PORTAL_NAME} notices go by email. Send it as an email.`,
};

/** D108: the email that says a portal message is waiting (none of the message's words). */
export const MESSAGE_NOTICE = {
  subject: (loFirst: string) => `${loFirst || "Your loan officer"} sent you a message`,
  body: (agentFirst: string, loFirst: string, about: string | null) => `Hi ${agentFirst || "there"},\n\nI sent you a message${about ? ` about ${about}'s loan` : ""} in ${PORTAL_NAME}.\n\n${loFirst}`,
  /** D112: the text for an agent who ticked "Text me deal updates" (no words of the message, no link). */
  text: (loFirst: string) => `${loFirst || "Your loan officer"} sent you a message in ${PORTAL_NAME}. Sign in to read it.`,
  toLo: {
    subject: (agent: string) => `${agent} sent you a message on ${PORTAL_NAME}`,
    text: (agent: string, link: string) => `${agent} sent you a message on ${PORTAL_NAME}.\n\nRead it: ${link}\n\n(The message itself isn't in this email.)`,
  },
};

/**
 * D109: Send a buyer, the agent's side. The agent's tick is never the buyer's consent: the buyer gets their own link
 * and says yes (or no thanks) themselves. Nothing is paid, owed or earned for sending anyone (RESPA section 8).
 */
export const REFERRAL = {
  title: "Send a buyer",
  lede: (lo: string) => `Connect a buyer with ${lo || "your loan officer"}. They'll get an email from ${lo || "your loan officer"} with their own link to say how they'd like to be reached, or no thanks. Nothing is paid, owed or earned for sending anyone.`,
  homeNote: (lo: string) => `Connect a buyer with ${lo || "your loan officer"}. The buyer says yes or no thanks themselves, on their own link.`,
  first: "Buyer's first name",
  last: "Buyer's last name",
  email: "Buyer's email",
  phone: "Buyer's mobile (optional)",
  phoneNote: "So the loan officer has it. Calls and texts wait for the buyer's own yes on their link.",
  state: "State they're buying in",
  statePick: "Pick a state",
  stateNote: "Their loan officer's calls and texts follow that state's rules and time zone.",
  timeline: "When are they hoping to buy?",
  timelinePick: "Pick one",
  timelines: { three_months: "Within 3 months", six_months: "3 to 6 months", later: "More than 6 months", looking: "Just looking" },
  price: "Price range (optional)",
  priceAny: "Not sure",
  prices: { under_300: "Under $300K", "300_500": "$300K to $500K", "500_750": "$500K to $750K", "750_1m": "$750K to $1M", over_1m: "Over $1M" },
  notes: "Anything that helps (optional)",
  notesNote: "Where they are in their search, the best time to reach them. Please leave out Social Security numbers, birth dates, account numbers, and anything about family, health, age, religion, background or similar.",
  asked: (lo: string) => `My buyer asked me to connect them with ${lo || "my loan officer"}.`,
  askedNote: "This isn't their consent to calls or texts. They give that themselves, on their own link.",
  preview: "Preview what they'll get",
  sheetTitle: "What your buyer gets",
  to: "To",
  from: "From",
  subject: "Subject",
  linkHere: "[their own link]",
  holdLabel: "Hold to send",
  foot: (lo: string) => `${lo || "Your loan officer"} is told right away. Nothing else goes to the buyer unless they say yes, and nothing is paid, owed or earned for sending them.`,
  sent: (first: string, lo: string) => `Sent. ${first} has an email from ${lo || "your loan officer"} with their own link.`,
  sentNoEmail: (first: string, lo: string) => `Sent to ${lo || "your loan officer"}. The email to ${first} couldn't go yet, so ${lo || "your loan officer"} will follow up.`,
  mineHeading: "Buyers you've sent",
  mineEmpty: "None yet.",
  mineNote: "A buyer shows more than \"Sent\" only once they say you may be kept updated.",
  status: {
    sent: (d: string) => `Sent ${d}`,
    yes: "Said yes to hearing from your loan officer",
    talking: "Talking with your loan officer",
    preApproved: "Pre-approved",
    deal: "See the deal",
  },
  errors: {
    first: "Enter the buyer's first name.",
    last: "Enter the buyer's last name.",
    email: "Enter the buyer's email address.",
    phone: "That doesn't look like a US phone number.",
    self: "That's your own email or phone. Enter the buyer's.",
    state: "Pick the state they're buying in.",
    timeline: "Pick when they're hoping to buy.",
    price: "Pick a price range or Not sure.",
    notes: "Keep the note under 500 characters.",
    sensitive: "Please leave Social Security numbers, birth dates and account numbers out of the note.",
    protected: (topic: string) => `The note touches ${topic}. Leave that out: it never factors into a loan.`,
    respa: "The note mentions something of value for sending a buyer. Nothing is paid or owed for referrals; take that out.",
    asked: "Tick the box to say your buyer asked you to connect them.",
    agent: "That email belongs to an agent, not a buyer.",
    waiting: (first: string, d: string) => `You sent ${first} on ${d} and they haven't answered yet. Their link still works.`,
    many: "You've sent several buyers today. Try again tomorrow.",
    off: "Sending buyers isn't available right now.",
  },
} as const;

/**
 * D109: the email the buyer gets, from their loan officer (through the gate: their mailbox, signature and footer). The
 * words pass the same checks as a typed email (no dates, amounts or promises); the link and the line under it are
 * added by the server after the checks.
 */
export const CONNECT_EMAIL = {
  subject: (agent: string) => `${agent || "Your agent"} asked me to reach out`,
  body: (buyerFirst: string, agent: string, loFirst: string) =>
    `Hi ${buyerFirst || "there"},\n\n${agent || "Your real estate agent"} let me know you'd like help with a home loan, so I'm reaching out. Before I call or text, I'd like your OK. Use your link below to tell me how you'd like to hear from me, or to say no thanks.\n\n${loFirst}`,
  after: (link: string, agent: string) => `Your link (yours only, for 30 days):\n${link}\n\nIf you didn't ask ${agent || "your agent"} to connect us, choose No thanks there or ignore this email.`,
  logNote: "[Their own link to say yes or no thanks]",
} as const;

/** D109: the buyer's own page (no sign-in; the signed link is theirs). */
export const CONNECT = {
  title: (lo: string) => `Hear from ${lo || "a loan officer"}?`,
  lede: (agent: string, lo: string) => `${agent || "Your real estate agent"} told ${lo || "us"} you'd like help with a home loan. Choose how you'd like to be reached, or say no thanks. Either is fine.`,
  who: "Your loan officer",
  ways: "How may they reach you?",
  channels: { email: "Email", text: "Text messages", call: "Phone calls" },
  phone: "Mobile number",
  phoneOnFile: (last4: string) => `At the number ending ${last4}.`,
  consent: (lo: string, company: string) =>
    `By ticking Text messages or Phone calls and choosing Yes, I agree that ${lo} and ${company} may contact me about home financing at the number given, including automated texts and calls. Agreeing isn't a condition of getting a loan. Message and data rates may apply. Reply STOP to end texts any time.`,
  share: (agent: string) => `Keep ${agent || "my agent"} updated on my loan's milestones (steps and dates only, never amounts, rates or documents). I can stop this any time.`,
  shared: (agent: string) => `You've already said ${agent || "your agent"} may be kept updated.`,
  yes: "Yes, connect me",
  no: "No thanks",
  thanksYes: (lo: string) => `Thanks. ${lo || "Your loan officer"} will reach out the way you chose.`,
  thanksNo: (lo: string) => `Thanks for letting us know. ${lo || "The loan officer"} won't reach out about this.`,
  answered: "You've already answered. To change anything, reply to the email you got.",
  bad: "This link has expired or was replaced by a newer one. Ask your agent or the loan officer for a new one.",
  foot: "For home buyers",
  errors: {
    none: "Tick at least one way to reach you, or choose No thanks.",
    phone: "Add a mobile number (a US number) for texts or calls.",
  },
  /** Stored with the consent: what the buyer ticked and the exact words beside it. */
  proof: (ways: string, words: string) => `Buyer's own link (sent by their agent through the partner portal): chose ${ways}. "${words}"`,
  shareProof: (agent: string) => `Buyer's own link: ticked "Keep ${agent || "my agent"} updated on my loan's milestones"`,
} as const;

/** D109: buyers from agents, the loan officer's side. */
export const BUYERS = {
  title: (first: string) => `${first}, sent by your agent`,
  homeTitle: (n: number) => `${n} buyer${n === 1 ? "" : "s"} from your agents`,
  homeLine: (agent: string, d: string, state: string) => `Sent by ${agent} · ${d} · ${state}`,
  homeState: { waiting: "waiting for their answer", yes: "said yes", notEmailed: "their email didn't go" },
  open: "Open",
  sentBy: (agent: string, d: string) => `Sent by ${agent} on ${d}.`,
  respa: "Nothing is paid, owed or earned for this buyer, either way.",
  fields: { email: "Email", phone: "Mobile", state: "Buying in", timeline: "Hoping to buy", price: "Price range", notes: "Agent's note", none: "Not given" },
  answer: "The buyer's answer",
  waiting: "Waiting for the buyer. Their link works for 30 days.",
  yes: (ways: string) => `Said yes: ${ways}.`,
  no: "Said no thanks. Nothing more goes to them about this.",
  shares: "They said the agent may be kept updated.",
  noShare: "They haven't said the agent may be kept updated.",
  emailed: "The email with their link went out.",
  notEmailed: (why: string) => `The email with their link didn't go: ${why}`,
  resend: "Send their link again",
  resendBody: (first: string) => `${first} gets the same email again with a new link. The old link stops working.`,
  resendHold: "Hold to send it again",
  resent: (first: string) => `Sent ${first} a new link.`,
  contact: "Their page",
  count: (n: number) => `${n} buyer${n === 1 ? "" : "s"} sent`,
  section: "Buyers this agent sent",
  sectionEmpty: "None yet.",
  back: "All partners",
  details: "What the agent told us",
  toLo: {
    subject: (agent: string) => `${agent} sent you a buyer on ${PORTAL_NAME}`,
    text: (agent: string, buyer: string, link: string) => `${agent} sent you a buyer: ${buyer}. They have an email from you with their own link to say how you may reach them.\n\nOpen: ${link}\n\n(Their details aren't in this email.)`,
  },
  note: (agent: string, d: string) => `Sent by ${agent} on ${PORTAL_NAME}, ${d}.`,
  source: (agent: string) => `Agent: ${agent}`,
} as const;

/**
 * D110: pre-approval letters on request. The agent asks; the loan officer makes the letter from the file, checks the
 * price and the date against what they approved (a check in code, not a note) and holds to send it into the deal's
 * thread. Never issued on its own, never a rate or a loan amount, and nothing about it is tied to referrals.
 */
export const PP_LETTER = {
  // ---- the agent's side ----
  title: "Pre-approval letters",
  lede: (lo: string) => `Ask ${lo || "your loan officer"} for an updated letter for a shared buyer. ${lo || "Your loan officer"} checks it against what they approved and sends it in the deal's messages. Letters are never made on their own.`,
  tile: "Pre-approval letter",
  tileNote: "Ask for an updated letter for a shared buyer.",
  ask: "Ask for a letter",
  deal: "Which buyer?",
  dealPick: "Pick a buyer",
  amount: "Purchase price for the letter",
  amountNote: "Whole dollars, for example 485,000. It can't be more than what the buyer was approved for.",
  address: "Property address (optional)",
  addressNote: "If the offer is on a particular home.",
  send: "Hold to send the ask",
  asked: (lo: string) => `Asked. ${lo || "Your loan officer"} will check it and send the letter in this deal's messages.`,
  none: "None of your shared buyers is buying with a loan in progress right now. Letters are for shared buyers who are purchasing.",
  notShared: (first: string) => `Ask ${first || "your buyer"} to share updates with you first.`,
  notSharedHead: "Buyers you sent who haven't shared updates",
  mine: "Letters for your buyers",
  mineEmpty: "No letters yet.",
  status: {
    waiting: (d: string) => `Asked ${d} · waiting`,
    sent: (d: string, through: string) => `Sent ${d} · good through ${through}`,
    closed: (d: string) => `Answered ${d} in messages`,
  },
  download: "Open the letter (PDF)",
  dealLink: "Ask for a letter",
  // The fixed words of the agent's ask and the loan officer's reply, posted in the deal's thread.
  askMessage: (price: string, address: string | null) => `Can I get an updated pre-approval letter at ${price}${address ? ` for ${address}` : ""}?`,
  sentMessage: (name: string) => `The pre-approval letter for ${name} is ready. Open it below.`,
  closedMessage: (name: string) => `About the letter for ${name}: I'll follow up with you directly.`,
  messageLink: "Open the letter (PDF)",
  messageAsk: "Letter asked for",
  errors: {
    deal: "Pick a shared buyer.",
    share: "Ask your buyer to share updates with you first.",
    purchase: "Letters are for buyers who are purchasing, with a loan in progress.",
    amount: "Enter a purchase price in whole dollars, from $10,000 up.",
    address: "Keep the address to the street, city, state and ZIP (under 120 characters).",
    waiting: "You've already asked for a letter for this buyer. It's waiting for your loan officer.",
    many: "You've asked for several letters today. Try again tomorrow.",
    off: "Letters aren't available right now.",
  },
  toLo: {
    subject: (agent: string) => `${agent} asked for a pre-approval letter on ${PORTAL_NAME}`,
    text: (agent: string, buyer: string, link: string) => `${agent} asked for an updated pre-approval letter for ${buyer}. Nothing goes out until you make it and hold to send.\n\nOpen: ${link}`,
  },

  // ---- the loan officer's side ----
  page: (name: string) => `Letter for ${name}`,
  askedBy: (agent: string, d: string) => `${agent} asked on ${d}.`,
  askedFor: (price: string, address: string | null) => `They asked for ${price}${address ? ` for ${address}` : ""}.`,
  respa: "Letters are part of serving the buyer. Nothing is paid, owed or earned for them.",
  homeTitle: (n: number) => `${n} letter${n === 1 ? "" : "s"} agents asked for`,
  homeLine: (agent: string, buyer: string, d: string) => `${agent} · for ${buyer} · ${d}`,
  make: "Make the letter",
  openRequest: "Open the letter request",
  assistant: "Only the loan officer can record an approval and send a letter.",
  sentLine: (d: string, price: string, through: string) => `Sent ${d}: up to ${price}, good through ${through}.`,
  pdfLink: "Open the PDF",
  backTo: (agent: string) => `← ${agent}`,
  onFile: "What you approved",
  onFileNote: "From your loan system. A letter can never say a higher price or a later date than this.",
  onFileNone: "Nothing on file yet. Enter what you approved before you can make a letter.",
  onFileLine: (price: string, through: string) => `Up to ${price} · good through ${through}.`,
  maxPrice: "Approved purchase price, up to",
  goodThrough: "Approval good through",
  reviewed: "I reviewed this buyer's credit, income and assets in my loan system and approved them up to this price.",
  saveOnFile: "Save what I approved",
  onFileSaved: "Saved.",
  letterHead: "The letter",
  letterNote: "Made from the file on your letterhead. Change the price, the date or the address, then update the preview.",
  amount2: "Purchase price on the letter",
  through2: "Good through",
  address2: "Property address (optional)",
  update: "Update the preview",
  over: (asked: string, max: string) => `They asked for ${asked}. You approved up to ${max}, so the letter can say ${max} at most.`,
  preview: "Preview and send",
  sheet: "Send the letter",
  sheetNote: (agent: string) => `It goes into this deal's messages for ${agent}, as a PDF. ${agent} gets an email that a message is waiting (no words or amounts in it).`,
  hold: "Hold to send the letter",
  sent: (agent: string) => `Sent to ${agent} in the deal's messages.`,
  close: "Answer without a letter",
  closeNote: (agent: string) => `${agent} sees "I'll follow up with you directly" in the deal's messages. Then call or message them.`,
  closeHold: "Hold to answer",
  closedDone: "Answered without a letter.",
  history: "Letters sent for this buyer",
  historyEmpty: "None yet.",
  historyLine: (d: string, price: string, through: string, by: string) => `${d} · ${price} · good through ${through} · by ${by}`,
  loStatus: { waiting: "Waiting for you", sent: "Sent", closed: "Answered without a letter" },
  lo: {
    errors: {
      none: "No such letter request in your book.",
      share: "The buyer no longer shares updates with this agent, so nothing can go to them.",
      purchase: "Letters are only for a purchase loan in progress.",
      onFile: "Enter what you approved first.",
      reviewed: "Tick the box to say you reviewed and approved this in your loan system.",
      maxPrice: "Enter the approved purchase price in whole dollars, from $10,000 up.",
      date: "Pick a date from today up to a year from now.",
      amount: "Enter the letter's purchase price in whole dollars, from $10,000 up.",
      overMax: (max: string) => `That's more than you approved (${max}). The letter can say ${max} at most.`,
      lateDate: (through: string) => `Your approval is good through ${through}. The letter can't say a later date.`,
      pastDate: "The date has passed. Pick today or later.",
      address: "Keep the address to the street, city, state and ZIP (under 120 characters).",
      answered: "This one has already been answered.",
      many: "Up to 60 forms on one loan. Remove one first.",
      file: "The letter couldn't be made from the file.",
    },
  },
  /** The letter itself (a PDF on the loan officer's letterhead). Fixed words: no rate, no loan amount, no terms. */
  pdf: {
    title: "Pre-approval letter",
    body: (x: { date: string; buyers: string; plural: boolean; address: string | null; price: string; through: string }) =>
      [
        x.date,
        "",
        "To whom it may concern:",
        "",
        `${x.buyers} ${x.plural ? "are" : "is"} pre-approved for a mortgage loan to purchase ${x.address ? `the home at ${x.address}` : "a home"} at a purchase price of up to ${x.price}.`,
        "",
        "This pre-approval is based on a review of the application, credit report, and income and asset documents provided. It is good through " + x.through + ".",
        "",
        "Final loan approval is subject to an acceptable appraisal, a satisfactory title report, no material change in the buyer's credit, income or assets before closing, and the lender's final underwriting review. This letter is not a commitment to lend.",
      ].join("\n"),
  },
} as const;

/**
 * D111: co-marketing, done fairly (build prompt §4 D111, owner decision §7.4). A loan officer and an agent plan a piece
 * together; each side pays its fair share by how much of the piece is theirs (50/50 by default, editable with a reason),
 * never by how many buyers or loans it brings. The agent agrees to the exact terms; the loan officer's share lands in
 * their Expenses as a draft. Nothing of value goes to the agent beyond their fair share.
 */
export const PP_MARKETING = {
  title: "Co-marketing",
  rule: "Each side pays its fair share of a shared piece, by how much of it is theirs: 50/50 unless one side's part is bigger. The split never depends on how many buyers or loans it brings in, and nobody pays the other side's share.",
  ideasHeading: "Ideas",
  ideasNote: "Pieces you can plan together. Each one splits the cost by each side's part of it.",
  kinds: {
    open_house: { label: "Co-hosted open house", what: "The agent hosts the home; the loan officer answers financing questions at a table. One flyer for the day." },
    class: { label: "First-time buyer class", what: "An evening class on how buying works: the agent covers the home search and offers, the loan officer covers financing basics. No rates." },
    mailer: { label: "Neighborhood mailer", what: "One postcard for a neighborhood, each side on its own half. Aimed by place only." },
    social_post: { label: "Joint social post", what: "One post you both share, with both names and licenses." },
    email: { label: "Joint listing or market email", what: "One email each of you sends to your own list of people who said yes to your emails." },
    event: { label: "Community event table", what: "A shared table at a local event, with a banner that carries both names." },
  } as Record<string, { label: string; what: string }>,
  /** What a plan starts with (the loan officer changes any of it): label, cents, whose. */
  starts: {
    open_house: [["Flyer printing", 8000, "shared"], ["Refreshments for visitors", 6000, "shared"], ["My own handouts", 2000, "lo"]],
    class: [["Room for the evening", 15000, "shared"], ["Printed handouts", 4000, "shared"]],
    mailer: [["Postcard printing", 18000, "shared"], ["Postage", 22000, "shared"]],
    social_post: [["Paid boost for the post", 5000, "shared"]],
    email: [],
    event: [["Table fee", 20000, "shared"], ["Banner with both names", 9000, "shared"]],
  } as Record<string, [string, number, "shared" | "lo" | "agent"][]>,
  agentOnlyNote: "The listing's own marketing (yard signs, listing photos, staging, the agent's ads, software or dues) is the agent's alone. Mark those lines as theirs.",
  whose: { shared: "Shared", lo: "Only mine", agent: "Only the agent's" } as Record<string, string>,
  whoseAgentView: { shared: "Shared", lo: "Loan officer's own", agent: "Yours" } as Record<string, string>,
  paidBy: {
    each: "Each side pays its own share directly",
    lo_first: "I pay the vendor; the agent pays me back their share",
    agent_first: "The agent pays the vendor; I pay them back my share",
  } as Record<string, string>,
  paidByAgentView: {
    each: "Each side pays its own share directly",
    lo_first: "Your loan officer pays the vendor; you pay them back your share",
    agent_first: "You pay the vendor; your loan officer pays you back their share",
  } as Record<string, string>,
  status: { draft: "Draft", proposed: "Waiting for the agent", agreed: "Agreed", declined: "Not this one", cancelled: "Cancelled", done: "Done" } as Record<string, string>,
  statusAgentView: { draft: "Draft", proposed: "Waiting for you", agreed: "Agreed", declined: "You said not this one", cancelled: "Cancelled", done: "Done" } as Record<string, string>,

  // ---- the loan officer's side ----
  sectionNote: (first: string) => `Plan a piece with ${first || "this agent"}. Each side pays its fair share by its part of the piece; ${first ? `${first} agrees` : "they agree"} to the exact terms before anything is printed or posted.`,
  plan: "Plan it",
  planned: "Plans",
  none: "No plans yet.",
  open: "Open",
  back: (agent: string) => `← ${agent}`,
  with: (agent: string) => `With ${agent}`,
  detailsHeading: "The piece",
  fTitle: "Name it",
  fDate: "Date (optional)",
  fTime: "Time (optional)",
  fPlace: "Address or area",
  fPlaceNote: "The listing's address, or the area it's for (a city or ZIP).",
  fAudience: "Who it's for (optional)",
  fAudienceNote: "By place and interest in homes only, for example \"homeowners in 98052\". Never by age, family, religion, origin or any other trait.",
  costsHeading: "Costs",
  costsNote: "Each line and whose it is. Shared lines are split by the fair share below. Leave a line blank to drop it.",
  fLabel: "What it is",
  fAmount: "Amount ($)",
  fWhose: "Whose",
  splitHeading: "The fair share",
  fPct: "Your share of the shared lines (%)",
  fPctNote: "Your part of the piece: your space on the flyer or card, or your use of the room or table. 50% when it's even.",
  fBasis: "Why this split is fair (needed when it isn't 50/50)",
  fBasisNote: "Describe each side's part of the piece itself, for example \"my side of the card is one third of it\". Never buyers, loans or business it brings.",
  fPaidBy: "Who pays the vendor",
  basisShown: "Why this split is fair",
  splitLo: (pct: number) => `You ${pct}% · the agent ${100 - pct}% of the shared lines`,
  splitAgent: (pct: number) => `You ${100 - pct}% · your loan officer ${pct}% of the shared lines`,
  bySystem: "Command Center",
  wordsHeading: "The words",
  wordsNote: "Made from your templates. Use {address}, {date}, {time}, {area}, {agentName} and {myName}. Both names and licenses, the company's NMLS and Equal Housing Opportunity go under it.",
  save: "Save",
  saved: "Saved.",
  savedReset: "Saved. The agent will need to agree to the new terms.",
  totals: (total: string, lo: string, agent: string) => `Total ${total} · your share ${lo} · the agent's share ${agent}`,
  totalsAgentView: (total: string, mine: string, theirs: string) => `Total ${total} · your share ${mine} · your loan officer's share ${theirs}`,
  noCost: "No cost: nothing to split.",
  ready: "Ready to send.",
  issue: (why: string) => `Not ready to send: ${why}`,
  propose: (first: string) => `Send to ${first || "the agent"} to agree`,
  proposeSheet: "What they'll see",
  proposeNote: (first: string) => `${first || "They"} see the piece, the costs, each side's share and why, then agree or say not this one. They get an email that a plan is waiting, without the numbers.`,
  proposed: "Sent to the agent to agree.",
  proposedNoEmail: (why: string) => `Sent. They'll see it next time they sign in (no email: ${why}).`,
  cancel: "Cancel this plan",
  cancelWhy: "The plan stays in the record as cancelled. If your share is still a draft in Expenses, it's taken out.",
  cancelled: "Cancelled.",
  done: "Mark it done",
  doneSaved: "Marked done.",
  settleAgent: "The agent paid me back their share",
  settleMine: "I paid the agent back my share",
  settled: (d: string) => `Paid back ${d}.`,
  settledSaved: "Recorded.",
  owes: (who: string, amount: string) => `${who} owes you ${amount}, their share.`,
  owesYou: (agent: string, amount: string) => `You owe ${agent} ${amount}, your share.`,
  expense: "Your share in Expenses",
  expenseLine: (amount: string) => `Your share, ${amount}, is a draft in Expenses. Confirm it there once you've paid.`,
  expenseNone: "Your share is $0, so nothing goes to Expenses.",
  expenseOpen: "Open Expenses",
  expenseVendor: (agent: string) => `Co-marketing with ${agent}`.slice(0, 80),
  expensePurpose: (title: string, pct: number) => `${PORTAL_NAME} co-marketing: ${title}. Your fair share, ${pct}% of the shared costs plus your own lines.`.slice(0, 200),
  print: "Print or copy the piece",
  printNote: "Both sides use the same words.",
  printBack: "← The plan",
  record: "The agreement",
  recordNote: "Who pays what, why, and who agreed when.",
  termsId: (h: string) => `Terms fingerprint ${h}`,
  log: {
    created: "Plan started",
    saved: "Plan changed",
    proposed: "Sent to the agent to agree",
    agreed: "The agent agreed to these terms",
    declined: "The agent said not this one",
    reset: "Changed after it was sent; needs the agent's yes again",
    cancelled: "Cancelled",
    done: "Marked done",
    settled: "Paid back the other side's share",
    expense: "The loan officer's share added to Expenses as a draft",
  } as Record<string, string>,
  assistant: "Only the loan officer plans and sends co-marketing.",

  // ---- the agent's side ----
  agentLede: (lo: string) => `Pieces you plan with ${lo || "your loan officer"}. Each side pays its fair share by its part of the piece, and you agree to the exact terms first.`,
  agentNone: "No plans yet. Suggest one below, or ask in Messages.",
  agentPlans: "Your plans",
  suggest: (lo: string) => `Suggest it to ${lo || "your loan officer"}`,
  suggestMessage: (label: string) => `I'd like to plan a ${label.toLowerCase()} together. Can we talk about it?`,
  suggested: "Sent in Messages.",
  agree: "Agree to this plan",
  agreeSheet: "Agree to these terms",
  agreeNote: "You agree to pay your share as shown, and your loan officer pays theirs. Nothing is printed or posted before this. If anything changes later, you'll be asked again.",
  agreed: "Agreed. Your loan officer has been told.",
  decline: "Not this one",
  declineNote: "Your loan officer is told. To change something instead, ask in Messages.",
  declined: "Done. Your loan officer has been told.",
  question: "Ask about it in Messages",
  marketingNote: "Plan pieces together, each side paying its fair share.",
  errors: {
    none: "No such plan.",
    state: "This plan can't be changed now.",
    changed: "The plan changed while you were reading it. Open it again.",
    many: "That's a lot of plans today. Try again tomorrow.",
    title: "Give it a short name (under 80 characters).",
    date: "Pick a real date, or leave it blank.",
    time: "Keep the time short, like 1 to 3 PM.",
    place: "Keep the address or area under 120 characters.",
    line: "Each line needs a short description and an amount from $0.01 to $50,000.",
    lines: "Up to 8 cost lines.",
    pct: "Pick a whole-number share from 0 to 100.",
    basisNeeded: "A split that isn't 50/50 needs a short note on why it's each side's fair share of the piece.",
    allOne: "A shared line is split between you. If a line is only yours or only theirs, mark it that way.",
    agentOnly: (label: string) => `"${label}" is the listing's or the agent's own marketing. Only the agent pays for it (RESPA section 8).`,
    value: (label: string) => `"${label}" reads as something of value for the agent. Co-marketing covers the shared piece only (RESPA section 8).`,
    byBusiness: "The split follows each side's part of the piece, never how many buyers, loans or referrals it brings: paying for referrals is never allowed (RESPA section 8).",
    words: (why: string) => `The words can't be used: ${why}.`,
    field: (field: string, why: string) => `${field}: ${why}.`,
    audience: "Aim it by place and interest in homes only, never by who people are (fair housing).",
    paidBy: "Pick who pays the vendor.",
    kind: "Pick a kind of piece.",
    wordsLong: "Keep the words under 1,500 characters.",
  },
  notice: {
    subject: "A co-marketing plan is waiting for you",
    body: (first: string) => `Hi ${first || "there"},\n\nI sent you a co-marketing plan: the piece, the costs and each side's share. Have a look and agree, or tell me what to change.`,
    after: (link: string) => `Open it on ${PORTAL_NAME}: ${link}`,
    logNote: `${PORTAL_NAME} co-marketing plan (link added after the checks)`,
    toLo: {
      subject: (agent: string, agreed: boolean) => `${agent} ${agreed ? "agreed to" : "passed on"} a co-marketing plan`,
      text: (agent: string, title: string, agreed: boolean, link: string) => `${agent} ${agreed ? "agreed to" : "said not this one to"} "${title}" on ${PORTAL_NAME}.${agreed ? " Your share is a draft in Expenses to confirm once you've paid." : ""}\n\nOpen: ${link}`,
    },
  },
  signLo: "Loan officer",
  signAgent: "Real estate agent",
  ehoLabel: "Equal Housing Opportunity",
} as const;

/** D111: the words each kind starts from (the D38 open house kit where it has one; these otherwise). Checked like any template. */
export const PIECE_WORDS: Record<string, string> = {
  class: "HOME BUYING 101\n{date}, {time}\n{address}\n\nHow buying a home works, start to finish: finding the home and making an offer with {agentName}, and how financing works with {myName}. Bring your questions.",
  mailer: "Thinking about your home in {area}?\n\n{agentName} can tell you what homes near you are selling for, and {myName} can walk you through financing options. Reach out to either of us any time.",
  email: "Here's a quick look at {address} in {area}, from {agentName} and {myName}. If you'd like to see it or talk through financing, reply and we'll help.",
  event: "Stop by our table at {address}\n{date}, {time}\n\n{agentName} and {myName} will be there to answer questions about buying and financing a home.",
};

/**
 * D113: partnership health, the loan officer's own planning view (/mlo/partners#health, each partner's #health, the
 * morning email and Agent Finder's "Your connection"). Agents never see any of it, and nothing an agent gets depends on
 * it: no score, rank, tier or perk, in alphabetical order (RESPA section 8). Counts and names only in the email.
 */
export const PP_HEALTH = {
  heading: "Partnership health",
  note: "Your own planning view, in alphabetical order. Agents never see it, and nothing an agent gets from you or from Agent M8 depends on it.",
  info: "It shows the deals shared with each agent, the buyers they sent and how many of those buyers said yes themselves, the loans you closed together (from your own loans), your last contact and their last sign-in. It isn't a score or a ranking, and it never decides what an agent gets: treating agents differently for sending business would be paying for referrals (RESPA section 8).",
  infoLabel: "About partnership health",
  allClear: "Nothing needs you here today.",
  needsHeading: "Needs you",
  need: {
    notSignedIn: "Haven't signed in for 30 days",
    unread: "Their messages unread for over a day",
    waiting: "Waiting on an answer from you",
    settle: "Co-marketing shares to settle",
    moved: "Changed brokerage (Agent Finder)",
    quiet: "Gone quiet (Agent Finder)",
  },
  needAnchor: { notSignedIn: "general", unread: "general", waiting: "deals", settle: "marketing", moved: "health", quiet: "health" },
  eachHeading: "Each partner",
  eachNote: "In alphabetical order. Open a partner for their deals, buyers, marketing and messages.",
  noPartners: "Once agents join, each one shows here with what you have done together.",
  facts: {
    shared: "Deals shared now",
    buyers: "Buyers they sent",
    buyersLine: (sent: number, yes: number) => (sent ? `${sent} sent · ${yes} said yes themselves` : "None yet"),
    closed: "Loans you closed together",
    closedLine: (n: number) => (n ? String(n) : "None yet"),
    lastContact: "Your last contact",
    lastSeen: "Their last sign-in",
    never: "None yet",
    notSignedIn: "Not signed in yet",
    finder: "Agent Finder",
    openFinder: "Open in Agent Finder",
  },
  portalFirm: (firm: string) => `Gave ${firm} as their brokerage on ${PORTAL_NAME}`,
  portalFirmHow: (card: string, portal: string) => `Your contact card says ${card}; when they joined ${PORTAL_NAME} they gave ${portal}. Update the card if it changed.`,
  producersHeading: `Producers not on ${PORTAL_NAME} yet`,
  producersNote: `From Agent Finder: agents your own feed shows as producers who aren't on ${PORTAL_NAME}. An invitation is only an invitation: nothing is offered for joining or for sending buyers.`,
  producersMore: "More on Agent Finder",
  anAgent: "An agent",
  digest: {
    heading: `${PORTAL_NAME}`,
    part: (label: string, names: string[]) => `${label} (${names.length}): ${names.join(", ")}`,
    link: (url: string) => `Open your partners: ${url}`,
  },
  /** Agent Finder's "Your connection" and the cards. */
  portal: {
    none: `Not on ${PORTAL_NAME} yet`,
    invited: `Invited to ${PORTAL_NAME}`,
    active: `On ${PORTAL_NAME}`,
    paused: `${PORTAL_NAME} paused`,
    removed: `Removed from ${PORTAL_NAME}`,
    open: "Open their partner page",
  } as Record<string, string>,
  /** The Partner's check-in move (lib/agents/runner.ts `fromPortal`). */
  team: {
    title: (name: string) => `Check in with ${name} (${PORTAL_NAME})`,
    why: (days: number) => `On your ${PORTAL_NAME}, and you haven't written in ${days} days. CORE: give before you ask; offer help with financing questions, nothing of value for referrals.`,
  },
  csv: {
    partners: "partners.csv: each agent in your portal, their status and dates, and the planning facts from Partnership health (no score).",
    comarketing: "comarketing.csv: each co-marketing plan, its costs, each side's share and what happened.",
  },
} as const;
