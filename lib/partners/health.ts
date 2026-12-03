/**
 * lib/partners/health.ts — partnership health (D113), the loan officer's own planning view. Pure, no I/O.
 *
 * For each agent in the loan officer's portal: deals shared with them now, buyers they sent (and how many of those
 * buyers said yes themselves), loans closed together (from the loan officer's own loans), the last contact either
 * way, and their last sign-in; plus what needs the loan officer (not signed in for 30 days, messages unread over a
 * day, an agent waiting on an answer, a co-marketing share to settle) and what Agent Finder noticed (they changed
 * brokerage, they went quiet).
 *
 * RESPA (build prompt §7.2, owner): this is never a score, a rank, a tier or a leaderboard. Every list is in
 * alphabetical order, there is no number that adds the facts up, and nothing an agent gets (access, messages,
 * notices, letters, co-marketing, check-ins) reads it. Agents never see it: nothing under app/partner or
 * app/api/partner imports this file (a test checks).
 */
import type { CoMarketing, LetterRequest, Partner, PortalMessage, Referral } from "./store";
import { PP_HEALTH } from "@/lib/content/partner-portal";

const DAY = 86_400_000;
/** Not signed in for this many days (build prompt §4 D113). */
export const HEALTH_SIGNIN_DAYS = 30;
/** A message from the agent unread for longer than this needs the loan officer. */
export const HEALTH_UNREAD_HOURS = 24;
/** Agent Finder's "changed brokerage" counts for this long. */
export const HEALTH_MOVED_DAYS = 365;

/** What Agent Finder knows about this partner (the loan officer's own book; never sent to a model). */
export type FinderNote = { agentId: string; at: string; line: string; how: string };

/** One partner's facts. No field adds them up: there is no score. */
export type HealthFacts = {
  partnerId: string;
  name: string;
  first: string;
  status: Partner["status"];
  joinedAt: string | null;
  lastSeenAt: string | null;
  /** Open deals shared with them right now (the buyer's own yes). */
  sharedOpen: number;
  /** Buyers they sent through Send a buyer, and how many of those buyers said yes on their own page. */
  buyersSent: number;
  buyersYes: number;
  /** Your closed loans they were on (your own loans and Agent Finder's closings from them). */
  closedTogether: number;
  /** The newest message or contact either way: a portal message, a text, an email or a logged call. */
  lastContact: string | null;
  /** Messages from them not read for over a day. */
  unreadOld: number;
  /** Deal threads whose last word is theirs, plus letter requests still waiting. */
  waiting: number;
  /** Co-marketing pieces where one side paid first and hasn't been paid back. */
  toSettle: number;
  /** Agent Finder: a brokerage change (theirs, or the one they gave on the portal differs from your contact card). */
  moved: FinderNote | null;
  /** Agent Finder: a partner you used to close loans with has gone quiet. */
  quiet: FinderNote | null;
  /** The Agent Finder agent for this partner, when there is one. */
  finderAgentId: string | null;
};

export type HealthNeed = "notSignedIn" | "unread" | "waiting" | "settle" | "moved" | "quiet";
export const HEALTH_NEEDS: readonly HealthNeed[] = ["notSignedIn", "unread", "waiting", "settle", "moved", "quiet"];

export type NeedRow = { partnerId: string; name: string; first: string };
export type HealthNeeds = Record<HealthNeed, NeedRow[]>;

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || 0;

/** Alphabetical, and only alphabetical: never by buyers, deals or closings (RESPA). */
export const inNameOrder = <T extends { name: string }>(xs: readonly T[]): T[] => [...xs].sort(byName);

/** Not signed in for 30 days: joined agents only (an invite not taken yet isn't a sign-in gap). */
export function notSignedIn(f: Pick<HealthFacts, "status" | "joinedAt" | "lastSeenAt">, now: Date): boolean {
  if (f.status !== "active" || !f.joinedAt) return false;
  const last = Date.parse(f.lastSeenAt ?? f.joinedAt);
  return Number.isFinite(last) && now.getTime() - last >= HEALTH_SIGNIN_DAYS * DAY;
}

/** Messages from the agent that have sat unread for over a day. */
export const unreadOld = (msgs: readonly PortalMessage[], now: Date) => msgs.filter((m) => m.from === "agent" && !m.readAt && now.getTime() - Date.parse(m.at) > HEALTH_UNREAD_HOURS * 3_600_000).length;

/** Deal threads (not General) whose newest message is the agent's and unanswered, plus letter requests still waiting. */
export function waitingOn(msgs: readonly PortalMessage[], letters: readonly LetterRequest[], openLoans: ReadonlySet<string>): number {
  const last = new Map<string, PortalMessage>();
  for (const m of msgs) {
    if (m.loanId === "general" || !openLoans.has(m.loanId)) continue;
    const prev = last.get(m.loanId);
    if (!prev || m.at > prev.at) last.set(m.loanId, m);
  }
  const threads = [...last.values()].filter((m) => m.from === "agent" && !m.letterId).length;
  return threads + letters.filter((l) => l.status === "waiting").length;
}

/** A co-marketing piece where one side paid the vendor first and the other side's share isn't settled yet. */
export const toSettle = (x: Pick<CoMarketing, "status" | "paidBy" | "settledAt">) => (x.status === "agreed" || x.status === "done") && x.paidBy !== "each" && !x.settledAt;

/** Buyers they sent, and how many said yes on their own page. */
export const buyerFacts = (rs: readonly Referral[]) => ({ sent: rs.length, yes: rs.filter((r) => r.answer?.yes).length });

/** The newest of any number of ISO times (or null). */
export const newest = (...xs: (string | null | undefined)[]) => xs.reduce<string | null>((a, x) => (x && (!a || x > a) ? x : a), null);

/** What needs the loan officer, each list in name order. Removed partners need nothing. */
export function healthNeeds(rows: readonly HealthFacts[], now: Date): HealthNeeds {
  const out: HealthNeeds = { notSignedIn: [], unread: [], waiting: [], settle: [], moved: [], quiet: [] };
  for (const f of inNameOrder(rows)) {
    if (f.status === "removed") continue;
    const r = { partnerId: f.partnerId, name: f.name, first: f.first };
    if (notSignedIn(f, now)) out.notSignedIn.push(r);
    if (f.unreadOld > 0) out.unread.push(r);
    if (f.waiting > 0) out.waiting.push(r);
    if (f.toSettle > 0) out.settle.push(r);
    if (f.moved) out.moved.push(r);
    if (f.quiet) out.quiet.push(r);
  }
  return out;
}

export const needCount = (n: HealthNeeds) => HEALTH_NEEDS.reduce((s, k) => s + n[k].length, 0);

/** The morning email's needs (build prompt §4 D113): the four the loan officer acts on in the portal. */
export const DIGEST_NEEDS: readonly HealthNeed[] = ["notSignedIn", "unread", "waiting", "settle"];

/**
 * The morning email's line: counts and first names only (email is less protected than the app), "" when nothing
 * needs the loan officer. Never a deal, a buyer, an amount or a message's words.
 */
export function healthDigestText(n: HealthNeeds, url: string): string {
  const parts = DIGEST_NEEDS.filter((k) => n[k].length).map((k) => PP_HEALTH.digest.part(PP_HEALTH.need[k], n[k].map((r) => r.first || PP_HEALTH.anAgent)));
  return parts.length ? `${PP_HEALTH.digest.heading}: ${parts.join("; ")}. ${PP_HEALTH.digest.link(url)}` : "";
}
