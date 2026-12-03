/**
 * lib/agents/runner.ts — the team's daily run (D54). SERVER-ONLY.
 *
 *  1. Each agent proposes moves from the loan officer's own data: Today's
 *     cards (replies, promises, new leads, anniversaries, check-ins, refi
 *     watch, loan clocks), their partner agents' last touch, the listing and
 *     new-agent lists they added, and a monthly relocation plan.
 *  2. Compliance reviews each one; one move per key while it matters.
 *  3. A message from an approved playbook becomes a "send"; otherwise it's a
 *     draft or a task. Sends go out through the contact rules (sendDueMoves),
 *     within the daily cap; quiet hours make them wait, other refusals leave
 *     a task with the reason.
 *
 * Agent production numbers from RETR are never read here: RETR's terms bar
 * using its data in automated processes. Partner moves come only from the
 * loan officer's own history with agents they added through the team's lists
 * or who are linked to a client's loan.
 */
import { createHash, randomBytes } from "node:crypto";
import { accountStore, type User } from "@/lib/accounts/store";
import { listAll, type Contact } from "@/lib/contacts/store";
import { allSince } from "@/lib/messaging/store";
import { gateFor, sendText, type SendOutcome } from "@/lib/messaging/service";
import { emailReadyFor, sendEmail } from "@/lib/messaging/email";
import { myValues } from "@/lib/templates/service";
import { todayFor } from "@/lib/today/facts";
import { pipelineStore } from "@/lib/pipeline/store";
import { marketingIdeas } from "./marketing";
import { businessIdeas } from "./business";
import type { TodayCard } from "@/lib/today/rank";
import { reviewMessage, reviewMove } from "./compliance";
import { BIRTHDAY_PLAYBOOKS, birthdayKey, fillPlaybook, isBirthdayMove, playbookVersion, strictAudience, type Playbook } from "./playbooks";
import { forTrigger, playbookFor, playbooksFor } from "./playbook-book";
import { playbookCopy as PB } from "@/lib/content/playbooks";
import { contactStore } from "@/lib/contacts/store";
import { dayIn, isBirthdayOn, yearOf } from "@/lib/contacts/birthday";
import { birthdayCopy as B } from "@/lib/content/birthdays";
import { zoneFor } from "@/lib/profile/prefs";
import { textingReadyFor } from "@/lib/texting/ready";
import { laneFor } from "@/lib/concierge/agent";
import { automationStore } from "@/lib/automations/store";
import { teamStore, type Move, type MoveKind, type Source, type TeamSettings } from "./store";
import type { AgentKey } from "./team";
import { loaTasks } from "@/lib/loa/service";
import { listById, listStore, peopleIn } from "@/lib/contacts/lists";
import { teamListsCopy as TL } from "@/lib/content/team-lists";
import { scenarioById } from "./practice";
import { partnerStore } from "@/lib/partners/store";
import { loPortalOn } from "@/lib/partners/invite";
import { portalOn } from "@/lib/partners/switch";
import { CHECK_IN_DAYS } from "@/lib/partners/checkins";
import { PP_HEALTH as PH } from "@/lib/content/partner-portal";
import { coachScenarioFor, LIST_MOVES_PER_RUN, LIST_WORK_CAP, makeupOf, MAX_TEAM_LISTS, openLoansFor, retrAgent, type ListAgent } from "./lists";

const DAY = 86_400_000;

/** Kill switch: CC_TEAM="false" stops every team run and send. */
export const teamOn = () => process.env.CC_TEAM?.trim() !== "false";
const iso = (d: Date) => d.toISOString();
const nameOf = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || "Someone";

export type Proposal = Omit<Move, "id" | "ownerUserId" | "status" | "note" | "createdAt" | "updatedAt"> & { to: "client" | "agent"; cooldownDays: number };

type Ctx = { user: User; settings: TeamSettings; now: Date; contacts: Map<string, Contact>; lastTouch: Map<string, string>; values: Record<string, string>; book: Playbook[] };

/** The fields a team message fills in (the same values at planning and at the exact-text check before a send). */
export const teamValues = (user: User, settings: TeamSettings): Record<string, string> => {
  const mv = myValues(user);
  return { myFirst: mv.myFirst, myName: mv.myName, company: mv.company, area: settings.area.trim() || "your area" };
};

/** D103: the playbook the team uses for a built-in's trigger (the loan officer's own wording, or their custom one in its place). */
const pb = (ctx: Ctx, builtInId: string, channel?: Playbook["channel"]) => forTrigger(ctx.book, builtInId, channel);

const has = (s: TeamSettings, src: Source) => s.sources.includes(src);
const approved = (s: TeamSettings, p: Playbook) => s.playbooks[p.id] === playbookVersion(p);

/**
 * A playbook message for this person: a send if approved, else a draft; a task if a field is missing. D103: the
 * playbook is the loan officer's own (their wording, or a custom one in a built-in's place), and a send carries exactly
 * the approved words with the fields filled in.
 */
function fromPlaybook(ctx: Ctx, agentIn: AgentKey, p: Playbook | null, c: Contact, base: { key: string; title: string; why: string; score: number; cooldownDays: number }): Proposal {
  if (!p) return task(agentIn, base.key, base.title, base.why, base.score, { contactId: c.id, cooldownDays: base.cooldownDays });
  const agent = p.custom ? p.agent : agentIn;
  const reach = p.channel === "email" ? !!c.email : !!c.phone;
  const v = { ...ctx.values, first: c.firstName?.trim() ?? "" };
  const missing = (p.body + p.subject).includes("{first}") && !v.first;
  const kind: MoveKind = !reach || missing ? "task" : approved(ctx.settings, p) ? "send" : "draft";
  return {
    key: base.key,
    agent,
    kind,
    title: base.title,
    why: kind === "task" ? `${base.why} ${!reach ? `No ${p.channel === "email" ? "email address" : "phone number"} on file, so reach them yourself.` : "No first name on file for the message."}` : base.why,
    contactId: c.id,
    loanId: null,
    playbookId: kind === "task" ? null : p.id,
    channel: kind === "task" ? null : p.channel,
    subject: kind === "task" ? "" : fillPlaybook(p.subject, v),
    body: kind === "task" ? "" : fillPlaybook(p.body, v),
    amountCents: null,
    score: base.score,
    until: null,
    to: p.to,
    cooldownDays: base.cooldownDays,
  };
}

const task = (agent: AgentKey, key: string, title: string, why: string, score: number, extra: Partial<Proposal> = {}): Proposal => ({ key, agent, kind: "task", title, why, contactId: null, loanId: null, playbookId: null, channel: null, subject: "", body: "", amountCents: null, href: null, score, until: null, to: "client", cooldownDays: 7, ...extra });

/** Today's cards, handed to the right agent. */
function fromCards(ctx: Ctx, cards: TodayCard[]): Proposal[] {
  const out: Proposal[] = [];
  for (const card of cards) {
    const c = ctx.contacts.get(card.contactId);
    if (!c) continue;
    const base = { title: card.title, why: card.reason, score: card.score };
    switch (card.kind) {
      case "reply":
        out.push(task("chief", `reply:${c.id}`, base.title, base.why, base.score + 20, { contactId: c.id, cooldownDays: 1 }));
        break;
      case "promise":
        out.push(task("chief", `promise:${c.id}`, base.title, base.why, base.score + 10, { contactId: c.id, cooldownDays: 1 }));
        break;
      case "new_lead":
        if (!has(ctx.settings, "leads")) break;
        out.push(card.next === "call" ? fromPlaybook(ctx, "finder", pb(ctx, "lead-first-touch"), c, { key: `lead:${c.id}`, ...base, score: base.score + 15, cooldownDays: 30 }) : task("finder", `lead:${c.id}`, base.title, base.why, base.score, { contactId: c.id, cooldownDays: 30 }));
        break;
      case "anniversary":
        if (!has(ctx.settings, "book")) break;
        out.push(fromPlaybook(ctx, "finder", pb(ctx, "anniversary-email"), c, { key: `anniv:${c.id}:${ctx.now.getUTCFullYear()}`, ...base, cooldownDays: 300 }));
        break;
      case "check_in":
        if (!has(ctx.settings, "book")) break;
        out.push(fromPlaybook(ctx, "finder", pb(ctx, "check-in-email"), c, { key: `checkin:${c.id}`, ...base, cooldownDays: 90 }));
        break;
      case "rate_gap":
        if (has(ctx.settings, "book")) out.push(task("finder", `refi:${c.id}`, base.title, `${base.why} For your eyes only; never send a rate without pricing their scenario.`, base.score, { contactId: c.id, cooldownDays: 30 }));
        break;
      case "ask_permission":
        if (has(ctx.settings, "book")) out.push(task("finder", `perm:${c.id}`, base.title, base.why, base.score, { contactId: c.id, cooldownDays: 60 }));
        break;
      case "journey":
      case "loan_late":
      case "lock":
      case "closing":
        out.push(task("pipeline", `${card.kind}:${card.loanId ?? c.id}`, base.title, base.why, base.score + 5, { contactId: c.id, loanId: card.loanId ?? null, cooldownDays: 1 }));
        break;
      default:
        break;
    }
  }
  return out;
}

/** Agents the loan officer added through the team, or linked to a client's loan. Never RETR production data. */
function partnerAgents(ctx: Ctx): Contact[] {
  const linked = new Set([...ctx.contacts.values()].map((c) => c.partnerUpdates?.agentContactId).filter(Boolean) as string[]);
  return [...ctx.contacts.values()].filter((c) => c.kind === "agent" && !c.locked && (c.source.startsWith("team:") || linked.has(c.id)));
}

function fromPartners(ctx: Ctx, listings: { agentContactId: string | null; address: string; status: string; importedAt: string }[]): Proposal[] {
  const out: Proposal[] = [];
  const agents = partnerAgents(ctx);
  const recentListing = new Map<string, { address: string; status: string }>();
  for (const l of listings) if (l.agentContactId && ctx.now.getTime() - Date.parse(l.importedAt) < 30 * DAY && !recentListing.has(l.agentContactId)) recentListing.set(l.agentContactId, l);
  for (const a of agents) {
    const last = ctx.lastTouch.get(a.id);
    const days = last ? Math.floor((ctx.now.getTime() - Date.parse(last)) / DAY) : null;
    const n = nameOf(a);
    const listing = recentListing.get(a.id);
    if (listing && has(ctx.settings, "listings") && days === null) {
      out.push(fromPlaybook(ctx, "partner", pb(ctx, "listing-agent-intro"), a, { key: `listing-agent:${a.id}`, title: `Reach ${n} about the ${listing.status} listing at ${listing.address}`, why: "Their listing came off the market. Offer to help their next buyers with financing. Call too: a voice beats an email.", score: 62, cooldownDays: 60 }));
      continue;
    }
    if (a.source.startsWith("team: new agents") && has(ctx.settings, "new_agents") && days === null) {
      out.push(fromPlaybook(ctx, "partner", pb(ctx, "new-agent-welcome"), a, { key: `new-agent:${a.id}`, title: `Welcome ${n}, new to real estate`, why: "New agents need a lender they can lean on. A welcome and an offer to explain financing builds that early.", score: 55, cooldownDays: 120 }));
      continue;
    }
    if (has(ctx.settings, "partners") && (days === null || days >= 21)) {
      out.push(task("partner", `partner:${a.id}`, `Touch base with ${n}`, days === null ? "You haven't been in touch here yet. CORE: give before you ask: share something useful for their business." : `Last in touch ${days} days ago. CORE: a steady, useful touch every few weeks keeps the relationship warm.`, 45 + Math.min(days ?? 30, 60) / 6, { contactId: a.id, to: "agent", cooldownDays: 21 }));
    }
  }
  return out;
}

/**
 * D113: the Partner checks in with Agent M8 partners first. An active partner the loan officer hasn't reached in 30
 * days (a portal message from their side, a text, an email or a logged call), not snoozed ("Remind me in 2 weeks"),
 * gets the `portal-check-in` playbook: a draft until approved, then a send through the gate and Compliance. The
 * general "Touch base" task and a list's check-in give way to it for the same agent. It never reads how many buyers
 * an agent sent, and it never offers anything of value (RESPA).
 */
async function fromPortal(ctx: Ctx): Promise<Proposal[]> {
  if (!has(ctx.settings, "partners") || !portalOn() || !(await loPortalOn(ctx.user.id))) return [];
  const out: Proposal[] = [];
  const partners = (await partnerStore().partnersOf(ctx.user.id)).filter((p) => p.ownerUserId === ctx.user.id && p.status === "active" && p.partnerUserId && p.joinedAt);
  for (const p of partners.slice(0, 200)) {
    const c = ctx.contacts.get(p.agentContactId);
    if (!c || c.kind !== "agent" || c.locked) continue;
    if (p.settings?.checkInAfter && p.settings.checkInAfter > iso(ctx.now)) continue;
    const lastPortal = (await partnerStore().messages(p.id)).filter((m) => m.from === "lo").reduce<string>((a, m) => (m.at > a ? m.at : a), "");
    const last = [lastPortal, ctx.lastTouch.get(c.id) ?? "", p.joinedAt ?? ""].reduce((a, x) => (x > a ? x : a), "");
    const days = Math.floor((ctx.now.getTime() - Date.parse(last)) / DAY);
    if (!(days >= CHECK_IN_DAYS)) continue;
    const n = nameOf(c);
    out.push(fromPlaybook(ctx, "partner", pb(ctx, "portal-check-in"), c, { key: `portal:${p.id}`, title: PH.team.title(n), why: PH.team.why(days), score: 52, cooldownDays: CHECK_IN_DAYS }));
  }
  return out;
}

/** D101: how long since anything went out to someone, before a list's check-in (days). */
export const LIST_QUIET_DAYS = 30;
const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  return `${y}-W${String(Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / DAY + 1) / 7)).padStart(2, "0")}`;
};

/**
 * D101: the saved lists the loan officer gave a team member, each read again now (live) in their own book.
 * Partner: an agent check-in; Business Finder: a check-in or a lead follow-up; Pipeline: a loan-update task;
 * Marketing: one plan a month for the whole list; Coach: one practice call a week. Drafts unless the playbook is
 * approved; Compliance and the gate check every send. People someone already reached in 30 days wait.
 */
async function fromTeamLists(ctx: Ctx, busy: ReadonlySet<string>): Promise<Proposal[]> {
  const given = (ctx.settings.lists ?? []).slice(0, MAX_TEAM_LISTS);
  if (!given.length) return [];
  const out: Proposal[] = [];
  const taken = new Set(busy);
  const loans = await openLoansFor(ctx.user.id);
  const linked = new Set([...ctx.contacts.values()].map((c) => c.partnerUpdates?.agentContactId).filter(Boolean) as string[]);
  const daysSince = (id: string) => {
    const t = ctx.lastTouch.get(id);
    return t ? Math.floor((ctx.now.getTime() - Date.parse(t)) / DAY) : null;
  };
  for (const g of given) {
    const l = await listStore().get(g.listId).catch(() => null);
    if (!l || l.userId !== ctx.user.id) continue;
    const people = (await peopleIn(ctx.user, l.rule, LIST_WORK_CAP, ctx.now, { book: ctx.user.id }).catch(() => [] as Contact[])).filter((c) => c.ownerUserId === ctx.user.id && !c.locked);
    const agent: ListAgent = g.agent;
    if (agent === "marketing") {
      const clients = people.filter((c) => c.kind === "contact");
      if (clients.length) out.push(task("marketing", `list-mkt:${l.id}:${iso(ctx.now).slice(0, 7)}`, TL.title.marketing(l.name), TL.why.marketing(l.name, clients.length), 38, { kind: "plan", href: "/mlo/campaigns", cooldownDays: 28 }));
      continue;
    }
    if (agent === "coach") {
      const sc = scenarioById(coachScenarioFor(makeupOf(people, new Set(loans.keys()))) ?? "");
      if (sc) out.push(task("coach", `list-coach:${l.id}:${isoWeek(ctx.now)}`, TL.title.coach(l.name), TL.why.coach(l.name, sc.title, sc.practice.tryTo), 36, { kind: "plan", href: `/mlo/agents?practice=${sc.id}#practice`, cooldownDays: 6 }));
      continue;
    }
    // One person at a time: never in touch first, then the longest quiet.
    const due = people
      .filter((c) => !taken.has(c.id))
      .filter((c) => (agent === "partner" ? c.kind === "agent" && (!retrAgent(c) || linked.has(c.id)) : c.kind === "contact"))
      .filter((c) => (agent === "pipeline" ? loans.has(c.id) : (daysSince(c.id) ?? Infinity) >= LIST_QUIET_DAYS))
      .sort((a, b) => (daysSince(b.id) ?? Infinity) - (daysSince(a.id) ?? Infinity))
      .slice(0, LIST_MOVES_PER_RUN);
    for (const c of due) {
      taken.add(c.id);
      const n = nameOf(c);
      const key = `list:${l.id}:${agent}:${c.id}`;
      if (agent === "pipeline") out.push(task("pipeline", key, TL.title.pipeline(n), TL.why.pipeline(l.name), 50, { contactId: c.id, loanId: loans.get(c.id) ?? null, cooldownDays: 7 }));
      else if (agent === "partner") out.push(fromPlaybook(ctx, "partner", pb(ctx, "list-agent-check-in"), c, { key, title: TL.title.partner(n), why: TL.why.partner(l.name), score: 46, cooldownDays: LIST_QUIET_DAYS }));
      else if (c.relationship === "lead") out.push(fromPlaybook(ctx, "finder", pb(ctx, "list-lead-follow-up"), c, { key, title: TL.title.lead(n), why: TL.why.lead(l.name), score: 44, cooldownDays: 60 }));
      else out.push(fromPlaybook(ctx, "finder", pb(ctx, "check-in-email"), c, { key, title: TL.title.finder(n), why: TL.why.finder(l.name), score: 43, cooldownDays: 60 }));
    }
  }
  return out;
}

/** D102: most birthdays planned in one run (a busy day in a big book). */
export const BIRTHDAY_MAX = 100;

/**
 * D102 (owner 2026-12-02): everyone whose birthday is today in the loan officer's own time zone (Feb 29 on Feb 28 in a
 * year without one) gets the Marketing assistant's birthday email and text: a send when the playbook is approved, a
 * draft when not. Never anyone on hold, from a previous employer's list, on a do-not-call list, who said stop, or whose
 * latest message put them in a "reply personally" lane (a hard life event, a protected topic). Each channel only when
 * the contact rules allow it now or later today (quiet hours make a text wait for the next allowed hour), and texts only
 * when texting is set up. Agents get the same plain words (nothing of value, RESPA). The birthday itself is never sent
 * to a model; it never leaves this file except as "today". One email and one text a person a year (`sendMove` claims it).
 */
async function fromBirthdays(ctx: Ctx, day: string): Promise<Proposal[]> {
  const people = [...ctx.contacts.values()].filter((c) => isBirthdayOn(c.birthday, day) && !c.locked && c.provenance !== "prior_employer" && !c.dnc?.onList);
  if (!people.length) return [];
  const out: Proposal[] = [];
  const year = yearOf(day);
  // A channel that isn't set up plans nothing (so a birthday is never used up on a send that can't go).
  const texting = await textingReadyFor(ctx.user).catch(() => false);
  const email = (await emailReadyFor(ctx.user).catch(() => null))?.ready ?? false;
  for (const c of people.slice(0, BIRTHDAY_MAX)) {
    if (!c.firstName?.trim()) continue;
    const lane = await laneFor(ctx.user, c, ctx.now).catch(() => null);
    if (lane?.kind !== "work") continue;
    for (const channel of ["email", "text"] as const) {
      if (channel === "email" ? !c.email || !email : !c.phone || !texting) continue;
      // Today's caps are checked again at the send; quiet hours come back as a later time today.
      // D103: the loan officer's own birthday wording, or their custom birthday playbook on this channel in its place.
      const book = pb(ctx, BIRTHDAY_PLAYBOOKS[channel], channel);
      if (!book || book.channel !== channel) continue;
      const g = await gateFor(ctx.user, c, channel, book.purpose, ctx.now, { ignoreCaps: true }).catch(() => null);
      if (!g || (!g.allowed && !g.retryAt)) continue;
      const p = fromPlaybook(ctx, "marketing", book, c, { key: birthdayKey(channel, c.id, year), title: B.move.title(nameOf(c), channel), why: c.kind === "agent" ? B.move.whyAgent : B.move.why, score: 66, cooldownDays: 300 });
      // `until`: the loan officer's day it's for; an automatic send after that day is dropped (never a day late).
      out.push({ ...p, to: c.kind === "agent" ? "agent" : "client", until: day });
    }
  }
  return out;
}

/** D103: a custom playbook on a list (each person once they've been quiet) or on a date (once per person). */
export const customKey = (kind: "list" | "date", playbookId: string, contactId: string) => `${kind === "date" ? "pbd" : "pbl"}:${playbookId}:${contactId}`;
export const isDatedMove = (key: string) => key.startsWith("pbd:");
/** D103: a dated playbook is planned from its date for this many days (a missed morning run still catches it); then it's done. */
export const DATED_DAYS = 3;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * D103: the loan officer's own playbooks from Brainstorm with M8 that run from a list. `list`: each person on the list,
 * one at a time, once they've been quiet 30 days (the same pace as D101's lists). `date`: everyone on the list on the
 * date (in the loan officer's time zone), once per person (`sendMove` claims it). Never anyone on hold, from a previous
 * employer's list or on the do-not-call list; the audience must match (agents for an agent playbook). Drafts until the
 * playbook is approved; Compliance and the contact rules check every send.
 */
async function fromCustom(ctx: Ctx, day: string, busy: ReadonlySet<string>): Promise<Proposal[]> {
  const out: Proposal[] = [];
  const taken = new Set(busy);
  for (const p of ctx.book.filter((x) => x.custom && x.trigger && x.trigger.kind !== "event")) {
    const t = p.trigger!;
    if (t.kind === "event" || !t.listId) continue;
    if (t.kind === "date" && (!t.on || day < t.on || day > addDays(t.on, DATED_DAYS - 1))) continue;
    const l = await listById(ctx.user, t.listId).catch(() => null);
    if (!l) continue;
    const people = (await peopleIn(ctx.user, l.rule, LIST_WORK_CAP, ctx.now, { book: ctx.user.id }).catch(() => [] as Contact[])).filter((c) => c.ownerUserId === ctx.user.id && !c.locked && c.provenance !== "prior_employer" && !c.dnc?.onList && (p.to === "agent" ? c.kind === "agent" && !retrAgent(c) : c.kind === "contact"));
    const quiet = (c: Contact) => {
      const at = ctx.lastTouch.get(c.id);
      return !at || ctx.now.getTime() - Date.parse(at) >= LIST_QUIET_DAYS * DAY;
    };
    const due = t.kind === "date" ? people : people.filter((c) => !taken.has(c.id) && quiet(c)).slice(0, LIST_MOVES_PER_RUN);
    for (const c of due) {
      if (t.kind === "list") taken.add(c.id);
      const n = nameOf(c);
      const prop = fromPlaybook(ctx, p.agent, p, c, { key: customKey(t.kind, p.id, c.id), title: PB.move.title(p.label, n), why: t.kind === "date" ? PB.move.whyDate(p.label) : PB.move.whyList(l.name), score: t.kind === "date" ? 60 : 44, cooldownDays: t.kind === "date" ? 3650 : 60 });
      out.push(t.kind === "date" ? { ...prop, until: addDays(t.on!, DATED_DAYS - 1) } : prop);
    }
  }
  return out;
}

/** D102: a birthday move's id is fixed by its key, so two runs at once write one move, never two. */
const keyedId = (owner: string, key: string) => `mv_${createHash("sha256").update(`${owner}\n${key}`).digest("base64url").slice(0, 12)}`;

export const GIFT_RULES = {
  closing: "Your gift to your client. The agent may hand it over, but it can't replace or pay for the agent's own closing gift (that would cover their expense). Follow your sponsor's closing-gift policy.",
  holiday: "A thank-you, never payment for referrals: not tied to past or future business, and offered the same way to the agents you work with. Keep it modest and within any limit your sponsor sets.",
  lunch: "A business meeting with a real agenda (market update, financing programs, a buyer seminar). Not tied to referrals; keep it occasional and modest.",
} as const;

/** Gift lanes, each a request that waits for the loan officer's yes. */
async function giftIdeas(ctx: Ctx): Promise<Proposal[]> {
  if (!ctx.settings.gifts) return [];
  const out: Proposal[] = [];
  const spend = (agent: AgentKey, key: string, title: string, why: string, gift: "closing" | "holiday" | "lunch", contactId: string | null, loanId: string | null, score: number, cooldownDays: number): Proposal => ({ ...task(agent, key, title, why, score, { contactId, loanId, cooldownDays }), kind: "spend", gift, amountCents: null });
  // Closing gifts: loans that closed in the last two weeks.
  const loans = await pipelineStore().list(ctx.user.id).catch(() => []);
  for (const l of loans) {
    if (!l.closed || !l.contactId || l.dead) continue;
    if (ctx.now.getTime() - Date.parse(l.milestoneAt) > 14 * DAY) continue;
    const c = ctx.contacts.get(l.contactId);
    if (!c) continue;
    out.push(spend("pipeline", `gift-closing:${l.id}`, `Closing gift for ${nameOf(c)}`, GIFT_RULES.closing, "closing", c.id, l.id, 48, 3650));
  }
  // Holiday thank-yous (Nov 15 to Dec 20) and a monthly lunch idea, for agents who've worked a loan with you.
  const linked = new Set([...ctx.contacts.values()].map((c) => c.partnerUpdates?.agentContactId).filter(Boolean) as string[]);
  const agents = [...linked].map((id) => ctx.contacts.get(id)).filter((a): a is Contact => !!a && a.kind === "agent" && !a.locked);
  const md = iso(ctx.now).slice(5, 10);
  const y = ctx.now.getUTCFullYear();
  if (md >= "11-15" && md <= "12-20") for (const a of agents) out.push(spend("partner", `gift-holiday:${a.id}:${y}`, `Holiday thank-you for ${nameOf(a)}`, GIFT_RULES.holiday, "holiday", a.id, null, 44, 300));
  const month = iso(ctx.now).slice(0, 7);
  const quiet = agents.filter((a) => { const t = ctx.lastTouch.get(a.id); return !t || ctx.now.getTime() - Date.parse(t) > 30 * DAY; }).slice(0, 2);
  for (const a of quiet) out.push(spend("partner", `gift-lunch:${a.id}:${month}`, `Lunch meeting with ${nameOf(a)}`, GIFT_RULES.lunch, "lunch", a.id, null, 42, 28));
  return out;
}

function relocationPlan(ctx: Ctx): Proposal[] {
  if (!has(ctx.settings, "relocation")) return [];
  const month = iso(ctx.now).slice(0, 7);
  const steps = [
    "Ask two brokerages in your area who runs their relocation desk, and introduce yourself to that person.",
    "List three larger employers near you that hire from out of state; find their HR or talent lead and offer a short homebuying session for new hires (no gifts, no payment for referrals).",
    "Check whether your sponsoring company is on any relocation company's lender list; many relocation companies use their own lender, so ask before you invest time.",
    "Add the relocation contacts you meet as agents or contacts here, so the Partner keeps the touch going.",
  ];
  return [task("finder", `relocation:${month}`, "This month's relocation plan", steps.map((s, i) => `${i + 1}. ${s}`).join("\n"), 40, { kind: "plan", cooldownDays: 28 })];
}

/** Every proposal for today, before Compliance and de-duplication. */
export async function proposeAll(user: User, settings: TeamSettings, now: Date): Promise<Proposal[]> {
  const { contacts } = await listAll({ ownerUserId: user.id });
  const mine = contacts.filter((c) => c.ownerUserId === user.id);
  // D87.4: every touch in 400 days, page by page (one read used to stop at the newest 5,000).
  const { touches } = await allSince(user.id, iso(new Date(now.getTime() - 400 * DAY)));
  const lastTouch = new Map<string, string>();
  for (const t of touches) if ((lastTouch.get(t.contactId) ?? "") < t.at) lastTouch.set(t.contactId, t.at);
  const book = await playbooksFor(user.id);
  const ctx: Ctx = { user, settings, now, contacts: new Map(mine.map((c) => [c.id, c])), lastTouch, values: teamValues(user, settings), book };
  const { cards } = await todayFor(user, now, { ownOnly: true }).catch(() => ({ cards: [] as TodayCard[] }));
  const listings = await teamStore().listings(user.id);
  const marketing = await marketingIdeas(ctx, task).catch(() => []);
  const business = await businessIdeas(user, now, task).catch(() => []);
  // D62: the LOA's file work across open loans (deadlines, drafts to send, conditions for you).
  // D70: a prepared message waiting for Approve is a "draft" move that opens the LOA's approval queue.
  const loa = (await loaTasks(user, now).catch(() => [])).slice(0, 12).map((t) => task("loa", `loa:${t.loanId}:${t.title}`, `${t.borrower}: ${t.title}`, t.why, t.urgent ? 70 : 40, { loanId: t.loanId, href: t.href, cooldownDays: 1, ...(t.kind === "draft" ? { kind: "draft" as const } : {}) }));
  // D102: birthdays today, in the loan officer's own time zone (on unless they turned it off in Set up your team).
  const day = dayIn(await zoneFor(user).catch(() => "America/Los_Angeles"), now);
  const birthdays = settings.birthdays !== false ? await fromBirthdays(ctx, day).catch(() => [] as Proposal[]) : [];
  // D113: Agent M8 partners first: their check-in takes the place of the general "Touch base" for the same agent.
  const portal = await fromPortal(ctx).catch(() => [] as Proposal[]);
  const portalAgents = new Set(portal.map((p) => p.contactId).filter(Boolean) as string[]);
  const partnerMoves = fromPartners(ctx, listings).filter((p) => !(p.key.startsWith("partner:") && p.contactId && portalAgents.has(p.contactId)));
  const base = [...loa, ...fromCards(ctx, cards), ...portal, ...partnerMoves, ...relocationPlan(ctx), ...(await giftIdeas(ctx)), ...marketing, ...business, ...birthdays];
  // D101: lists given to the team, after everything else: someone already in today's plan, or with a move still
  // waiting for the loan officer, isn't added again from a list.
  // The Partner's general "Touch base" task gives way to a list's check-in for the same agent (the list is the loan
  // officer's own ask, and it carries a message).
  const generic = (p: Proposal) => p.agent === "partner" && p.key.startsWith("partner:");
  const waiting = await teamStore().moves(user.id, { status: "open", limit: 500 }).catch(() => [] as Move[]);
  // A gift or lunch idea (a spend that waits for a yes) is not a message, so it doesn't hold a check-in back.
  const reaches = (k: { kind: string }) => k.kind !== "spend";
  const busy = new Set([...base.filter((p) => !generic(p) && reaches(p)).map((p) => p.contactId), ...waiting.filter(reaches).map((m) => m.contactId)].filter(Boolean) as string[]);
  const fromLists = await fromTeamLists(ctx, busy);
  const covered = new Set(fromLists.map((p) => p.contactId).filter(Boolean) as string[]);
  // D103: the loan officer's own list and date playbooks, last (a list one skips anyone already in today's plan).
  const custom = await fromCustom(ctx, day, new Set([...busy, ...covered])).catch(() => [] as Proposal[]);
  return [...base.filter((p) => !(generic(p) && p.contactId && covered.has(p.contactId))), ...fromLists, ...custom];
}

export type RunResult = { proposed: number; added: number; held: number; sent: number; waiting: number };

/** Plan the day: propose, review, de-duplicate and store. Sends go out in sendDueMoves. */
export async function runTeam(user: User, now = new Date(), opts: { send?: boolean } = {}): Promise<RunResult> {
  const store = teamStore();
  const settings = await store.settings(user.id);
  const out: RunResult = { proposed: 0, added: 0, held: 0, sent: 0, waiting: 0 };
  if (!settings.enabled || !teamOn()) return out;
  const props = await proposeAll(user, settings, now);
  out.proposed = props.length;
  for (const p of props) {
    const prev = await store.moveByKey(user.id, p.key);
    if (prev && (prev.status === "open" || now.getTime() - Date.parse(prev.updatedAt) < p.cooldownDays * DAY)) continue;
    // D84: a lead-source move whose wording Compliance won't pass is never saved.
    if (p.key.startsWith("lead-source:") && !reviewMove(p, p.to).ok) {
      out.held++;
      continue;
    }
    let kind = p.kind;
    let note = "";
    // An LOA draft carries no message here: it's checked when it's sent from the LOA's queue.
    if ((kind === "send" || kind === "draft") && !(p.agent === "loa" && !p.body)) {
      const r = reviewMessage(p.body, p.subject, p.to);
      if (!r.ok) {
        kind = "task";
        note = `Compliance held the message: it ${r.reason}.`;
        out.held++;
      }
    }
    const { to: _to, cooldownDays: _cd, ...rest } = p;
    void _to;
    void _cd;
    await store.putMove({ ...rest, kind, id: isBirthdayMove(p.key) || isDatedMove(p.key) ? keyedId(user.id, p.key) : `mv_${randomBytes(9).toString("base64url")}`, ownerUserId: user.id, status: "open", note, createdAt: iso(now), updatedAt: iso(now) });
    out.added++;
  }
  await store.putSettings({ ...settings, lastRunAt: iso(now) });
  if (opts.send) {
    const s = await sendDueMoves(user, now);
    out.sent = s.sent;
    out.waiting = s.waiting;
  }
  return out;
}

export type Senders = {
  text: (actor: User, contactId: string, body: string, purpose: Playbook["purpose"], now: Date) => Promise<SendOutcome>;
  email: (actor: User, contactId: string, subject: string, body: string, purpose: Playbook["purpose"], now: Date) => Promise<SendOutcome>;
};
export const realSenders: Senders = {
  text: (a, c, b, p, now) => sendText(a, c, b, p, null, now, { origin: "agent" }),
  email: (a, c, s, b, p, now) => sendEmail(a, c, s, b, p, now, undefined, { origin: "agent" }),
};

/**
 * Send one move's message through Compliance and the contact rules. D102: a birthday note is checked as strictly as a
 * message to an agent, goes out only on the day when the team sends it (`auto`), waits for quiet hours without using
 * up the year, and is claimed once per person, channel and year before it goes (two runs never both send it).
 */
export async function sendMove(user: User, m: Move, now: Date, senders: Senders = realSenders, opts: { auto?: boolean } = {}): Promise<{ ok: true } | { ok: false; error: string; wait?: boolean; drop?: boolean }> {
  // D103: the loan officer's own playbook (their wording, or one of their own).
  const p = await playbookFor(m.ownerUserId, m.playbookId);
  if (!p || !m.contactId || !m.channel) return { ok: false, error: "Nothing to send." };
  const bday = isBirthdayMove(m.key);
  const r = reviewMessage(m.body, m.subject, bday ? "agent" : strictAudience(p));
  if (!r.ok) return { ok: false, error: `Compliance held it: it ${r.reason}.` };
  if (isDatedMove(m.key)) {
    // D103: a dated playbook goes once per person, never after its days, and quiet hours wait without using it up.
    if (opts.auto && m.until && dayIn(await zoneFor(user).catch(() => "America/Los_Angeles"), now) > m.until) return { ok: false, error: PB.move.late, drop: true };
    const c = await contactStore().get(m.contactId);
    if (!c) return { ok: false, error: "No such contact." };
    const g = await gateFor(user, c, m.channel, p.purpose, now);
    if (!g.allowed) return { ok: false, error: g.reasons[0] ?? "Not allowed right now.", ...(g.retryAt && Date.parse(g.retryAt) > now.getTime() ? { wait: true } : {}) };
    if (!(await automationStore().claim({ key: m.key, ownerUserId: m.ownerUserId, recipeId: "playbook", contactId: m.contactId, loanId: null, outcome: m.channel, at: now.toISOString() }))) return { ok: false, error: PB.move.already, drop: true };
  }
  if (bday) {
    if (opts.auto && m.until && dayIn(await zoneFor(user).catch(() => "America/Los_Angeles"), now) > m.until) return { ok: false, error: B.move.late, drop: true };
    const c = await contactStore().get(m.contactId);
    if (!c) return { ok: false, error: "No such contact." };
    const g = await gateFor(user, c, m.channel, p.purpose, now);
    if (!g.allowed) return { ok: false, error: g.reasons[0] ?? "Not allowed right now.", ...(g.retryAt && Date.parse(g.retryAt) > now.getTime() ? { wait: true } : {}) };
    // Not set up (or a mailbox needing a reconnect): it says so, and this year's note isn't used up.
    const ready = m.channel === "email" ? (await emailReadyFor(user).catch(() => null))?.ready ?? false : await textingReadyFor(user).catch(() => false);
    if (!ready) return { ok: false, error: B.move.notReady(m.channel) };
    if (!(await automationStore().claim({ key: m.key, ownerUserId: m.ownerUserId, recipeId: "birthday", contactId: m.contactId, loanId: null, outcome: m.channel, at: now.toISOString() }))) return { ok: false, error: B.move.already, drop: true };
  }
  const res = m.channel === "text" ? await senders.text(user, m.contactId, m.body, p.purpose, now) : await senders.email(user, m.contactId, m.subject, m.body, p.purpose, now);
  if (res.ok) return { ok: true };
  if (res.retryAt && Date.parse(res.retryAt) > now.getTime()) return { ok: false, error: res.error, wait: true };
  return { ok: false, error: res.error };
}

/** D103: the move's words are the approved playbook's words, filled in for this person, exactly. */
export async function exactlyApproved(p: Playbook, m: Pick<Move, "contactId" | "subject" | "body" | "channel">, values: Record<string, string>): Promise<boolean> {
  if (!m.contactId || m.channel !== p.channel) return false;
  const c = await contactStore().get(m.contactId);
  if (!c) return false;
  const v = { ...values, first: c.firstName?.trim() ?? "" };
  return fillPlaybook(p.body, v) === m.body && (p.channel === "text" ? !m.subject : fillPlaybook(p.subject, v) === m.subject);
}

/** Approved-playbook sends that are due, within the daily cap. */
export async function sendDueMoves(user: User, now = new Date(), senders: Senders = realSenders): Promise<{ sent: number; waiting: number; refused: number }> {
  const store = teamStore();
  const settings = await store.settings(user.id);
  const out = { sent: 0, waiting: 0, refused: 0 };
  if (!settings.enabled || !teamOn()) return out;
  const today = iso(now).slice(0, 10);
  const sentToday = (await store.moves(user.id, { status: "sent", since: `${today}T00:00:00.000Z` })).filter((m) => m.kind === "send").length;
  let budget = Math.max(0, settings.dailySends - sentToday);
  const values = teamValues(user, settings);
  for (const m of await store.moves(user.id, { status: "open" })) {
    if (m.kind !== "send") continue;
    const p = await playbookFor(user.id, m.playbookId);
    // Approval was taken back (or the text changed): back to a draft for the loan officer.
    if (!p || !approved(settings, p)) {
      await store.putMove({ ...m, kind: "draft", note: "Waiting for you: the playbook isn't approved.", updatedAt: iso(now) });
      continue;
    }
    // D103 hard rule: the team only ever sends the exact approved words (filled in for this person). A move planned from
    // other words (edited, or approved again since) waits for the loan officer.
    if (!(await exactlyApproved(p, m, values))) {
      await store.putMove({ ...m, kind: "draft", note: PB.move.changed, updatedAt: iso(now) });
      continue;
    }
    if (budget <= 0) {
      // D102: a birthday is today only: past the daily cap it becomes a draft for the loan officer, not a send tomorrow.
      // D103: the same for a dated playbook (its days are short).
      if (isBirthdayMove(m.key) || isDatedMove(m.key)) await store.putMove({ ...m, kind: "draft", note: B.move.capped, updatedAt: iso(now) });
      out.waiting++;
      continue;
    }
    const r = await sendMove(user, m, now, senders, { auto: true });
    if (r.ok) {
      await store.putMove({ ...m, status: "sent", note: isBirthdayMove(m.key) ? B.move.sent : `Sent by your ${m.agent === "partner" ? "Partner" : m.agent === "marketing" ? "Marketing assistant" : m.agent === "pipeline" ? "Pipeline assistant" : "Business Finder"} from an approved playbook.`, updatedAt: iso(now) });
      out.sent++;
      budget--;
    } else if (r.drop) {
      // D102: the day passed, or this year's note on this channel already went: nothing to do.
      await store.putMove({ ...m, status: "dismissed", note: r.error, updatedAt: iso(now) });
    } else if (r.wait) {
      await store.putMove({ ...m, note: `Waiting: ${r.error}`, updatedAt: m.updatedAt });
      out.waiting++;
    } else {
      await store.putMove({ ...m, kind: "task", note: `Not sent: ${r.error}`, updatedAt: iso(now) });
      out.refused++;
    }
  }
  if (out.sent || out.refused) await accountStore().audit({ at: iso(now), actor: user.email, action: "team.send", detail: out });
  return out;
}
