/**
 * lib/hold/pending.ts — the 5-second wait after a hold (D104), pure and client-safe.
 *
 * Why the wait lives in the browser (owner rule 4, "pick the robust one"): the hold schedules the real server
 * action to run 5 seconds later, and Undo just cancels that timer, so nothing reaches the server at all until the 5
 * seconds are up. There's no new queue on the server, no new send path, and nothing that can go out on its own after
 * the page is gone: if the page is closed (or crashes, or loses its connection) inside the 5 seconds, nothing is
 * sent. A server-side 5-second release would need its own store, a cancel route that can lose a race with the
 * release, and a background runner on a plan that only has a daily cron; it would also send after the loan officer
 * had closed the page, which is the surprise the hold is meant to prevent. The copy says so (HOLD_COPY.delayNote).
 *
 * One item per `key` at a time (a typed message can't be sent twice while it waits or runs).
 */

export const UNDO_MS = 5000;

export type HoldResult = { ok: true; message: string; href?: string | null } | { ok: false; error: string; fix?: { href: string; label: string } | null };

export type PendingKind = "send" | "delete" | "approve" | "other";

export type PendingItem = {
  id: string;
  key: string;
  kind: PendingKind;
  /** When the wait ends (ms). */
  endsAt: number;
  status: "waiting" | "running" | "done" | "failed" | "undone";
  /** The result line once it ran. */
  message: string | null;
  href: string | null;
  fix: { href: string; label: string } | null;
};

export type Timers = {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

export type Pending = {
  /** Starts the wait; `run` is called once after it unless undone. Returns null when that key is already busy. */
  schedule(o: { key: string; kind: PendingKind; run: () => Promise<HoldResult>; onSettled?: (r: HoldResult) => void }): string | null;
  /** Cancels a waiting item. False once it has started running (too late to undo). */
  undo(id: string): boolean;
  /** Whether a key is waiting or running. */
  busy(key: string): boolean;
  items(): PendingItem[];
  /** Drops finished items from the list. */
  clearDone(): void;
  subscribe(fn: () => void): () => void;
};

let seq = 0;

export function createPending(timers: Timers, delayMs: number = UNDO_MS): Pending {
  let list: PendingItem[] = [];
  const handles = new Map<string, unknown>();
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  const update = (id: string, patch: Partial<PendingItem>) => {
    list = list.map((x) => (x.id === id ? { ...x, ...patch } : x));
    emit();
  };
  return {
    schedule({ key, kind, run, onSettled }) {
      if (list.some((x) => x.key === key && (x.status === "waiting" || x.status === "running"))) return null;
      const id = `h${++seq}`;
      list = [...list.filter((x) => x.key !== key), { id, key, kind, endsAt: timers.now() + delayMs, status: "waiting", message: null, href: null, fix: null }];
      emit();
      handles.set(
        id,
        timers.set(() => {
          handles.delete(id);
          const cur = list.find((x) => x.id === id);
          if (!cur || cur.status !== "waiting") return;
          update(id, { status: "running" });
          let settled = false;
          const settle = (r: HoldResult) => {
            if (settled) return;
            settled = true;
            update(id, r.ok ? { status: "done", message: r.message, href: r.href ?? null } : { status: "failed", message: r.error, fix: r.fix ?? null });
            onSettled?.(r);
          };
          let p: Promise<HoldResult>;
          try {
            p = Promise.resolve(run());
          } catch (e) {
            p = Promise.reject(e);
          }
          p.then(settle, () => settle({ ok: false, error: "" }));
        }, delayMs),
      );
      return id;
    },
    undo(id) {
      const cur = list.find((x) => x.id === id);
      if (!cur || cur.status !== "waiting") return false;
      timers.clear(handles.get(id));
      handles.delete(id);
      update(id, { status: "undone" });
      return true;
    },
    busy(key) {
      return list.some((x) => x.key === key && (x.status === "waiting" || x.status === "running"));
    },
    items() {
      return list;
    },
    clearDone() {
      const before = list.length;
      list = list.filter((x) => x.status === "waiting" || x.status === "running");
      if (list.length !== before) emit();
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
