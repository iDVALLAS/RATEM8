/**
 * lib/agents/playbooks.ts — messages the team may send on its own once the
 * loan officer approves them (D54). Each one is checked by Compliance
 * before it can be approved, and again before every send. Editing the text
 * (a new version) needs a new approval.
 *
 * Fields: {first} (their first name), {myFirst}, {myName}, {company}, {area}.
 * Purpose sets the permission the contact rules require.
 */
import { createHash } from "node:crypto";
import type { AgentKey } from "./team";

export const PLAYBOOK_FIELDS = ["first", "myFirst", "myName", "company", "area"] as const;

export type Playbook = {
  id: string;
  agent: AgentKey;
  label: string;
  when: string;
  channel: "text" | "email";
  to: "client" | "agent";
  purpose: "service" | "marketing";
  subject: string;
  body: string;
  /** D103: the loan officer's own playbook (from Brainstorm with M8), not a built-in one. */
  custom?: boolean;
  /** D103: a built-in playbook whose wording the loan officer edited (its original stays in PLAYBOOKS). */
  edited?: boolean;
  /** D103: when a custom playbook runs. */
  trigger?: PbTrigger | null;
};

/**
 * D103: when a custom playbook runs. `event`: in place of the built-in playbook for one of the team's own triggers (a new
 * lead, a home anniversary, 90 days quiet, a birthday). `list`: each person on a list once they've been quiet 30 days.
 * `date`: once, on a date, to everyone on a list (once per person). A list or date playbook does nothing until it has a
 * list (and a date).
 */
export const PB_EVENTS = ["new_lead", "anniversary", "quiet_90", "birthday"] as const;
export type PbEvent = (typeof PB_EVENTS)[number];
export type PbTrigger = { kind: "event"; event: PbEvent } | { kind: "list"; listId: string | null } | { kind: "date"; listId: string | null; on: string | null };

/** D103: the built-in playbook each event trigger runs (a birthday has one per channel). */
export const EVENT_PLAYBOOK: Record<PbEvent, { email?: string; text?: string }> = {
  new_lead: { email: "lead-first-touch", text: "lead-first-touch" },
  anniversary: { email: "anniversary-email", text: "anniversary-email" },
  quiet_90: { email: "check-in-email", text: "check-in-email" },
  birthday: { email: "birthday-email", text: "birthday-text" },
};
/** Which event a built-in playbook is the team's own for (null: it's only run from a list or by an agent's own trigger). */
export const eventOfBuiltIn = (id: string): PbEvent | null => (PB_EVENTS.find((e) => Object.values(EVENT_PLAYBOOK[e]).includes(id)) ?? null);
/** Who an event can reach: a birthday goes to clients and agents; the others are clients only. */
export const eventAudience = (e: PbEvent): ("client" | "agent")[] => (e === "birthday" ? ["client", "agent"] : ["client"]);

export const isCustomId = (id: string) => /^pbc_[A-Za-z0-9_-]{8,24}$/.test(id);
export const isPlaybookField = (k: string) => (PLAYBOOK_FIELDS as readonly string[]).includes(k);

export const PLAYBOOKS: Playbook[] = [
  {
    id: "lead-first-touch",
    agent: "finder",
    label: "New lead: first hello",
    when: "A new web lead with permission on file and no reply from you yet.",
    channel: "text",
    to: "client",
    purpose: "marketing",
    subject: "",
    body: "Hi {first}, this is {myFirst} with {company}. Thanks for reaching out about a home loan. When's a good time for a quick call?",
  },
  {
    id: "anniversary-email",
    agent: "finder",
    label: "Home anniversary",
    when: "A past client's loan closed a year or more ago this week.",
    channel: "email",
    to: "client",
    purpose: "marketing",
    subject: "Happy home anniversary, {first}",
    body: "Hi {first},\n\nHappy home anniversary! I hope the past year in your home has been a good one.\n\nIf anything comes up with your home or your loan, I'm always glad to help.\n\n{myFirst}",
  },
  {
    id: "check-in-email",
    agent: "finder",
    label: "Past client check-in",
    when: "Someone with permission on file you haven't been in touch with for 90 days.",
    channel: "email",
    to: "client",
    purpose: "marketing",
    subject: "Checking in, {first}",
    body: "Hi {first},\n\nIt's been a while, so I wanted to check in and see how you're doing.\n\nIf you or anyone you know has questions about a home loan, I'm here to help.\n\n{myFirst}",
  },
  {
    id: "new-agent-welcome",
    agent: "partner",
    label: "Welcome a new agent",
    when: "An agent you added from a new-agent list.",
    channel: "email",
    to: "agent",
    purpose: "marketing",
    subject: "Welcome to the business, {first}",
    body: "Hi {first},\n\nCongratulations on your license and welcome to {area} real estate. I'm {myName}, a loan officer with {company}.\n\nIf it would help, I'm happy to walk you through how financing works for your first buyers, from pre-approval to closing. Would you be open to a short coffee meeting?\n\n{myFirst}",
  },
  {
    id: "listing-agent-intro",
    agent: "partner",
    label: "Listing agent: canceled or expired listing",
    when: "An agent whose listing canceled or expired, from a list you added.",
    channel: "email",
    to: "agent",
    purpose: "marketing",
    subject: "A thought on your listing, {first}",
    body: "Hi {first},\n\nI'm {myName}, a loan officer with {company}. I work with agents in {area} on financing for buyers, including programs that can widen the pool for a home that's been on the market a while.\n\nIf you relist, I'd be glad to walk your buyers through their financing options. Would a short call this week work?\n\n{myFirst}",
  },
  // D101: lists given to a team member on /mlo/agents/setup.
  {
    id: "list-agent-check-in",
    agent: "partner",
    label: "Agent on your list: check-in",
    when: "An agent on a list you gave the Partner, not in touch for 30 days.",
    channel: "email",
    to: "agent",
    purpose: "marketing",
    subject: "Checking in, {first}",
    body: "Hi {first},\n\nIt's {myFirst} with {company}. It's been a little while, so I wanted to check in and see how things are going for you in {area}.\n\nIf any of your buyers have questions about financing, I'm glad to walk them through their options. Would a short call this month work?\n\n{myFirst}",
  },
  // D113: agents on Agent M8 come first in the Partner's check-ins. Unapproved until the loan officer says yes (D103).
  {
    id: "portal-check-in",
    agent: "partner",
    label: "Agent M8 partner: check-in",
    when: "An agent on your Agent M8 you haven't written to in 30 days (not snoozed). Agent M8 partners come before other check-ins. Nothing of value is offered.",
    channel: "email",
    to: "agent",
    purpose: "marketing",
    subject: "Checking in, {first}",
    body: "Hi {first},\n\nIt's {myFirst}. It's been a little while since we caught up, so I wanted to check in and see how things are going for you in {area}.\n\nIf a question about financing comes up, for you or a buyer, I'm glad to help. You can also reach me in Messages on Agent M8.\n\n{myFirst}",
  },
  {
    id: "list-lead-follow-up",
    agent: "finder",
    label: "Lead on your list: follow-up",
    when: "A lead on a list you gave the Business Finder, not in touch for 30 days.",
    channel: "email",
    to: "client",
    purpose: "marketing",
    subject: "Following up, {first}",
    body: "Hi {first},\n\nIt's {myFirst} with {company}. You reached out a while back about a home loan, and I wanted to follow up.\n\nIf you're still thinking about it, I'm glad to answer questions or walk you through the next steps whenever it suits you.\n\n{myFirst}",
  },
  // D102 (owner 2026-12-02): on their birthday (month and day only), plain and warm: no rates, offers or promises.
  // The same words go to clients and agents (for an agent, nothing of value: RESPA). Unapproved until the owner says yes.
  {
    id: "birthday-email",
    agent: "marketing",
    label: "Birthday: email",
    when: "On their birthday (in your time zone), when their contact rules allow email for check-ins. Once a year.",
    channel: "email",
    to: "client",
    purpose: "marketing",
    subject: "Happy birthday, {first}",
    body: "Hi {first},\n\nHappy birthday! I hope the year ahead is a great one.\n\n{myFirst}",
  },
  {
    id: "birthday-text",
    agent: "marketing",
    label: "Birthday: text",
    when: "On their birthday (in your time zone), when they've said yes to texts for check-ins, texting is set up and it's inside calling hours. Once a year.",
    channel: "text",
    to: "client",
    purpose: "marketing",
    subject: "",
    body: "Happy birthday, {first}! Hope it's a great one. {myFirst}",
  },
];

/** D102: the two birthday playbooks, and the key a birthday move (and its once-a-year claim) uses. */
export const BIRTHDAY_PLAYBOOKS = { email: "birthday-email", text: "birthday-text" } as const;
export const birthdayKey = (channel: "email" | "text", contactId: string, year: string) => `bday:${channel}:${contactId}:${year}`;
export const isBirthdayMove = (key: string) => key.startsWith("bday:");

/** The built-in playbook as shipped (D103: a loan officer's own wording is in lib/agents/playbook-book.ts). */
export const playbookById = (id: string) => PLAYBOOKS.find((p) => p.id === id) ?? null;

/** D102/D103: checked as strictly as a message to an agent (the birthday notes go to agents too). */
export const strictAudience = (p: Pick<Playbook, "id" | "to" | "trigger">): "client" | "agent" => (Object.values(BIRTHDAY_PLAYBOOKS).includes(p.id as never) || (p.trigger?.kind === "event" && p.trigger.event === "birthday") ? "agent" : p.to);

/** Approval is tied to this exact text. */
export const playbookVersion = (p: Playbook) => createHash("sha256").update(`${p.channel}|${p.purpose}|${p.subject}|${p.body}`).digest("hex").slice(0, 16);

export function fillPlaybook(text: string, v: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (_m, k: string) => v[k] ?? `[${k}]`);
}
