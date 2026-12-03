/**
 * lib/finder/adapters/shared.ts — what the D106.1 state file adapters share. Pure.
 *
 * Each adapter reads only the columns it keeps (name, license, type, status, dates, the firm and,
 * where the file gives a business address, the business city). Every other column, above all
 * mailing or home addresses and phones, is never read into a snapshot.
 */
import { columns, csvRows, decodeText, type ColumnSpec } from "../table";
import { licenseCoreKey } from "../keys-pure";
import type { Snapshot, SnapshotEntry } from "../engine";
import type { SourceId } from "../types";

/** Calls `onRow` for every data row of every CSV file (each file has its own header row). */
export function eachCsvRow<K extends string>(files: Uint8Array[], spec: ColumnSpec<K>, required: readonly NoInfer<K>[], onRow: (get: (k: K) => string) => void) {
  for (const f of files) {
    let at: Record<K, number> | null = null;
    for (const row of csvRows(decodeText(f))) {
      if (!at) {
        at = columns(row, spec, required);
        continue;
      }
      const idx = at;
      onRow((k) => (idx[k] >= 0 ? (row[idx[k]] ?? "").trim() : ""));
    }
    if (!at) throw new Error("empty file");
  }
}

/** A license's snapshot key: "<ST>:<core number>" (see licenseCoreKey), or null without a number. */
export const keyOf = (state: string, license: string) => licenseCoreKey(state, license);

export function snapshotOf(source: SourceId, takenAt: string, entries: Record<string, SnapshotEntry>, feed = false): Snapshot {
  if (!Object.keys(entries).length && !feed) throw new Error("no licensees read");
  return feed ? { source, takenAt, entries, feed: true } : { source, takenAt, entries };
}

/** "Active", "Probation - Active", "ACTIVE" yes; "Inactive", "Expired", "Probation - Inactive" no. */
export const activeWord = (s: string) => /\bactive\b/i.test(s) && !/\binactive\b/i.test(s);
