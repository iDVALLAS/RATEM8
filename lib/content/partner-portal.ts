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
    send: { title: "Send a buyer", body: "Coming soon: send a buyer to your loan officer with their say-so, and see when they've been reached." },
    deals: { title: "Shared deals", body: "Shared deals show here once a buyer you share says yes to updates." },
    messages: { title: "Messages", body: "Messages with your loan officer about a shared deal show here." },
    letters: "Pre-approval letters: coming soon.",
    marketing: "Co-marketing: coming soon.",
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
 * D108: the next step in plain words, by the milestone a deal last reached. Only the appraisal carries a typical
 * time (the owner's example; counsel reviews it before promote). Never a promise, a rate or an amount.
 */
export const NEXT_STEP: Record<keyof typeof MILESTONE_LABELS, string> = {
  pre_approved: "Next: an accepted offer, then the application.",
  application: "Next: disclosures, then the appraisal.",
  appraisal_ordered: "Appraisal ordered · usually 7–10 days",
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
  toLo: {
    subject: (agent: string) => `${agent} sent you a message on ${PORTAL_NAME}`,
    text: (agent: string, link: string) => `${agent} sent you a message on ${PORTAL_NAME}.\n\nRead it: ${link}\n\n(The message itself isn't in this email.)`,
  },
};
