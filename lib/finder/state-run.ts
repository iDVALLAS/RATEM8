/**
 * lib/finder/state-run.ts — the morning run of public state files (D106, D106.1). SERVER-ONLY.
 *
 * Each adapter whose switch is on (FINDER_<STATE>_<KIND>="true", sources.ts) is fetched no more often
 * than its publisher refreshes it (`file.everyDays`), oldest first, inside a time budget so the rest of
 * the morning run keeps its time (a file that doesn't fit waits for tomorrow, first in line). Each is
 * read into a snapshot, compared with the last one, and the changes are kept as platform events (public
 * license facts, no book's data). A real estate list's new licensees are then looked for on the other
 * states' lists (cross.ts, "new to this state"). The books pick the events up on their next sync.
 * A failed download, an oversized file, a changed layout or a list that lost half its people changes
 * nothing. Platform events older than FILE_RUN.keepDays are pruned. Nothing here goes to an AI model.
 */
import { report } from "@/lib/monitoring";
import { caDreMloAdapter } from "./adapters/ca-dre-mlo";
import { caDreAdapter, caDreNewAdapter } from "./adapters/ca-dre";
import { flDbprAdapter } from "./adapters/fl-dbpr";
import { ctDobMloAdapter, flOfrMloAdapter, nyDfsMloAdapter } from "./adapters/lo-files";
import { coDreAdapter, ctDcpAdapter, deDprAdapter, nyDosAdapter } from "./adapters/open-data";
import { txTrecAdapter, txTrecAppsAdapter } from "./adapters/tx-trec";
import { candidatesIn, newcomersOf, newInStateEvents, type Candidate } from "./cross";
import { diffSnapshots, mergeFeed, type Snapshot, type StateAdapter } from "./engine";
import { STATE_FILES, sourceById, sourceSwitchOn } from "./sources";
import { finderStore } from "./store";
import type { FinderEvent, SourceId } from "./types";

export const ADAPTERS: StateAdapter[] = [caDreMloAdapter, txTrecAdapter, txTrecAppsAdapter, caDreAdapter, caDreNewAdapter, nyDosAdapter, coDreAdapter, ctDcpAdapter, deDprAdapter, flDbprAdapter, ctDobMloAdapter, flOfrMloAdapter, nyDfsMloAdapter];

export const FILE_RUN = {
  /** The run stops starting new files after this long (the morning run has 300 s in all). */
  budgetMs: 150_000,
  /** Platform events are kept this long (a book looks back 400 days). */
  keepDays: 400,
  /** At most this many of one run's new licensees are looked for on the other states' lists. */
  crossMax: 2000,
} as const;

export type RunStatus = "off" | "not_due" | "no_time" | "ran" | "baseline" | "broken" | "failed";
export type StateRun = { source: SourceId; status: RunStatus; people?: number; events?: number };
export type FileStatus = { checked: string | null; tried: string | null; rows: number | null; status: RunStatus | null };

const DAY = 86400000;

/** Today's new licensees on a real estate list, looked for on every other state's list that's been read. */
async function crossState(events: FinderEvent[], snap: Snapshot): Promise<FinderEvent[]> {
  const newcomers = newcomersOf(events, snap).slice(0, FILE_RUN.crossMax);
  if (!newcomers.length) return [];
  const found = new Map<string, Candidate[]>();
  for (const s of STATE_FILES) {
    if (s.file?.role !== "re_roster" || s.id === snap.source) continue;
    // One other list in memory at a time.
    const other = await finderStore().snapshot(s.id);
    if (!other) continue;
    for (const [k, v] of candidatesIn(newcomers, other)) found.set(k, [...(found.get(k) ?? []), ...v]);
  }
  return newInStateEvents(newcomers, found);
}

/** Reads one file's bytes into today's snapshot and keeps the changes. Used by the run and by tests (with fixtures). */
export async function applyStateFile(adapter: StateAdapter, files: Uint8Array | Uint8Array[], now = new Date()): Promise<StateRun> {
  const store = finderStore();
  const src = adapter.source;
  const next = await adapter.parse(files instanceof Uint8Array ? [files] : files, now.toISOString());
  const prev = await store.snapshot(src);
  const { events, broken } = diffSnapshots(prev, next);
  const people = Object.keys(next.entries).length;
  if (broken) {
    await store.setMeta(`status:${src}`, "broken");
    return { source: src, status: "broken", people };
  }
  const cross = !next.feed && sourceById(src).file?.role === "re_roster" ? await crossState(events, next) : [];
  const all = [...events, ...cross];
  if (all.length) await store.addEvents(all);
  await store.putSnapshot(next.feed ? mergeFeed(prev, next) : next);
  const status: RunStatus = prev || next.feed ? "ran" : "baseline";
  await Promise.all([store.setMeta(`checked:${src}`, next.takenAt), store.setMeta(`rows:${src}`, String(people)), store.setMeta(`status:${src}`, status)]);
  return { source: src, status, people, events: all.length };
}

/** Whether a file is due: never tried, or tried at least `everyDays` ago. */
export function isDue(tried: string | null, everyDays: number, now: Date): boolean {
  if (!tried) return true;
  const last = Date.parse(`${tried.slice(0, 10)}T12:00:00Z`);
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(last) || today - last >= everyDays * DAY;
}

export async function runStateFiles(now = new Date(), opts: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; budgetMs?: number; clock?: () => number } = {}): Promise<StateRun[]> {
  const store = finderStore();
  const clock = opts.clock ?? Date.now;
  const start = clock();
  const budget = opts.budgetMs ?? FILE_RUN.budgetMs;
  const day = now.toISOString().slice(0, 10);
  const out: StateRun[] = [];
  const due: { a: StateAdapter; tried: string | null }[] = [];
  for (const a of ADAPTERS) {
    const s = sourceById(a.source);
    if (!sourceSwitchOn(s, opts.env)) {
      out.push({ source: a.source, status: "off" });
      continue;
    }
    const tried = await store.meta(`run:${a.source}`);
    if (!isDue(tried, s.file?.everyDays ?? 1, now)) out.push({ source: a.source, status: "not_due" });
    else due.push({ a, tried });
  }
  // Oldest first, so a file that waited for time goes first tomorrow.
  due.sort((x, y) => (x.tried ?? "").localeCompare(y.tried ?? ""));
  for (const { a } of due) {
    if (clock() - start > budget) {
      out.push({ source: a.source, status: "no_time" });
      continue;
    }
    await store.setMeta(`run:${a.source}`, day);
    try {
      out.push(await applyStateFile(a, await a.fetch(opts.fetcher ?? fetch), now));
    } catch (e) {
      report("error", e, { route: "finder", stage: a.source });
      await store.setMeta(`status:${a.source}`, "failed");
      out.push({ source: a.source, status: "failed" });
    }
  }
  if (out.some((r) => r.status === "ran" || r.status === "baseline")) {
    await store.prunePlatform(new Date(now.getTime() - FILE_RUN.keepDays * DAY).toISOString().slice(0, 10)).catch((e) => report("error", e, { route: "finder", stage: "prune" }));
  }
  return out;
}

/** When a source last ran (for the data page). */
export async function lastChecked(source: string): Promise<string | null> {
  return finderStore().meta(`checked:${source}`);
}

/** Last read, last tried, people on the last good read and how it went (for the data page). */
export async function fileStatus(source: SourceId): Promise<FileStatus> {
  const store = finderStore();
  const [checked, tried, rows, status] = await Promise.all([store.meta(`checked:${source}`), store.meta(`run:${source}`), store.meta(`rows:${source}`), store.meta(`status:${source}`)]);
  return { checked, tried, rows: rows === null ? null : Number(rows), status: (status as RunStatus | null) ?? null };
}
