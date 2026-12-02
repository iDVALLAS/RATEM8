/**
 * lib/membership/tiers.ts — Pilot or Paid (D105). SERVER-ONLY.
 *
 * The owner (2026-12-02): "this should be something that i can put people on a pilot and then eventually easily
 * switch them to paid membership tier after". A loan officer's membership is either Pilot (fee $0, the AI plan the
 * owner picks, an optional end date) or Paid (an AI plan, a monthly fee and the day it started).
 *
 * Information only: there is no payment processor here and nothing charges a card. Payments are still recorded by
 * hand on Membership (D35). Nothing switches on its own when a pilot ends: the Pilot page highlights it and the
 * owner's morning email says how many ended.
 *
 * Only the owner changes it (the shared Basic login can see the page but these need a personal account, for the
 * audit). Every id in a batch is checked first; one that isn't a loan officer the owner manages refuses all.
 */
import { z } from "zod";
import { AI_PLANS, mloById, type AiPlan } from "@/lib/config";
import { accountStore, type User } from "@/lib/accounts/store";
import { isOwner } from "@/lib/accounts/auth";
import { membershipStore, statusOf, type Member, type MemberStatus } from "./store";

export const BATCH_MAX = 200;
const ID = /^[\w-]{1,80}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in Pacific time, YYYY-MM-DD. */
export const pacificDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);

/** A real calendar day between 2020 and 2100 (so a typo like 2026-02-31 or 0202-01-01 is refused). */
export function validDay(s: string): boolean {
  if (!DAY.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2020 && y <= 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Whole days from `day` to `today` (positive once it's past). */
export function daysSince(day: string, today: string): number {
  const ms = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((ms(today) - ms(day)) / 86_400_000);
}

/** A pilot has ended once its last day is behind today (Pacific). No end date: never. */
export const pilotEnded = (m: Pick<Member, "status" | "pilotEnds"> | null | undefined, today: string) => statusOf(m) === "pilot" && !!m?.pilotEnds && m.pilotEnds < today;

const planOrDefault = (p: unknown, fallback?: AiPlan): AiPlan => (p === "unlimited" || p === "capped" ? p : (fallback ?? "capped"));

/** The people whose membership the owner sets here: active loan officers and team leads (never assistants, never the owner). */
const isMemberRole = (u: User) => u.role === "lo" || u.role === "team_lead";

/** Their area when there's no membership record yet: the states they're licensed in, else a plain placeholder. */
function defaultArea(u: User): string {
  const states = [...new Set((mloById(u.mloId)?.licenses ?? []).map((l) => l.state))];
  return states.length ? states.join(", ") : "Area not set";
}

/** Checks every id first; one that isn't a loan officer the owner manages refuses the whole batch. */
async function targets(actor: User, ids: string[]): Promise<{ ok: true; users: User[] } | { ok: false; error: string }> {
  if (!isOwner(actor)) return { ok: false, error: "Only the owner can change pilot and paid memberships." };
  const unique = [...new Set(ids)];
  if (!unique.length) return { ok: false, error: "Pick at least one loan officer." };
  if (unique.length > BATCH_MAX) return { ok: false, error: `Up to ${BATCH_MAX} at a time.` };
  if (unique.some((id) => !ID.test(id))) return { ok: false, error: "One of those isn't a loan officer you manage, so nothing was changed." };
  const users = await Promise.all(unique.map((id) => accountStore().userById(id)));
  if (users.some((u) => !u || u.id === actor.id || u.status !== "active" || !isMemberRole(u))) return { ok: false, error: "One of those isn't a loan officer you manage, so nothing was changed." };
  return { ok: true, users: users as User[] };
}

export const MoveToPaidInput = z.strictObject({
  plan: z.enum(["capped", "unlimited"]),
  /** Dollars a month, as typed. Required. */
  fee: z.string().trim().min(1, "Enter their monthly fee in dollars.").regex(/^\$?\d{1,5}(\.\d{1,2})?$/, "Enter their monthly fee in dollars, like 99 or 99.00."),
  from: z.string().trim().refine(validDay, "Pick the day their paid membership starts."),
});
export type MoveToPaid = { plan: string; fee: string; from: string };

export type TierResult = { ok: true; count: number; names: string[] } | { ok: false; error: string };

const zodError = (e: z.ZodError) => e.issues[0]?.message ?? "Check the details and try again.";

/** Owner: move one or more loan officers to paid, with one tier, fee and start date. Information only; nothing is charged. */
export async function moveToPaid(actor: User, ids: string[], input: MoveToPaid, now = new Date()): Promise<TierResult> {
  const t = await targets(actor, ids);
  if (!t.ok) return t;
  const p = MoveToPaidInput.safeParse(input);
  if (!p.success) return { ok: false, error: zodError(p.error) };
  const feeCents = Math.round(Number(p.data.fee.replace("$", "")) * 100);
  if (!Number.isFinite(feeCents) || feeCents < 0 || feeCents > 1_000_000) return { ok: false, error: "Enter their monthly fee in dollars." };
  const store = membershipStore();
  for (const u of t.users) {
    const before = await store.member(u.id);
    const next: Member = {
      userId: u.id,
      area: before?.area ?? defaultArea(u),
      feeCents,
      recruitedBy: before?.recruitedBy ?? null,
      joinedOn: before?.joinedOn ?? p.data.from,
      plan: p.data.plan,
      status: "paid",
      paidFrom: p.data.from,
      updatedAt: now.toISOString(),
    };
    await store.putMember(next);
    await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "membership.paid", detail: { userId: u.id, plan: p.data.plan, feeCents } });
  }
  return { ok: true, count: t.users.length, names: t.users.map((u) => u.name || u.email) };
}

export const PilotInput = z.strictObject({
  plan: z.enum(["capped", "unlimited"]),
  /** Optional last day of the pilot. */
  ends: z.string().trim().refine((s) => s === "" || validDay(s), "Pick a real date for the pilot's end, or leave it blank."),
});
export type PutOnPilot = { plan: string; ends: string };

/** Owner: put one or more loan officers on pilot. Fee $0 while on pilot; a paid fee is kept so "Move to paid" offers it again. */
export async function putOnPilot(actor: User, ids: string[], input: PutOnPilot, now = new Date()): Promise<TierResult> {
  const t = await targets(actor, ids);
  if (!t.ok) return t;
  const p = PilotInput.safeParse(input);
  if (!p.success) return { ok: false, error: zodError(p.error) };
  const store = membershipStore();
  for (const u of t.users) {
    const before = await store.member(u.id);
    const prior = before && before.feeCents > 0 ? before.feeCents : before?.priorFeeCents;
    const next: Member = {
      userId: u.id,
      area: before?.area ?? defaultArea(u),
      feeCents: 0,
      recruitedBy: before?.recruitedBy ?? null,
      joinedOn: before?.joinedOn ?? pacificDay(now),
      plan: p.data.plan,
      status: "pilot",
      ...(p.data.ends ? { pilotEnds: p.data.ends } : {}),
      ...(prior ? { priorFeeCents: prior } : {}),
      updatedAt: now.toISOString(),
    };
    await store.putMember(next);
    await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "membership.pilot", detail: { userId: u.id, plan: p.data.plan, hasEnd: !!p.data.ends } });
  }
  return { ok: true, count: t.users.length, names: t.users.map((u) => u.name || u.email) };
}

/** Owner: set or clear a pilot's last day (blank clears it). Only for someone on pilot. */
export async function setPilotEnd(actor: User, userId: string, ends: string, now = new Date()): Promise<TierResult> {
  const t = await targets(actor, [userId]);
  if (!t.ok) return t;
  const day = String(ends ?? "").trim();
  if (day && !validDay(day)) return { ok: false, error: "Pick a real date for the pilot's end, or leave it blank." };
  const store = membershipStore();
  const before = await store.member(userId);
  if (!before || statusOf(before) !== "pilot") return { ok: false, error: "They aren't on pilot. Put them on pilot first." };
  const next: Member = { ...before, updatedAt: now.toISOString() };
  if (day) next.pilotEnds = day;
  else delete next.pilotEnds;
  await store.putMember(next);
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "membership.pilot_end", detail: { userId, hasEnd: !!day } });
  return { ok: true, count: 1, names: [t.users[0].name || t.users[0].email] };
}

/**
 * D105: a loan officer who signed up through a D61 pilot invite starts on pilot when the owner approves them (no end
 * date, Standard, $0). Only when they have no membership record yet; never changes an existing one.
 */
export async function startInvitedPilot(user: User, now = new Date()): Promise<boolean> {
  if (!isMemberRole(user)) return false;
  const store = membershipStore();
  if (await store.member(user.id)) return false;
  await store.putMember({ userId: user.id, area: defaultArea(user), feeCents: 0, recruitedBy: null, joinedOn: pacificDay(now), plan: "capped", status: "pilot", updatedAt: now.toISOString() });
  await accountStore().audit({ at: now.toISOString(), actor: "system", action: "membership.pilot", detail: { userId: user.id, plan: "capped", hasEnd: false, from: "invite" } });
  return true;
}

export type TierRow = {
  userId: string;
  name: string;
  email: string;
  role: User["role"];
  /** No membership record yet (shown as Paid with no fee, the same as before D105). */
  recorded: boolean;
  status: MemberStatus;
  pilotEnds: string | null;
  /** Days since the pilot's last day, once it's past; else null. */
  endedDaysAgo: number | null;
  plan: AiPlan;
  planLabel: string;
  feeCents: number;
  /** What "Move to paid" offers: their current fee when it's above $0, else the fee kept from before the pilot. */
  suggestedFeeCents: number | null;
  paidFrom: string | null;
};

/** The owner's table: every active loan officer and team lead, ended pilots first, then pilots, then paid. */
export async function tierRows(actor: User, now = new Date()): Promise<TierRow[]> {
  if (!isOwner(actor)) return [];
  const today = pacificDay(now);
  const [users, members] = await Promise.all([accountStore().listUsers(), membershipStore().members()]);
  const byId = new Map(members.map((m) => [m.userId, m]));
  const rows = users
    .filter((u) => u.status === "active" && u.id !== actor.id && isMemberRole(u))
    .map((u): TierRow => {
      const m = byId.get(u.id) ?? null;
      const status = statusOf(m);
      const plan = planOrDefault(m?.plan);
      const ended = pilotEnded(m, today) && m?.pilotEnds ? daysSince(m.pilotEnds, today) : null;
      const fee = m?.feeCents ?? 0;
      return {
        userId: u.id,
        name: u.name || u.email,
        email: u.email,
        role: u.role,
        recorded: !!m,
        status,
        pilotEnds: status === "pilot" ? (m?.pilotEnds ?? null) : null,
        endedDaysAgo: ended,
        plan,
        planLabel: AI_PLANS[plan].label,
        feeCents: fee,
        suggestedFeeCents: fee > 0 ? fee : (m?.priorFeeCents ?? null),
        paidFrom: status === "paid" ? (m?.paidFrom ?? null) : null,
      };
    });
  const rank = (r: TierRow) => (r.endedDaysAgo !== null ? 0 : r.status === "pilot" ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** For the owner's morning email: how many pilots have ended (counts only). */
export async function pilotsEndedCount(now = new Date()): Promise<number> {
  const today = pacificDay(now);
  const [members, users] = await Promise.all([membershipStore().members(), accountStore().listUsers()]);
  const active = new Set(users.filter((u) => u.status === "active" && isMemberRole(u)).map((u) => u.id));
  return members.filter((m) => active.has(m.userId) && pilotEnded(m, today)).length;
}

export type MyTier = { status: MemberStatus; planLabel: string; planPriceCents: number; feeCents: number; pilotEnds: string | null; ended: boolean; from: string | null };

/** A loan officer's own status for Getting started; null for assistants or with no membership record. */
export async function myTier(user: User, now = new Date()): Promise<MyTier | null> {
  if (user.role === "assistant" || user.status !== "active") return null;
  const m = await membershipStore().member(user.id).catch(() => null);
  if (!m) return null;
  const status = statusOf(m);
  const plan = planOrDefault(m.plan);
  return { status, planLabel: AI_PLANS[plan].label, planPriceCents: AI_PLANS[plan].priceCents, feeCents: status === "pilot" ? 0 : m.feeCents, pilotEnds: status === "pilot" ? (m.pilotEnds ?? null) : null, ended: pilotEnded(m, pacificDay(now)), from: status === "paid" ? (m.paidFrom ?? m.joinedOn ?? null) : null };
}
