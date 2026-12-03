/**
 * lib/finder/public-leads.ts — agents found on public state files alone (D106.1). Pure.
 *
 * Beside the agents on your own loans and in your own feed, Agent Finder shows agents in the states
 * you're licensed in whom a state's list shows at one of the owner's moments: they moved brokerage,
 * they're new to the state, or they're newly licensed (or applied for a license). Only the newest
 * PUBLIC.perKind of each kind from the last PUBLIC.days, one per license. They carry only what the
 * file says (name, license, brokerage, the business city where the file gives one): no phone, email
 * or address, and they're rebuilt from the files on every sync. Agents found this way never reach an
 * AI model (lib/finder/vendor-guard.ts).
 */
import { nameMatch, nameParts } from "./table";
import type { FinderEvent, FinderEventKind, SourceId } from "./types";

export const PUBLIC = {
  days: 60,
  /** In this order: a move to a new state, a brokerage move, then a new license. */
  perKind: { new_in_state: 60, firm_change: 60, new_licensee: 60 } as Partial<Record<FinderEventKind, number>>,
} as const;

/** `firm` is where they are now; `from` the brokerage they left (a move), for matching an agent you already have. */
export type PublicLead = { key: string; first: string; last: string; firm: string | null; from: string | null; license: string | null; state: string; city: string | null; source: SourceId; at: string; kind: FinderEventKind };

const DAY = 86400000;

/** "TX:860834" → "860834"; an application ("TX:app:123") has no license yet. */
export const licenseOfKey = (key: string) => (/^[A-Z]{2}:[A-Z0-9]+$/.test(key) ? key.slice(3) : null);

function split(full: string): [string, string] {
  const w = full.trim().split(/\s+/).filter(Boolean);
  if (w.length < 2) return ["", w[0] ?? ""];
  const suffix = /^(jr|sr|ii|iii|iv|v)\.?$/i.test(w[w.length - 1]) ? w.pop()! : "";
  const last = w.pop()!;
  return [w.join(" "), suffix ? `${last} ${suffix}` : last];
}

export function publicLeads(platform: FinderEvent[], states: readonly string[], now: Date): PublicLead[] {
  const want = new Set(states);
  const floor = new Date(now.getTime() - PUBLIC.days * DAY).toISOString().slice(0, 10);
  const fresh = platform.filter((e) => e.origin === "platform" && e.subject?.kind === "agent" && PUBLIC.perKind[e.kind] !== undefined && want.has(e.detail.state ?? "") && e.at >= floor && !!e.detail.name);
  // An application is left out when the same person (same name, same state) is already there with a license.
  const licensed = fresh.filter((e) => e.detail.note !== "applied").map((e) => ({ state: e.detail.state, parts: nameParts(e.detail.name) }));
  const out: PublicLead[] = [];
  const seen = new Set<string>();
  for (const kind of Object.keys(PUBLIC.perKind) as FinderEventKind[]) {
    const list = fresh
      .filter((e) => e.kind === kind)
      .filter((e) => e.detail.note !== "applied" || !licensed.some((l) => l.state === e.detail.state && nameMatch(l.parts, nameParts(e.detail.name))))
      .sort((x, y) => y.at.localeCompare(x.at) || x.subject!.key.localeCompare(y.subject!.key));
    let n = 0;
    for (const e of list) {
      if (n >= (PUBLIC.perKind[kind] ?? 0)) break;
      const key = e.subject!.key;
      if (seen.has(key)) continue;
      const [first, last] = split(e.detail.name!);
      if (!last) continue;
      seen.add(key);
      n++;
      out.push({ key, first, last, firm: e.detail.to ?? e.detail.firm ?? null, from: kind === "firm_change" ? e.detail.from ?? null : null, license: licenseOfKey(key), state: e.detail.state!, city: e.detail.city ?? null, source: e.source, at: e.at, kind });
    }
  }
  return out;
}
