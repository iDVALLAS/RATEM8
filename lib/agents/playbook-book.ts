/**
 * lib/agents/playbook-book.ts — each loan officer's own playbooks (D103). SERVER-ONLY.
 *
 *  - `playbooksFor(owner)`: the built-in playbooks with the loan officer's own wording where they edited one, then the
 *    playbooks they added from Brainstorm with M8. The team plans, drafts and sends from these.
 *  - Edit (`savePlaybookWords`): the words are checked as a send would check them (lib/agents/playbook-rules.ts) and
 *    refused with the plain reason. Saving takes the approval away: the team only ever sends the exact text the loan
 *    officer approved (the approval is the hash of the words, D54), so new words wait for a new approval.
 *  - "Put back the original" (`resetPlaybook`) and Remove (`removePlaybook`, custom ones) also take the approval away.
 *  - Add (`addCustomPlaybook`): an idea from Brainstorm with M8, checked again here (it came from the page), unapproved.
 *  - When a custom one runs (`setPlaybookTrigger`): a list (and a date) of the loan officer's own.
 * Only the loan officer whose team it is: an assistant has no team of their own (D54), so every change refuses them.
 * Rows are kept per owner (lib/agents/playbook-store.ts); a playbook id from the page is checked against the owner's.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { accountStore, type User } from "@/lib/accounts/store";
import { listById, listsFor, type ListRef } from "@/lib/contacts/lists";
import { AGENT_KEYS, AGENTS, type AgentKey } from "./team";
import { teamStore } from "./store";
import { MAX_CUSTOM_PLAYBOOKS, playbookStore, type PlaybookRow } from "./playbook-store";
import { checkPlaybook, fieldValues, signOffFor, type PbWords } from "./playbook-rules";
import { eventAudience, eventOfBuiltIn, EVENT_PLAYBOOK, isCustomId, PB_EVENTS, playbookById, playbookVersion, PLAYBOOKS, type Playbook, type PbEvent, type PbTrigger } from "./playbooks";
import { playbookCopy as C } from "@/lib/content/playbooks";

const iso = (d: Date) => d.toISOString();
type Done = { ok: true } | { ok: false; error: string };

/** Who may change playbooks: an active account that isn't an assistant (D54: assistants have no team of their own). */
export const canEditPlaybooks = (u: Pick<User, "role" | "status">) => u.status === "active" && u.role !== "assistant";

const fromRow = (r: PlaybookRow): Playbook => ({ id: r.id, agent: r.agent, label: r.label, when: r.when, channel: r.channel, to: r.to, purpose: r.purpose, subject: r.subject, body: r.body, custom: true, trigger: r.trigger });

/** The words a custom playbook's "When" line reads. */
export function whenOf(t: PbTrigger | null | undefined, lists: Pick<ListRef, "id" | "name">[] = []): string {
  if (!t) return C.listWhen;
  if (t.kind === "event") return C.events[t.event] ?? C.listWhen;
  const name = lists.find((l) => l.id === t.listId)?.name ?? null;
  if (t.kind === "list") return name ? C.trigger.list(name) : C.trigger.listNone;
  return name && t.on ? C.trigger.date(longDate(t.on), name) : C.trigger.dateNone;
}
export const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Every playbook this loan officer's team works from: built-ins (their wording where edited), then their own. */
export async function playbooksFor(owner: string): Promise<Playbook[]> {
  const rows = await playbookStore().forOwner(owner).catch(() => [] as PlaybookRow[]);
  const edits = new Map(rows.filter((r) => !r.custom).map((r) => [r.id, r]));
  const built = PLAYBOOKS.map((p) => {
    const e = edits.get(p.id);
    return e ? { ...p, subject: p.channel === "email" ? e.subject : "", body: e.body, edited: true } : { ...p };
  });
  return [...built, ...rows.filter((r) => r.custom && isCustomId(r.id)).map(fromRow)];
}

/** One playbook as this loan officer's team would use it, or null. */
export async function playbookFor(owner: string, id: string | null | undefined): Promise<Playbook | null> {
  if (!id) return null;
  const base = playbookById(id);
  if (!base && !isCustomId(id)) return null;
  const row = await playbookStore().get(owner, id).catch(() => null);
  if (base) return row && !row.custom ? { ...base, subject: base.channel === "email" ? row.subject : "", body: row.body, edited: true } : { ...base };
  return row && row.custom ? fromRow(row) : null;
}

/**
 * D103: the playbook the team uses for one of its own triggers: a custom playbook the loan officer added on that
 * trigger (the newest; for a birthday, the one on that channel) takes the place of the built-in one.
 */
export function forTrigger(book: readonly Playbook[], builtInId: string, channel?: Playbook["channel"]): Playbook | null {
  const event = eventOfBuiltIn(builtInId);
  if (event) {
    const mine = book.filter((p) => p.custom && p.trigger?.kind === "event" && p.trigger.event === event && (event !== "birthday" || !channel || p.channel === channel));
    if (mine.length) return mine[mine.length - 1];
  }
  return book.find((p) => p.id === builtInId) ?? null;
}

/** The custom playbook already on an event trigger (and channel, for a birthday), if any. */
const takenBy = (book: readonly Playbook[], event: PbEvent, channel: Playbook["channel"], except?: string) => book.find((p) => p.custom && p.id !== except && p.trigger?.kind === "event" && p.trigger.event === event && (event !== "birthday" || p.channel === channel)) ?? null;

async function dropApproval(owner: string, id: string, now: Date): Promise<void> {
  const s = await teamStore().settings(owner);
  if (!(id in s.playbooks)) return;
  const playbooks = { ...s.playbooks };
  delete playbooks[id];
  await teamStore().putSettings({ ...s, playbooks, updatedAt: iso(now) });
}

/** The words, checked with this loan officer's own values and sign-off. */
export async function checkFor(user: User, p: Playbook, words: PbWords) {
  const s = await teamStore().settings(user.id);
  return checkPlaybook(p, words, fieldValues(user, s.area), signOffFor(user));
}

/** Edit: save new words for a built-in or custom playbook. Checked like a send; the approval is taken away. */
export async function savePlaybookWords(user: User, id: string, words: PbWords, now = new Date()): Promise<Done> {
  if (!canEditPlaybooks(user)) return { ok: false, error: C.write.assistant };
  const p = await playbookFor(user.id, id);
  if (!p) return { ok: false, error: C.errors.notYours };
  const r = await checkFor(user, p, words);
  if (!r.ok) return { ok: false, error: C.edit.refused(r.reason) };
  const store = playbookStore();
  const base = playbookById(id);
  if (base && base.subject === r.subject && base.body === r.body) {
    // The built-in words, typed back in: the same as Put back the original.
    await store.remove(user.id, id);
  } else {
    const prev = await store.get(user.id, id);
    if (prev && prev.subject === r.subject && prev.body === r.body) return { ok: true };
    const row: PlaybookRow = prev
      ? { ...prev, subject: r.subject, body: r.body, updatedAt: iso(now), by: user.email }
      : { ownerUserId: user.id, id, custom: false, agent: p.agent, label: p.label, when: p.when, channel: p.channel, to: p.to, purpose: p.purpose, subject: r.subject, body: r.body, trigger: null, createdAt: iso(now), updatedAt: iso(now), by: user.email };
    await store.put(row);
  }
  await dropApproval(user.id, id, now);
  const after = await playbookFor(user.id, id);
  await accountStore().audit({ at: iso(now), actor: user.email, action: "team.playbook.edit", detail: { id, version: after ? playbookVersion(after) : "" } });
  return { ok: true };
}

/** Put back the original (built-ins only). The approval is taken away too. */
export async function resetPlaybook(user: User, id: string, now = new Date()): Promise<Done> {
  if (!canEditPlaybooks(user)) return { ok: false, error: C.write.assistant };
  if (!playbookById(id)) return { ok: false, error: C.errors.notYours };
  await playbookStore().remove(user.id, id);
  await dropApproval(user.id, id, now);
  await accountStore().audit({ at: iso(now), actor: user.email, action: "team.playbook.reset", detail: { id } });
  return { ok: true };
}

/** Remove a custom playbook. Its approval goes with it. */
export async function removePlaybook(user: User, id: string, now = new Date()): Promise<Done> {
  if (!canEditPlaybooks(user)) return { ok: false, error: C.write.assistant };
  if (!isCustomId(id)) return { ok: false, error: C.errors.notYours };
  const row = await playbookStore().get(user.id, id);
  if (!row || !row.custom) return { ok: false, error: C.errors.notYours };
  await playbookStore().remove(user.id, id);
  await dropApproval(user.id, id, now);
  await accountStore().audit({ at: iso(now), actor: user.email, action: "team.playbook.remove", detail: { id } });
  return { ok: true };
}

/** An idea from Brainstorm with M8, as the page sends it back. Checked again in full here. */
export const IdeaSchema = z
  .object({
    name: z.string().min(2).max(60),
    agent: z.enum(AGENT_KEYS),
    channel: z.enum(["email", "text"]),
    to: z.enum(["client", "agent"]),
    trigger: z.enum(["new_lead", "anniversary", "quiet_90", "birthday", "list", "date"]),
    subject: z.string().max(200),
    body: z.string().min(1).max(2000),
  })
  .strict();
export type Idea = z.infer<typeof IdeaSchema>;

/** Team members who may send a playbook (not the LOA, the Chief of Staff, the Coach, the Business Manager or Compliance). */
export const SENDERS: readonly AgentKey[] = ["finder", "partner", "marketing", "pipeline"];

/** The trigger an idea can actually run on: its own event when the audience fits, else from a list. */
export function triggerFor(i: Pick<Idea, "trigger" | "to">): PbTrigger {
  if ((PB_EVENTS as readonly string[]).includes(i.trigger)) {
    const e = i.trigger as PbEvent;
    return eventAudience(e).includes(i.to) ? { kind: "event", event: e } : { kind: "list", listId: null };
  }
  return i.trigger === "date" ? { kind: "date", listId: null, on: null } : { kind: "list", listId: null };
}

/** An idea's purpose: a loan update is service; everything a playbook adds is a check-in or offer (marketing). */
const purposeOf = (): Playbook["purpose"] => "marketing";

/** The idea as a playbook (not saved), for the checks and the page. */
export function ideaPlaybook(i: Idea, id = "pbc_preview00"): Playbook {
  const trigger = triggerFor(i);
  const agent: AgentKey = SENDERS.includes(i.agent) ? i.agent : i.to === "agent" ? "partner" : "marketing";
  return { id, agent, label: i.name.replace(/\s+/g, " ").trim(), when: whenOf(trigger), channel: i.channel, to: i.to, purpose: purposeOf(), subject: i.channel === "email" ? i.subject : "", body: i.body, custom: true, trigger };
}

/** Add: a new custom playbook from an idea, checked again, unapproved. */
export async function addCustomPlaybook(user: User, raw: unknown, now = new Date()): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!canEditPlaybooks(user)) return { ok: false, error: C.write.assistant };
  const parsed = IdeaSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: C.errors.failed };
  const book = await playbooksFor(user.id);
  const mine = book.filter((p) => p.custom);
  if (mine.length >= MAX_CUSTOM_PLAYBOOKS) return { ok: false, error: C.brainstorm.tooMany(MAX_CUSTOM_PLAYBOOKS) };
  const id = `pbc_${randomBytes(9).toString("base64url")}`;
  const p = ideaPlaybook(parsed.data, id);
  if (p.trigger?.kind === "event") {
    const t = takenBy(book, p.trigger.event, p.channel);
    if (t) return { ok: false, error: C.brainstorm.taken(t.label) };
  }
  const r = await checkFor(user, p, { subject: p.subject, body: p.body });
  if (!r.ok) return { ok: false, error: C.edit.refused(r.reason) };
  const label = p.label.slice(0, 60);
  if (label.length < 2) return { ok: false, error: C.errors.failed };
  await playbookStore().put({ ownerUserId: user.id, id, custom: true, agent: p.agent, label, when: p.when, channel: p.channel, to: p.to, purpose: p.purpose, subject: r.subject, body: r.body, trigger: p.trigger ?? null, createdAt: iso(now), updatedAt: iso(now), by: user.email });
  await accountStore().audit({ at: iso(now), actor: user.email, action: "team.playbook.add", detail: { id, trigger: p.trigger?.kind === "event" ? p.trigger.event : (p.trigger?.kind ?? "") } });
  return { ok: true, id };
}

const DAY = 86_400_000;

/** When a list or date playbook runs: one of the loan officer's own lists (built-in or saved), and a date from today to a year out. */
export async function setPlaybookTrigger(user: User, id: string, input: { listId: string; on?: string }, now = new Date(), today?: string): Promise<Done> {
  if (!canEditPlaybooks(user)) return { ok: false, error: C.write.assistant };
  if (!isCustomId(id)) return { ok: false, error: C.errors.notYours };
  const row = await playbookStore().get(user.id, id);
  if (!row || !row.custom || !row.trigger) return { ok: false, error: C.errors.notYours };
  if (row.trigger.kind === "event") return { ok: false, error: C.trigger.errors.kind };
  const list = await listById(user, String(input.listId ?? ""));
  if (!list) return { ok: false, error: C.trigger.errors.list };
  let trigger: PbTrigger = { kind: "list", listId: list.id };
  if (row.trigger.kind === "date") {
    const on = String(input.on ?? "");
    const from = today ?? iso(now).slice(0, 10);
    const to = iso(new Date(Date.parse(`${from}T00:00:00Z`) + 366 * DAY)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(`${on}T00:00:00Z`)) || iso(new Date(`${on}T00:00:00Z`)).slice(0, 10) !== on || on < from || on > to) return { ok: false, error: C.trigger.errors.date };
    trigger = { kind: "date", listId: list.id, on };
  }
  await playbookStore().put({ ...row, trigger, when: whenOf(trigger, [list]), updatedAt: iso(now), by: user.email });
  await accountStore().audit({ at: iso(now), actor: user.email, action: "team.playbook.trigger", detail: { id, kind: trigger.kind, list: list.id } });
  return { ok: true };
}

export type PlaybookView = Playbook & {
  approved: boolean;
  stale: boolean;
  version: string;
  original: { subject: string; body: string } | null;
  memberName: string;
  whenText: string;
  needsList: boolean;
  /** The built-in this custom one takes the place of. */
  replaces: string | null;
  listId: string | null;
  on: string | null;
};

/** The Playbooks section's cards: every playbook with its approval, whether it was edited, and when it runs. */
export async function playbookViews(user: User): Promise<{ views: PlaybookView[]; lists: { id: string; name: string }[] }> {
  const s = await teamStore().settings(user.id);
  const book = await playbooksFor(user.id);
  const lists = (await listsFor(user).catch(() => [] as ListRef[])).map((l) => ({ id: l.id, name: l.name }));
  const views = book.map((p): PlaybookView => {
    const version = playbookVersion(p);
    const base = playbookById(p.id);
    const t = p.trigger ?? null;
    const replaces = t?.kind === "event" ? (playbookById(EVENT_PLAYBOOK[t.event][p.channel] ?? "")?.label ?? null) : null;
    const listId = t && t.kind !== "event" ? t.listId : null;
    const listOk = !!listId && lists.some((l) => l.id === listId);
    return {
      ...p,
      approved: s.playbooks[p.id] === version,
      stale: !!s.playbooks[p.id] && s.playbooks[p.id] !== version,
      version,
      original: p.edited && base ? { subject: base.subject, body: base.body } : null,
      memberName: AGENTS[p.agent].name,
      whenText: p.custom ? (replaces ? C.trigger.event(replaces) : whenOf(t, lists)) : p.when,
      needsList: !!t && t.kind !== "event" && (!listOk || (t.kind === "date" && !t.on)),
      replaces,
      listId: listOk ? listId : null,
      on: t?.kind === "date" ? t.on : null,
    };
  });
  return { views, lists };
}
