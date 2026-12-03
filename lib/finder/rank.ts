/**
 * lib/finder/rank.ts — "Who to approach this week" (D106). Pure; every weight is in RANK.
 *
 * Each agent's score adds up, per kind of change, the strongest one of that kind times its
 * recency (half as much every RANK.halfLifeDays, nothing past RANK.maxAgeDays), plus a producer
 * tier, a bonus when a producer also has an opening, and a little for closings you share.
 * The owner's three moments lead: their loan partner left (priority 1), they relocated
 * (priority 2), producers (priority 3); dormant and new partners and new licensees follow.
 * Fair lending and fair housing: nothing about who the agent is as a person, and nothing about
 * the neighborhoods they work, is an input. Same inputs, same order.
 */
import { closingsOf, producerTier, type Tier } from "./signals";
import type { FinderAgent, FinderEvent, FinderEventKind } from "./types";

export const RANK = {
  halfLifeDays: 45,
  maxAgeDays: 365,
  weights: {
    lo_inactive: 60,
    lo_company_change: 58,
    loyalty_shift: 45,
    new_in_state: 50,
    firm_change: 48,
    dormant_partner: 34,
    new_partner: 26,
    new_licensee: 22,
    status_change: 0,
    disappeared: 0,
  } satisfies Record<FinderEventKind, number>,
  /** D106.1: a weak sign (a loan officer's New York application withdrawn, not a license ended) counts this much of its kind. */
  weak: 0.5,
  producer: { top: 30, strong: 20, rising: 16 } satisfies Record<Tier, number>,
  /** A producer who also has an opening (a partner left, they moved, or a loyalty shift). */
  opening: 12,
  closedWithYou: { per: 3, cap: 12 },
  /** Below this, an agent waits under "Everyone" instead of this week's list. */
  minScore: 10,
  /** The list shows at most this many. */
  max: 25,
} as const;

export type Group = "partner" | "reloc" | "prod" | "more";
export const GROUP_OF: Record<FinderEventKind, Group | null> = {
  lo_inactive: "partner",
  lo_company_change: "partner",
  loyalty_shift: "partner",
  new_in_state: "reloc",
  firm_change: "reloc",
  dormant_partner: "more",
  new_partner: "more",
  new_licensee: "more",
  status_change: null,
  disappeared: null,
};

export const decay = (ageDays: number) => (ageDays > RANK.maxAgeDays ? 0 : Math.pow(0.5, Math.max(0, ageDays) / RANK.halfLifeDays));
const ageOf = (at: string, now: Date) => (now.getTime() - Date.parse(`${at.slice(0, 10)}T12:00:00Z`)) / 86400000;

export type Ranked = {
  agent: FinderAgent;
  score: number;
  /** The reason that leads the card. */
  top: FinderEvent | null;
  events: FinderEvent[];
  groups: Group[];
  tier: Tier | null;
  closings: number;
  /** A producer with an opening (the mock's "best pairing"). */
  pairing: boolean;
};

/** False when the agent's own license went inactive or left the list (they're not shown). */
export function stillLicensed(events: FinderEvent[]): boolean {
  // D106.1: a license in a new state (new_in_state) counts as licensed, even after the old state's list dropped them.
  const own = events.filter((e) => e.kind === "status_change" || e.kind === "disappeared" || e.kind === "new_licensee" || e.kind === "firm_change" || e.kind === "new_in_state").sort((a, b) => b.at.localeCompare(a.at));
  return !own.length || (own[0].kind !== "status_change" && own[0].kind !== "disappeared");
}

export function scoreAgent(agent: FinderAgent, events: FinderEvent[], now: Date): Ranked {
  const best = new Map<FinderEventKind, { e: FinderEvent; v: number }>();
  for (const e of events) {
    const v = RANK.weights[e.kind] * decay(ageOf(e.at, now)) * (e.detail.note === "withdrawn" ? RANK.weak : 1);
    const cur = best.get(e.kind);
    if (v > 0 && (!cur || v > cur.v || (v === cur.v && e.at > cur.e.at))) best.set(e.kind, { e, v });
  }
  const tier = producerTier(agent);
  const groups = new Set<Group>();
  for (const { e } of best.values()) {
    const g = GROUP_OF[e.kind];
    if (g) groups.add(g);
  }
  if (tier) groups.add("prod");
  const opening = groups.has("partner") || groups.has("reloc");
  const closings = closingsOf(agent).length;
  let score = [...best.values()].reduce((s, b) => s + b.v, 0);
  if (tier) score += RANK.producer[tier];
  if (tier && opening) score += RANK.opening;
  score += Math.min(RANK.closedWithYou.cap, closings * RANK.closedWithYou.per);
  const ordered = [...best.values()].sort((a, b) => b.v - a.v || b.e.at.localeCompare(a.e.at) || a.e.kind.localeCompare(b.e.kind));
  return {
    agent,
    score: Math.min(99, Math.round(score)),
    top: ordered[0]?.e ?? null,
    events: [...events].sort((a, b) => b.at.localeCompare(a.at) || a.kind.localeCompare(b.kind)),
    groups: (["partner", "reloc", "prod", "more"] as Group[]).filter((g) => groups.has(g)),
    tier,
    closings,
    pairing: !!tier && opening,
  };
}

/** This week's list, best first; hidden and no-longer-licensed agents left out. Ties go by name, then id. */
export function rankAgents(agents: FinderAgent[], eventsByAgent: Map<string, FinderEvent[]>, now: Date): { list: Ranked[]; rest: Ranked[] } {
  const all = agents
    .filter((a) => !a.hidden)
    .map((a) => ({ a, ev: eventsByAgent.get(a.id) ?? [] }))
    .filter(({ ev }) => stillLicensed(ev))
    .map(({ a, ev }) => scoreAgent(a, ev, now))
    .sort((x, y) => y.score - x.score || `${x.agent.lastName} ${x.agent.firstName}`.localeCompare(`${y.agent.lastName} ${y.agent.firstName}`) || x.agent.id.localeCompare(y.agent.id));
  const list = all.filter((r) => r.score >= RANK.minScore).slice(0, RANK.max);
  const shown = new Set(list.map((r) => r.agent.id));
  return { list, rest: all.filter((r) => !shown.has(r.agent.id)) };
}

/** The three headline counts (and the "more to look at" ones) over a ranked list. */
export function headlineCounts(ranked: Ranked[]) {
  const has = (r: Ranked, k: FinderEventKind) => r.events.some((e) => e.kind === k);
  return {
    partner: ranked.filter((r) => r.groups.includes("partner")).length,
    reloc: ranked.filter((r) => r.groups.includes("reloc")).length,
    prod: ranked.filter((r) => r.groups.includes("prod")).length,
    pairing: ranked.filter((r) => r.pairing).length,
    dormant: ranked.filter((r) => has(r, "dormant_partner")).length,
    newPartner: ranked.filter((r) => has(r, "new_partner")).length,
    newLicensee: ranked.filter((r) => has(r, "new_licensee")).length,
  };
}
