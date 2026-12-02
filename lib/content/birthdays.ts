/**
 * lib/content/birthdays.ts — the words for birthdays (D102, owner decision
 * 2026-12-02): month and day only, a note on the day through the contact
 * rules, and a call on Home's "Who to reach". Client-safe: no data.
 */
export const birthdayCopy = {
  /** Contact page, Details. */
  details: {
    label: "Birthday",
    none: "Not known",
    note: "Month and day only; no year is ever kept. On the day, your Marketing assistant can send the birthday playbooks you approve, through their contact rules.",
    edit: "Edit birthday",
    pen: "Edit Birthday",
    month: "Month",
    day: "Day",
    pick: "Pick one",
    save: "Save birthday",
    clear: "Clear birthday",
    saved: "Birthday saved.",
    cleared: "Birthday cleared.",
    nothing: "Nothing changed.",
    errors: {
      pick: "Pick both the month and the day.",
      real: "That day isn't on the calendar (April has 30 days; February 29 is fine).",
      gone: "That person isn't in your book any more.",
    },
  },

  /** Home's "Who to reach" card. */
  card: {
    title: (name: string) => `Birthday today: ${name}`,
    reason: "Call to say happy birthday.",
    sent: "Birthday note sent · call to say happy birthday",
  },

  /** The team's moves (Marketing). */
  move: {
    title: (name: string, channel: "email" | "text") => `Happy birthday ${channel === "email" ? "email" : "text"} to ${name}`,
    why: "It's their birthday today. A short, warm note through their contact rules; nothing about their age, no offers.",
    whyAgent: "It's their birthday today. A plain hello only: nothing of value for an agent (RESPA).",
    sent: "Sent by your Marketing assistant from an approved birthday playbook.",
    capped: "Today's limit for automatic sends was reached, so this one waits for your OK.",
    late: "Their birthday has passed, so it wasn't sent.",
    already: "A birthday note on this channel already went to them this year.",
    notReady: (channel: "email" | "text") => (channel === "email" ? "Email isn't connected yet, so it wasn't sent. Connect your mailbox on the Email page." : "Texting isn't set up for your company yet, so it wasn't sent."),
  },

  /** /mlo/agents/setup. */
  setup: {
    toggle: "Birthdays: on the day, Marketing sends the birthday playbooks you approve (or drafts them for you), through each person's contact rules",
  },
};
