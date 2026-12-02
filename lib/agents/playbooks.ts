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
};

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

export const playbookById = (id: string) => PLAYBOOKS.find((p) => p.id === id) ?? null;

/** Approval is tied to this exact text. */
export const playbookVersion = (p: Playbook) => createHash("sha256").update(`${p.channel}|${p.purpose}|${p.subject}|${p.body}`).digest("hex").slice(0, 16);

export function fillPlaybook(text: string, v: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (_m, k: string) => v[k] ?? `[${k}]`);
}
