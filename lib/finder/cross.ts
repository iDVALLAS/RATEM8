/**
 * lib/finder/cross.ts — "new to this state": the same agent on two states' license lists (D106.1). Pure.
 *
 * None of the state files has a "prior state" field, so a move is inferred: a new license here, and
 * the same person on another state's list with an older or lapsed license. The same person means the
 * same first and last name with middle initials that don't disagree, and the match has to be the only
 * one: the name is unique on the new state's list and exactly one other state's list has it. Anything
 * less certain makes no event. How we know says it was matched by name.
 */
import { nameIndexKey, nameMatch, nameParts, type NameParts } from "./table";
import { platformEvent, type Snapshot } from "./engine";
import type { FinderEvent } from "./types";

export const CROSS = {
  /** The other state's license has to be at least this much older than the new one (else they're simply licensed in both at once). */
  olderDays: 90,
} as const;

export type Newcomer = { key: string; state: string; at: string; name: string; parts: NameParts; firm: string | null; event: FinderEvent };
export type Candidate = { key: string; state: string; issued: string | null; active: boolean };

const DAY = 86400000;
const t = (iso: string) => Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);

/** Today's new licensees whose name is unique on their own state's list. */
export function newcomersOf(events: FinderEvent[], snap: Snapshot): Newcomer[] {
  const fresh = events.filter((e) => e.kind === "new_licensee" && e.subject?.kind === "agent" && e.detail.note !== "applied");
  if (!fresh.length) return [];
  const count = new Map<string, number>();
  for (const e of Object.values(snap.entries)) {
    if (e.kind !== "agent") continue;
    const p = nameParts(e.name);
    if (p) count.set(nameIndexKey(p), (count.get(nameIndexKey(p)) ?? 0) + 1);
  }
  const out: Newcomer[] = [];
  for (const e of fresh) {
    const parts = nameParts(e.detail.name);
    if (!parts || (count.get(nameIndexKey(parts)) ?? 0) > 1) continue;
    out.push({ key: e.subject!.key, state: e.detail.state ?? "", at: e.at, name: e.detail.name ?? "", parts, firm: e.detail.to ?? null, event: e });
  }
  return out;
}

/** The people on another state's list with a newcomer's name, by newcomer key. */
export function candidatesIn(newcomers: Newcomer[], other: Snapshot): Map<string, Candidate[]> {
  const want = new Map<string, Newcomer[]>();
  for (const n of newcomers) want.set(nameIndexKey(n.parts), [...(want.get(nameIndexKey(n.parts)) ?? []), n]);
  const out = new Map<string, Candidate[]>();
  if (!want.size) return out;
  for (const [key, e] of Object.entries(other.entries)) {
    if (e.kind !== "agent" || e.event) continue;
    const p = nameParts(e.name);
    if (!p) continue;
    for (const n of want.get(nameIndexKey(p)) ?? []) {
      if (n.state === e.state || !nameMatch(n.parts, p)) continue;
      out.set(n.key, [...(out.get(n.key) ?? []), { key, state: e.state, issued: e.issued ?? null, active: e.active }]);
    }
  }
  return out;
}

/** A `new_in_state` event for each newcomer with exactly one older or lapsed match elsewhere. */
export function newInStateEvents(newcomers: Newcomer[], found: Map<string, Candidate[]>): FinderEvent[] {
  const out: FinderEvent[] = [];
  for (const n of newcomers) {
    const all = found.get(n.key) ?? [];
    if (all.length !== 1) continue;
    const c = all[0];
    const older = !c.active || (c.issued !== null && t(n.at) - t(c.issued) >= CROSS.olderDays * DAY);
    if (!older) continue;
    out.push(platformEvent(n.event.source, "new_in_state", n.key, { kind: "agent", name: n.name, firmKey: null, firm: n.firm, active: true, state: n.state }, n.at, { from: c.state, to: n.firm, fromKey: c.key }));
  }
  return out;
}
