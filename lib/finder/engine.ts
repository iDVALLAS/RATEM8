/**
 * lib/finder/engine.ts — state file adapters and the snapshot/diff that turns two days of a public
 * file into events (D106). Pure.
 *
 * An adapter reads one public file into a compact snapshot: who is licensed, at which firm (for a
 * loan officer, the sponsoring company), and whether the license is active. Only those fields are
 * kept: never home addresses, phones or anything personal. The diff of yesterday's and today's
 * snapshot makes the events (`new_licensee`, `firm_change`, `status_change`, `disappeared` for
 * agents; `lo_company_change`, `lo_inactive`, `new_licensee` for loan officers), each with its source
 * and date. The first snapshot is a baseline and makes none. A file that suddenly lost more than
 * half its people is treated as broken: no events, and it isn't kept.
 *
 * D106 ships one adapter (California DRE's loan officer list, adapters/ca-dre-mlo.ts); D106.1 adds
 * the real estate license files (TX, CA, NY, CO, CT, DE, FL) and more loan officer files.
 */
import { createHash } from "node:crypto";
import type { FinderEvent, FinderEventKind, SourceId } from "./types";

export type SnapshotEntry = { kind: "agent" | "lo"; name: string; firmKey: string | null; firm: string | null; active: boolean; state: string };
export type Snapshot = { source: SourceId; takenAt: string; entries: Record<string, SnapshotEntry> };

export interface StateAdapter {
  source: SourceId;
  /** The public file's address (fetched by the morning run only; never in tests). */
  url: string;
  /** Larger downloads are refused. */
  maxBytes: number;
  parse(buf: Uint8Array, takenAt: string): Snapshot;
}

/** Events are fixed by what changed, for whom and when, so a re-run never doubles them. */
const eventId = (source: string, kind: string, key: string, at: string) => `pf_${createHash("sha256").update(`${source}|${kind}|${key}|${at}`).digest("base64url").slice(0, 22)}`;

export type DiffResult = { events: FinderEvent[]; broken: boolean };

export function diffSnapshots(prev: Snapshot | null, next: Snapshot): DiffResult {
  if (!prev) return { events: [], broken: false };
  const before = Object.keys(prev.entries).length;
  const after = Object.keys(next.entries).length;
  if (before > 20 && after < before / 2) return { events: [], broken: true };
  const at = next.takenAt.slice(0, 10);
  const events: FinderEvent[] = [];
  const add = (kind: FinderEventKind, key: string, e: SnapshotEntry, detail: FinderEvent["detail"]) =>
    events.push({ id: eventId(next.source, kind, key, at), ownerUserId: "platform", agentId: null, subject: { kind: e.kind, key }, kind, at, source: next.source, origin: "platform", detail: { ...detail, loName: e.kind === "lo" ? e.name : null, state: e.state } });
  for (const [key, n] of Object.entries(next.entries)) {
    const p = prev.entries[key];
    if (!p) {
      add("new_licensee", key, n, { to: n.firm });
      continue;
    }
    if (p.firmKey && n.firmKey && p.firmKey !== n.firmKey) add(n.kind === "lo" ? "lo_company_change" : "firm_change", key, n, { from: p.firm, to: n.firm });
    if (p.active && !n.active) add(n.kind === "lo" ? "lo_inactive" : "status_change", key, n, { from: "active", to: "inactive" });
  }
  for (const [key, p] of Object.entries(prev.entries)) {
    if (next.entries[key]) continue;
    if (p.active) add(p.kind === "lo" ? "lo_inactive" : "disappeared", key, p, { from: p.firm, to: null });
  }
  return { events, broken: false };
}

/** "JANE Q. DOE-SMITH" → "Jane Q. Doe-Smith". */
export const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()).trim();
