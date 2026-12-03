/**
 * lib/finder/engine.ts — state file adapters and the snapshot/diff that turns two days of a public
 * file into events (D106, D106.1). Pure.
 *
 * An adapter fetches one public file (or its pages), reads it and normalizes it into a compact
 * snapshot: who is licensed, at which firm (for a loan officer, the sponsoring company), whether the
 * license is active, and the dates the file gives (first licensed, when the current firm started,
 * when the status changed). Only those fields are kept: never home addresses, phones or anything
 * personal. The diff of the last snapshot and today's makes the events: for agents `new_licensee`,
 * `firm_change`, `status_change`, `disappeared`; for loan officers `lo_company_change`, `lo_inactive`,
 * `new_licensee`; each with its source and date. The first snapshot of a roster is a baseline and
 * makes none. A roster that suddenly lost more than half its people is treated as broken: no events,
 * and it isn't kept.
 *
 * A feed (D106.1: Texas's license applications, California's weekly new licensees, New York DFS's
 * weekly bulletin) lists events rather than people: each row says what happened and when. New rows
 * become events; on the first run only rows from the last FILES.feedBaselineDays do.
 *
 * Adapters: California DRE's loan officer list (adapters/ca-dre-mlo.ts, D106) and the D106.1 files in
 * adapters/*.ts, listed in state-run.ts.
 */
import { createHash } from "node:crypto";
import type { FinderEvent, FinderEventKind, SourceId } from "./types";
import { titleCase } from "./table";

export { titleCase };

export type SnapshotEntry = {
  kind: "agent" | "lo";
  name: string;
  firmKey: string | null;
  firm: string | null;
  active: boolean;
  state: string;
  /** When the current firm affiliation started (Texas: related license start date; Connecticut: date of the latest change). */
  since?: string | null;
  /** First licensed (original license date). */
  issued?: string | null;
  /** When the status last changed (Florida). */
  statusAt?: string | null;
  /** The business city, only where the file gives a business address. */
  city?: string | null;
  /** Feeds only: what this row is, and when it happened. */
  event?: FinderEventKind;
  at?: string;
  note?: "applied" | "withdrawn";
};
export type Snapshot = { source: SourceId; takenAt: string; entries: Record<string, SnapshotEntry>; feed?: boolean };

/** Every number the diff uses. */
export const FILES = {
  /** A new row counts as a new licensee when first licensed within this many days (or when the file gives no date). */
  newDays: 90,
  /** A firm's start date (or a status date) dates the change when it's within this many days; else the day we saw it. */
  dateWindowDays: 60,
  /** A feed's first run makes events only for rows from the last this many days. */
  feedBaselineDays: 14,
  /** A feed remembers rows this long, so a row seen again isn't new. */
  feedKeepDays: 120,
  /** A roster that had more than this many people and lost more than half is broken. */
  brokenMin: 20,
} as const;

export interface StateAdapter {
  source: SourceId;
  /** Downloads the file (or its pages) from the publisher's public address. Only the morning run calls this; tests never do. */
  fetch(fetcher: typeof fetch): Promise<Uint8Array[]>;
  /** Reads the downloaded file(s) into a snapshot. Throws when the file isn't the one expected (its layout changed). */
  parse(files: Uint8Array[], takenAt: string): Snapshot | Promise<Snapshot>;
}

/** Events are fixed by what changed, for whom and when, so a re-run never doubles them. */
const eventId = (source: string, kind: string, key: string, at: string) => `pf_${createHash("sha256").update(`${source}|${kind}|${key}|${at}`).digest("base64url").slice(0, 22)}`;

const DAY = 86400000;
const t = (iso: string) => Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);
/** `when` if it's a real date within `days` before `at` (and not after it), else `at`. */
const within = (when: string | null | undefined, at: string, days: number) => (when && when <= at && t(at) - t(when) <= days * DAY ? when : at);

export type DiffResult = { events: FinderEvent[]; broken: boolean };

/** One platform event about one license (no book's data). */
export function platformEvent(source: SourceId, kind: FinderEventKind, key: string, e: SnapshotEntry, at: string, detail: FinderEvent["detail"]): FinderEvent {
  const agent = e.kind === "agent";
  return {
    id: eventId(source, kind, key, at),
    ownerUserId: "platform",
    agentId: null,
    // A feed's row key may carry a suffix ("<NMLS>|withdrawn"); the subject is the license alone.
    subject: { kind: e.kind, key: key.split("|")[0] },
    kind,
    at,
    source,
    origin: "platform",
    detail: { ...detail, loName: agent ? null : e.name, name: agent ? e.name : null, state: e.state, ...(e.firm ? { firm: e.firm } : {}), ...(e.city ? { city: e.city } : {}), ...(e.note ? { note: e.note } : {}) },
  };
}

function diffFeed(prev: Snapshot | null, next: Snapshot): FinderEvent[] {
  const at = next.takenAt.slice(0, 10);
  const out: FinderEvent[] = [];
  for (const [key, n] of Object.entries(next.entries)) {
    if (!n.event || !n.at) continue;
    if (prev ? prev.entries[key] : t(at) - t(n.at) > FILES.feedBaselineDays * DAY) continue;
    out.push(platformEvent(next.source, n.event, key, n, n.at > at ? at : n.at, n.kind === "agent" ? { to: n.firm } : { from: n.firm, to: n.event === "lo_inactive" ? null : n.firm }));
  }
  return out;
}

export function diffSnapshots(prev: Snapshot | null, next: Snapshot): DiffResult {
  if (next.feed) return { events: diffFeed(prev, next), broken: false };
  if (!prev) return { events: [], broken: false };
  const before = Object.keys(prev.entries).length;
  const after = Object.keys(next.entries).length;
  if (before > FILES.brokenMin && after < before / 2) return { events: [], broken: true };
  const at = next.takenAt.slice(0, 10);
  const events: FinderEvent[] = [];
  const add = (kind: FinderEventKind, key: string, e: SnapshotEntry, when: string, detail: FinderEvent["detail"]) => events.push(platformEvent(next.source, kind, key, e, when, detail));
  for (const [key, n] of Object.entries(next.entries)) {
    const p = prev.entries[key];
    if (!p) {
      // A first license (recent, or undated) is a new licensee; an old license showing up again isn't news.
      if (n.active && (!n.issued || t(at) - t(n.issued) <= FILES.newDays * DAY)) add("new_licensee", key, n, within(n.issued, at, FILES.newDays), { to: n.firm });
      continue;
    }
    if (p.firmKey && n.firmKey && p.firmKey !== n.firmKey) add(n.kind === "lo" ? "lo_company_change" : "firm_change", key, n, within(n.since, at, FILES.dateWindowDays), { from: p.firm, to: n.firm });
    if (p.active && !n.active) add(n.kind === "lo" ? "lo_inactive" : "status_change", key, n, within(n.statusAt, at, FILES.dateWindowDays), { from: "active", to: "inactive" });
  }
  for (const [key, p] of Object.entries(prev.entries)) {
    if (next.entries[key]) continue;
    if (p.active) add(p.kind === "lo" ? "lo_inactive" : "disappeared", key, p, at, { from: p.firm, to: null });
  }
  return { events, broken: false };
}

/** A feed's snapshot to keep: what it saw before (for FILES.feedKeepDays) plus today's rows. */
export function mergeFeed(prev: Snapshot | null, next: Snapshot): Snapshot {
  const floor = new Date(t(next.takenAt) - FILES.feedKeepDays * DAY).toISOString().slice(0, 10);
  const entries: Record<string, SnapshotEntry> = {};
  for (const [k, e] of Object.entries(prev?.entries ?? {})) if ((e.at ?? "") >= floor) entries[k] = e;
  return { ...next, entries: { ...entries, ...next.entries } };
}
