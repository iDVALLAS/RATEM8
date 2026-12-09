/**
 * lib/content/list-email.ts — "Email them" (D121): one email to everyone on a list or the people picked on
 * Contacts. Every word here is the loan officer's; nothing is sent to a person from this file.
 */
export const LIST_EMAIL_MAX_PEOPLE = 1000;

export const listEmailCopy = {
  title: (n: number) => `Email ${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`,
  titleNone: "Email a list",
  eyebrowList: "From a list",
  eyebrowPicked: "The people you picked",
  link: "Email",
  lead: "Write one email. Each person gets their own copy, one at a time, with your signature and footer. Your contact rules check every person again as it goes.",
  none: "Pick people first: open a list on Contacts, or tick people and choose Email.",
  tooMany: (max: number) => `That's more than ${max.toLocaleString("en-US")} people. Narrow the list (add a filter) and try again.`,
  assistant: "Only the loan officer can email a whole list. Write it here and ask them to send it.",

  who: {
    heading: "Who gets it",
    line: (can: number, total: number) => `${can.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} can get this email now.`,
    leftOut: (n: number) => `${n.toLocaleString("en-US")} left out`,
    why: "Who's left out and why",
    noneCan: "None of these people can get this email: they have no email address, unsubscribed, or are on hold.",
    cap: (cap: number) => `Up to ${cap.toLocaleString("en-US")} go out a day; the rest go the next morning.`,
  },
  reasons: {
    noEmail: "No email address on file",
    notYours: "Not in your book",
  },

  write: {
    heading: "Write it",
    m8: "Write it with M8",
    m8Lead: "AI: your Marketing assistant drafts one email for the whole list from your topic or a few words. It sees no names, emails or loan details. You check it before anything goes.",
    ask: "Or a few words (what it's about)",
    askPh: "e.g. a short hello before the holidays",
    drafting: "Writing…",
    subject: "Subject",
    body: "Message",
    first: "Add their first name",
    firstNote: "{first} becomes each person's first name (“there” when there isn't one).",
    foot: "Your signature, then your NMLS, company, Equal Housing Opportunity and a stop link go under it.",
    chars: (n: number, max: number) => `${n} of ${max}`,
    putBack: "Put back what I had",
  },

  preview: {
    button: "Preview and send",
    title: (n: number) => `Send to ${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}?`,
    sub: "One email each, one at a time. Nothing goes out until you hold.",
    asSeen: (first: string) => `What ${first} sees`,
    to: (n: number) => `To ${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"} on this list, each checked again by your contact rules.`,
    hold: (n: number) => `Hold to send to ${n.toLocaleString("en-US")}`,
    what: (n: number, subject: string) => `Email “${subject}” to ${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`,
    checking: "Checking the words…",
    fixFirst: "Fix this first:",
    nobody: "Nobody on this list can get this email yet.",
  },

  sent: (n: number, cap: number) =>
    n > cap ? `Sending now. The first ${cap.toLocaleString("en-US")} go today, the rest tomorrow morning.` : `Sending now to ${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}. You can leave this page.`,

  jobs: {
    heading: "Your list emails",
    progress: (sent: number, total: number) => `${sent.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} sent`,
    skipped: (n: number) => `${n.toLocaleString("en-US")} skipped`,
    status: { sending: "Sending", waiting: "Waiting for tomorrow", done: "Done", stopped: "Stopped" } as Record<string, string>,
    stop: "Stop sending",
    stopped: "Stopped. Nobody else gets it.",
    refresh: "Refresh",
    skippedWhy: "Why some were skipped",
    reconnect: "Your email needs reconnecting. Sending picks up again once it's reconnected.",
  },

  refused: {
    rate: "M8 doesn't write about rates. Write the words yourself, without a rate.",
    value: "That reads like something of value for referrals, which RESPA doesn't allow. Pick another topic.",
    other: (why: string) => `M8 can't write that: ${why}.`,
    topic: (what: string) => `M8 won't write about ${what}. Reach out to those people personally.`,
  },
};

export type ListEmailCopy = typeof listEmailCopy;
