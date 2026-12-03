/**
 * lib/agents/lists.ts — lists given to a team member (D101). SERVER-ONLY.
 *
 * On /mlo/agents/setup, "Lists for your team", the loan officer asks M8 for a
 * list in plain words (the same D80 ask: the request alone goes to the model,
 * never a contact), edits the rule as chips, saves it as a D78 list (so it also
 * shows on Contacts), and gives it to one team member, chosen by what's in it:
 *
 *  - agents → Partner (a check-in from an approved playbook, or a draft);
 *  - past clients, sphere or leads → Business Finder (a check-in or a lead
 *    follow-up) or Marketing (a monthly plan for the whole list: a campaign or
 *    cards, nothing spent or sent by itself);
 *  - people with a loan in progress → Pipeline (a loan-update task);
 *  - the Coach, for call practice, only when a practice call fits the list.
 *
 * The assignment lives in the team settings (`TeamSettings.lists`). The list is
 * live: the sweep runs its rule again each time (lib/agents/runner.ts
 * `fromTeamLists`), in the loan officer's own book only. Everything stays a
 * draft or a task unless the playbook is approved, and every send still goes
 * through Compliance, the contact rules (the gate) and the daily cap.
 *
 * RETR: an agent whose record came from a RETR-looking file, or holds
 * production numbers, is never worked from a list unless one of the loan
 * officer's own clients' loans links them. Production numbers are never read.
 */
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { cleanRule, ruleQuery, type ListRule } from "@/lib/contacts/filter";
import { isRetrFile } from "@/lib/contacts/guess";
import { listById, listsFor, MAX_LIST_PEOPLE, peopleIn, type ListRef } from "@/lib/contacts/lists";
import { bookOf } from "@/lib/contacts/service";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { gateFor } from "@/lib/messaging/service";
import { pipelineStore } from "@/lib/pipeline/store";
import { teamListsCopy as T } from "@/lib/content/team-lists";
import { scenarioById } from "./practice";
import { teamStore, type TeamList } from "./store";
import type { AgentKey } from "./team";
import { isVendorSourced } from "@/lib/finder/vendor-guard";

export const LIST_AGENTS = ["partner", "finder", "marketing", "pipeline", "coach"] as const satisfies readonly AgentKey[];
export type ListAgent = (typeof LIST_AGENTS)[number];
export const isListAgent = (v: unknown): v is ListAgent => (LIST_AGENTS as readonly unknown[]).includes(v);

/** Lists the team works at once. */
export const MAX_TEAM_LISTS = 10;
/** People one list is read for in a sweep, and the most moves one list adds in a sweep. */
export const LIST_WORK_CAP = 300;
export const LIST_MOVES_PER_RUN = 25;
/** People the preview checks against the contact rules for "N of these can be texted today". */
export const PREVIEW_GATE_CAP = 50;
/** People read to see what's in a list (agents, clients, leads, loans in progress). */
const MAKEUP_READ = 500;

export type Makeup = { total: number; agents: number; clients: number; leads: number; inProgress: number };

/** What's in a list, from the people it finds and the open loans in the book. Pure. */
export function makeupOf(people: readonly Pick<Contact, "id" | "kind" | "relationship">[], openLoanContacts: ReadonlySet<string>): Makeup {
  const m: Makeup = { total: people.length, agents: 0, clients: 0, leads: 0, inProgress: 0 };
  for (const c of people) {
    if (c.kind === "agent") m.agents++;
    else if (c.relationship === "lead") m.leads++;
    else m.clients++;
    if (c.kind === "contact" && openLoanContacts.has(c.id)) m.inProgress++;
  }
  return m;
}

/** The practice call that fits a list, or null (agents lists have none: the expired-listing call is for listing lists). */
export function coachScenarioFor(m: Makeup): string | null {
  if (!m.total || m.agents) return null;
  if (m.leads && m.leads >= m.clients) return "coach-new-lead";
  if (m.clients) return "coach-past-client";
  return null;
}

/**
 * Who may take a list, best first, by what's in it. Pure. Agents go to the
 * Partner only; people to the Business Finder and Marketing; Pipeline when
 * someone in it has a loan in progress (first when most do); the Coach only
 * when a practice call fits. An empty list fits nobody yet.
 */
export function membersFor(m: Makeup): ListAgent[] {
  if (!m.total) return [];
  if (m.agents) return ["partner"];
  const out: ListAgent[] = [];
  const mostlyLoans = m.inProgress * 2 >= m.total;
  if (mostlyLoans) out.push("pipeline");
  out.push("finder", "marketing");
  if (m.inProgress && !mostlyLoans) out.push("pipeline");
  if (coachScenarioFor(m)) out.push("coach");
  return out;
}

/** The contacts with a loan in progress in a book (open, not closed, not dead), each with its loan. */
export async function openLoansFor(owner: string): Promise<Map<string, string>> {
  const loans = await pipelineStore().list(owner).catch(() => []);
  const out = new Map<string, string>();
  for (const l of loans) if (l.contactId && !l.closed && !l.dead && !out.has(l.contactId)) out.set(l.contactId, l.id);
  return out;
}

/** An agent's record came from a RETR-looking file or holds production numbers (never used unless your own loan links them). */
export function retrAgent(c: Contact): boolean {
  if (c.kind !== "agent") return false;
  if (isRetrFile(String(c.source ?? "").replace(/^import:\s*/i, ""), [])) return true;
  // D106: added from Agent Finder with facts from the loan officer's RETR, MMI or Modex feed.
  if (isVendorSourced(c)) return true;
  const a = c.agent;
  return !!a && [a.units, a.volume, a.buyerUnits, a.listingUnits, a.avgPrice].some((v) => typeof v === "number");
}

/** The book a viewer's lists run in for the team: their own (an assistant's: the loan officer's). */
export const teamBookOf = (user: User) => bookOf(user) ?? user.id;

export type PreviewPerson = { id: string; name: string; kind: "contact" | "agent"; relationship: string; city: string | null };
export type Preview = { total: number; first: PreviewPerson[]; textable: number; checked: number; makeup: Makeup; members: ListAgent[] };

const nameOf = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || T.noName;

/**
 * The live count, the first few people and how many of the first
 * PREVIEW_GATE_CAP the contact rules allow a text to today (the gate, the
 * same check a send runs). Nothing is sent and nobody changes.
 */
export async function previewRule(user: User, raw: ListRule, now = new Date()): Promise<Preview> {
  const rule = cleanRule(raw);
  const book = teamBookOf(user);
  const empty: Preview = { total: 0, first: [], textable: 0, checked: 0, makeup: makeupOf([], new Set()), members: [] };
  if (user.status !== "active") return empty;
  const page = await contactStore().list({ ownerUserId: book, rule, now, limit: 5 });
  const people = await peopleIn(user, rule, MAKEUP_READ, now, { book });
  const loans = await openLoansFor(book);
  const makeup = { ...makeupOf(people, new Set(loans.keys())), total: page.total };
  let textable = 0;
  const check = people.slice(0, PREVIEW_GATE_CAP);
  // Ten at a time: each check reads the person's permission log and recent messages.
  for (let i = 0; i < check.length; i += 10) {
    const ds = await Promise.all(check.slice(i, i + 10).map((c) => gateFor(user, c, "text", "marketing", now).catch(() => null)));
    textable += ds.filter((d) => d && (d.allowed || d.retryAt)).length;
  }
  return {
    total: page.total,
    first: page.contacts.slice(0, 5).map((c) => ({ id: c.id, name: nameOf(c), kind: c.kind, relationship: c.relationship, city: c.city })),
    textable,
    checked: check.length,
    makeup,
    members: membersFor(makeup),
  };
}

/** What's in a saved list right now, and who may take it. */
export async function fitFor(user: User, l: Pick<ListRef, "rule">, now = new Date()): Promise<{ makeup: Makeup; members: ListAgent[] }> {
  const book = teamBookOf(user);
  const people = await peopleIn(user, l.rule, MAKEUP_READ, now, { book });
  const loans = await openLoansFor(book);
  const makeup = makeupOf(people, new Set(loans.keys()));
  return { makeup, members: membersFor(makeup) };
}

type Done = { ok: true } | { ok: false; error: string };

/**
 * Give a saved list to a team member (or move it to another). Only the loan
 * officer whose team it is: assistants can't (D54 gives them no team of
 * their own). The list must be one of theirs and the member must fit what's
 * in it, checked here on the server.
 */
export async function assignList(user: User, listId: string, agent: string, now = new Date()): Promise<Done> {
  if (user.status !== "active") return { ok: false, error: T.errors.signIn };
  if (user.role === "assistant") return { ok: false, error: T.errors.assistant };
  if (!isListAgent(agent)) return { ok: false, error: T.errors.member };
  if (!/^lst_[A-Za-z0-9_-]{6,40}$/.test(listId)) return { ok: false, error: T.errors.notYours };
  const l = await listById(user, listId);
  if (!l || l.builtIn) return { ok: false, error: T.errors.notYours };
  const fit = await fitFor(user, l, now);
  if (!fit.members.includes(agent)) return { ok: false, error: fit.members.length ? T.errors.noFit(T.member[agent]) : T.errors.empty };
  const store = teamStore();
  const s = await store.settings(user.id);
  const others = (s.lists ?? []).filter((x) => x.listId !== listId);
  if (others.length >= MAX_TEAM_LISTS) return { ok: false, error: T.errors.tooMany(MAX_TEAM_LISTS) };
  const row: TeamList = { listId, agent, at: now.toISOString(), by: user.email };
  await store.putSettings({ ...s, lists: [...others, row], updatedAt: now.toISOString() });
  await accountStore().audit({ at: now.toISOString(), actor: user.email, action: "team.list.assign", detail: { list: listId, agent } });
  return { ok: true };
}

/** Stop: the team member stops working the list. The list itself stays (it's still on Contacts). */
export async function unassignList(user: User, listId: string, now = new Date()): Promise<Done> {
  if (user.status !== "active") return { ok: false, error: T.errors.signIn };
  if (user.role === "assistant") return { ok: false, error: T.errors.assistant };
  const store = teamStore();
  const s = await store.settings(user.id);
  if (!(s.lists ?? []).some((x) => x.listId === listId)) return { ok: false, error: T.errors.notGiven };
  await store.putSettings({ ...s, lists: (s.lists ?? []).filter((x) => x.listId !== listId), updatedAt: now.toISOString() });
  await accountStore().audit({ at: now.toISOString(), actor: user.email, action: "team.list.stop", detail: { list: listId } });
  return { ok: true };
}

export type GivenRow = { listId: string; name: string; agent: ListAgent; total: number; members: ListAgent[]; gone: boolean; at: string; query: string };
export type OpenRow = { listId: string; name: string; total: number; members: ListAgent[] };

/** The setup page's rows: lists given to the team (live counts), then the loan officer's other saved lists. */
export async function teamListRows(user: User, now = new Date()): Promise<{ given: GivenRow[]; others: OpenRow[] }> {
  if (user.status !== "active") return { given: [], others: [] };
  const s = await teamStore().settings(teamOwnerOf(user));
  const lists = (await listsFor(user)).filter((l) => !l.builtIn);
  const given: GivenRow[] = [];
  for (const g of s.lists ?? []) {
    const l = lists.find((x) => x.id === g.listId);
    if (!l) {
      given.push({ listId: g.listId, name: T.goneName, agent: g.agent, total: 0, members: [], gone: true, at: g.at, query: "" });
      continue;
    }
    const fit = await fitFor(user, l, now);
    const total = (await contactStore().list({ ownerUserId: teamBookOf(user), rule: l.rule, now, limit: 1 })).total;
    given.push({ listId: l.id, name: l.name, agent: g.agent, total: Math.min(total, MAX_LIST_PEOPLE), members: fit.members, gone: false, at: g.at, query: ruleQuery(l.rule) });
  }
  const others: OpenRow[] = [];
  for (const l of lists.filter((x) => !(s.lists ?? []).some((g) => g.listId === x.id)).slice(0, MAX_TEAM_LISTS)) {
    const fit = await fitFor(user, l, now);
    others.push({ listId: l.id, name: l.name, total: fit.makeup.total, members: fit.members });
  }
  return { given, others };
}

/** Whose team settings a viewer reads on the setup page (their own; assistants see their own, which runs nothing). */
const teamOwnerOf = (user: User) => user.id;

/** The practice scenario's title for a list (for the Coach's move). */
export const scenarioTitle = (id: string | null) => (id ? (scenarioById(id)?.title ?? null) : null);
