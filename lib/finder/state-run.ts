/**
 * lib/finder/state-run.ts — the morning run of public state files (D106). SERVER-ONLY.
 *
 * Each adapter whose switch is on (California's loan officer list: FINDER_CA_MLO="true") is fetched
 * at most once a day, read into a snapshot, compared with yesterday's, and the changes are kept as
 * platform events (public license facts, no book's data). The books pick them up on their next sync.
 * A failed download, an oversized file or a file that lost half its people changes nothing.
 */
import { report } from "@/lib/monitoring";
import { caDreMloAdapter } from "./adapters/ca-dre-mlo";
import { diffSnapshots, type StateAdapter } from "./engine";
import { sourceById, sourceSwitchOn } from "./sources";
import { finderStore } from "./store";

export const ADAPTERS: StateAdapter[] = [caDreMloAdapter];

export type StateRun = { source: string; status: "off" | "done_today" | "ran" | "baseline" | "broken" | "failed"; people?: number; events?: number };

/** Reads one file's bytes into today's snapshot and keeps the changes. Used by the run and by tests (with a fixture). */
export async function applyStateFile(adapter: StateAdapter, buf: Uint8Array, now = new Date()): Promise<StateRun> {
  const store = finderStore();
  const next = adapter.parse(buf, now.toISOString());
  const prev = await store.snapshot(adapter.source);
  const { events, broken } = diffSnapshots(prev, next);
  const people = Object.keys(next.entries).length;
  if (broken) return { source: adapter.source, status: "broken", people };
  if (events.length) await store.addEvents(events);
  await store.putSnapshot(next);
  await store.setMeta(`checked:${adapter.source}`, next.takenAt);
  return { source: adapter.source, status: prev ? "ran" : "baseline", people, events: events.length };
}

async function download(url: string, maxBytes: number, fetcher: typeof fetch): Promise<Uint8Array> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(45000), headers: { "User-Agent": "MLO Command Center (public license file)" } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error("too large");
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("too large");
  return buf;
}

export async function runStateFiles(now = new Date(), opts: { fetcher?: typeof fetch; env?: Record<string, string | undefined> } = {}): Promise<StateRun[]> {
  const store = finderStore();
  const day = now.toISOString().slice(0, 10);
  const out: StateRun[] = [];
  for (const a of ADAPTERS) {
    if (!sourceSwitchOn(sourceById(a.source), opts.env)) {
      out.push({ source: a.source, status: "off" });
      continue;
    }
    if ((await store.meta(`run:${a.source}`)) === day) {
      out.push({ source: a.source, status: "done_today" });
      continue;
    }
    await store.setMeta(`run:${a.source}`, day);
    try {
      out.push(await applyStateFile(a, await download(a.url, a.maxBytes, opts.fetcher ?? fetch), now));
    } catch (e) {
      report("error", e, { route: "finder", stage: a.source });
      out.push({ source: a.source, status: "failed" });
    }
  }
  return out;
}

/** When a source last ran (for the data page). */
export async function lastChecked(source: string): Promise<string | null> {
  return finderStore().meta(`checked:${source}`);
}
