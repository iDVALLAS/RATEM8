/**
 * lib/partners/deals.ts — the deals an agent may see (D108; build prompt §2.2, §4 D108). SERVER-ONLY except
 * `milestonesFor`, which is pure.
 *
 * A buyer's loan shows to an agent only while that buyer's `partnerUpdates` says yes and names this agent's
 * contact, in the same loan officer's book. Read live on every page view, so a revoked yes hides the deal on the
 * agent's next view. What shows: first name and last initial, the milestone names with their dates, the next step
 * in plain words and the closing date. Never income, credit, assets, rate, payment, amount, documents or
 * conditions text.
 *
 * The milestones come from the Loan Journey (D17), the same source as the client's own "Where's my loan?" (D30):
 * `view()`'s steps (stored, or checked off from the loan system's stage) and the loan's key dates. No second status
 * engine.
 */
import { contactStore, type Contact } from "@/lib/contacts/store";
import { pipelineStore, type Loan } from "@/lib/pipeline/store";
import { view } from "@/lib/journey/engine";
import { MILESTONE_LABELS, NEXT_STEP } from "@/lib/content/partner-portal";
import { partnerStore, type Partner, type PortalMessage } from "./store";

export const MILESTONES = Object.keys(MILESTONE_LABELS) as (keyof typeof MILESTONE_LABELS)[];
export type MilestoneKey = keyof typeof MILESTONE_LABELS;

export type DealMilestone = { key: MilestoneKey; label: string; at: string | null; state: "done" | "now" | "next" };
export type SharedDeal = {
  loanId: string;
  contactId: string;
  /** "Ann L." */
  name: string;
  milestones: DealMilestone[];
  current: MilestoneKey | null;
  next: string | null;
  closingOn: string | null;
  closed: boolean;
};

/** How long a closed deal stays on the agent's list. */
export const CLOSED_SHOWN_DAYS = 60;
const DAY = 86_400_000;

type StepState = { status: string; at: string } | null;
export type MilestoneInput = {
  loan: Pick<Loan, "closed" | "keyDates" | "history" | "milestone" | "milestoneAt" | "purpose">;
  /** The journey's steps by key, with their state (done or not, and when). */
  steps: Record<string, StepState>;
  today: string;
};

const ymd = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
const doneAt = (steps: Record<string, StepState>, ...keys: string[]) => {
  for (const k of keys) {
    const s = steps[k];
    if (s && s.status === "done") return ymd(s.at) ?? "";
  }
  return null;
};

/**
 * Pure: the milestones a deal has reached and when, from the journey's steps and the loan's key dates. A
 * milestone passed without its own record (the loan system skipped straight past it) reads as done with no date.
 * "Pre-approved" shows only when it happened (a refinance usually has none).
 */
export function milestonesFor(i: MilestoneInput): { milestones: DealMilestone[]; current: MilestoneKey | null; next: string | null; closingOn: string | null } {
  const { loan, steps, today } = i;
  const kd = loan.keyDates;
  const past = (d: string | null) => (d && d <= today ? d : null);
  const closedAt = loan.closed ? (doneAt(steps, "29") ?? ymd(kd.closing) ?? ymd(loan.milestoneAt) ?? "") : null;
  // The loan system's own key date wins over a step checked off from its stage (that one carries the sync's day).
  const ctc = past(ymd(kd.clearToClose)) ?? doneAt(steps, "22", "20");
  const reached: Record<MilestoneKey, string | null> = {
    pre_approved: doneAt(steps, "5"),
    application: past(ymd(kd.application)) ?? doneAt(steps, "2"),
    appraisal_ordered: doneAt(steps, "14A"),
    appraisal_received: past(ymd(kd.appraisal)),
    conditional_approval: doneAt(steps, "17", "16"),
    clear_to_close: ctc,
    // A purchase contract carries a closing date from day one; it counts as "scheduled" only once the loan is clear
    // to close (else every earlier milestone would read as passed). The card shows the date on its own either way.
    closing_scheduled: ctc !== null ? ymd(kd.closing) : null,
    closed: closedAt,
  };
  let top = -1;
  MILESTONES.forEach((k, n) => {
    if (reached[k] !== null) top = n;
  });
  const shown = MILESTONES.filter((k) => k !== "pre_approved" || reached.pre_approved !== null);
  const current = top >= 0 ? MILESTONES[top] : null;
  const milestones: DealMilestone[] = shown.map((k) => {
    const n = MILESTONES.indexOf(k);
    const at = reached[k] || null;
    const state: DealMilestone["state"] = n < top || (n === top && k === "closed") ? "done" : n === top ? "now" : "next";
    return { key: k, label: MILESTONE_LABELS[k], at: state === "next" ? null : at, state };
  });
  return { milestones, current, next: current ? NEXT_STEP[current] : null, closingOn: loan.closed ? null : ymd(kd.closing) };
}

export const shortName = (c: Pick<Contact, "firstName" | "lastName">) => {
  const first = (c.firstName || "").trim() || "Buyer";
  const last = (c.lastName || "").trim();
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
};

/** This buyer has said this agent may be kept updated (in the same book). */
export const sharesWith = (c: Contact, p: Pick<Partner, "ownerUserId" | "agentContactId">) =>
  c.kind === "contact" && c.ownerUserId === p.ownerUserId && !!c.partnerUpdates?.allowed && c.partnerUpdates.agentContactId === p.agentContactId;

const shownLoan = (l: Loan, now: Date) => !l.dead && !!l.contactId && (!l.closed || now.getTime() - Date.parse(l.updatedAt) < CLOSED_SHOWN_DAYS * DAY);

const pacificDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

/** The loans in this book that are open (or closed lately), with their borrowers. */
async function bookLoans(p: Partner, now: Date): Promise<{ loan: Loan; contact: Contact }[]> {
  const loans = (await pipelineStore().list(p.ownerUserId)).filter((l) => l.ownerUserId === p.ownerUserId && shownLoan(l, now));
  const contacts = new Map((await contactStore().getMany([...new Set(loans.map((l) => l.contactId!))])).map((c) => [c.id, c]));
  return loans.flatMap((loan) => {
    const contact = contacts.get(loan.contactId!);
    return contact && contact.ownerUserId === p.ownerUserId ? [{ loan, contact }] : [];
  });
}

/** Every deal this agent may see in this workspace, newest movement first. */
export async function sharedDeals(p: Partner, now = new Date()): Promise<SharedDeal[]> {
  if (p.status !== "active" && p.status !== "paused") return [];
  const today = pacificDay(now);
  const out: SharedDeal[] = [];
  for (const { loan, contact } of await bookLoans(p, now)) {
    if (!sharesWith(contact, p)) continue;
    const v = await view(loan, now);
    const steps = Object.fromEntries(v.steps.map((s) => [s.key, s.state ? { status: s.state.status, at: s.state.at } : null]));
    const m = milestonesFor({ loan, steps, today });
    out.push({ loanId: loan.id, contactId: contact.id, name: shortName(contact), ...m, closed: loan.closed });
  }
  return out;
}

/** One deal, only if it's shared with this agent right now. */
export async function sharedDeal(p: Partner, loanId: string, now = new Date()): Promise<SharedDeal | null> {
  return (await sharedDeals(p, now)).find((d) => d.loanId === loanId) ?? null;
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

/**
 * Plain counts, never names (build prompt §4 D108): this agent's other buyers in the book with a loan going who
 * haven't said yes. "Theirs" = the buyer's record names this agent without a yes, or the loan system lists this
 * agent by name and the buyer hasn't picked anyone.
 */
export async function otherBuyers(p: Partner, now = new Date()): Promise<number> {
  const agent = await contactStore().get(p.agentContactId);
  if (!agent || agent.ownerUserId !== p.ownerUserId) return 0;
  const full = norm([agent.firstName, agent.lastName].filter(Boolean).join(" "));
  const who = new Set<string>();
  for (const { loan, contact } of await bookLoans(p, now)) {
    if (loan.closed || sharesWith(contact, p) || contact.kind !== "contact") continue;
    const pu = contact.partnerUpdates;
    const named = pu?.agentContactId === p.agentContactId;
    const byName = !pu?.agentContactId && full.length > 3 && norm(loan.agentName) === full;
    if (named || byName) who.add(contact.id);
  }
  return who.size;
}

/** The loan officer's counts per partner: open shared deals, and messages from the agent not read yet. */
export async function partnerCounts(partners: Partner[], now = new Date()): Promise<Map<string, { open: number; unread: number }>> {
  const out = new Map<string, { open: number; unread: number }>();
  for (const p of partners) {
    if (p.status !== "active" && p.status !== "paused") continue;
    const [deals, msgs] = await Promise.all([sharedDeals(p, now), partnerStore().messages(p.id)]);
    out.set(p.id, { open: deals.filter((d) => !d.closed).length, unread: unreadFrom(msgs, "agent") });
  }
  return out;
}

/** Messages from one side the other hasn't read. */
export const unreadFrom = (msgs: PortalMessage[], from: PortalMessage["from"], loanId?: string) => msgs.filter((m) => m.from === from && !m.readAt && (loanId === undefined || m.loanId === loanId)).length;
