"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createPending, UNDO_MS, type HoldResult, type Pending, type PendingItem, type PendingKind } from "@/lib/hold/pending";
import { HOLD_COPY as H } from "@/lib/content/hold";
import { holdTipSeenAction } from "../hold-actions";

/**
 * D104: tap-and-hold's shared state, mounted once by CcShell. It keeps the 5-second wait (one store for the whole
 * tab, so it carries across in-app page changes), shows "Sending in 5s… Undo" and then the result, refreshes the
 * page when something went out, and knows whether this person has seen the one-time tip (saved in their settings).
 */

const browserTimers = {
  now: () => Date.now(),
  set: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
  clear: (h: unknown) => window.clearTimeout(h as number),
};

let store: Pending | null = null;
const pendingStore = (): Pending => (store ??= createPending(browserTimers, UNDO_MS));

type Ctx = {
  tipSeen: boolean;
  markTip: () => void;
  /** Starts the 5-second wait; false when that key is already waiting or sending. */
  schedule: (key: string, kind: PendingKind, run: () => Promise<HoldResult>, after?: (r: HoldResult) => void) => boolean;
  busy: (key: string) => boolean;
};

const HoldCtx = createContext<Ctx | null>(null);

export function useHold(): Ctx {
  const c = useContext(HoldCtx);
  // Outside CcShell (never in Command Center): no tip, a plain store.
  return c ?? { tipSeen: true, markTip: () => undefined, schedule: (key, kind, run, after) => pendingStore().schedule({ key, kind, run, onSettled: after }) !== null, busy: (k) => pendingStore().busy(k) };
}

/** Re-renders when any wait starts, ends or is undone. */
export function usePendingItems(): PendingItem[] {
  return useSyncExternalStore(
    (fn) => pendingStore().subscribe(fn),
    () => pendingStore().items(),
    () => EMPTY,
  );
}
const EMPTY: PendingItem[] = [];

export default function HoldRoot({ tipSeen: seen0, children }: { tipSeen: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const [tipSeen, setTipSeen] = useState(seen0);
  const markTip = useCallback(() => {
    setTipSeen((was) => {
      if (!was) void holdTipSeenAction().catch(() => undefined);
      return true;
    });
  }, []);
  const schedule = useCallback(
    (key: string, kind: PendingKind, run: () => Promise<HoldResult>, after?: (r: HoldResult) => void) =>
      pendingStore().schedule({
        key,
        kind,
        run,
        onSettled: (r) => {
          after?.(r);
          if (r.ok && r.href) router.push(r.href);
          else router.refresh();
        },
      }) !== null,
    [router],
  );
  const ctx = useMemo<Ctx>(() => ({ tipSeen, markTip, schedule, busy: (k) => pendingStore().busy(k) }), [tipSeen, markTip, schedule]);
  return (
    <HoldCtx.Provider value={ctx}>
      {children}
      <HoldToast />
    </HoldCtx.Provider>
  );
}

const WAIT_WORD: Record<PendingKind, (s: number) => string> = { send: H.toast.sending, delete: H.toast.deleting, approve: H.toast.approving, other: H.toast.working };
const UNDONE: Record<PendingKind, string> = { send: H.toast.undone, delete: H.toast.undoneDelete, approve: H.toast.undoneOther, other: H.toast.undoneOther };

/** The line at the bottom: "Sending in 5s… Undo", then "Sent to Maya." (or why not, with its fix). */
function HoldToast() {
  const items = usePendingItems();
  const [, tick] = useState(0);
  const hideAt = useRef<Map<string, number>>(new Map());
  const item = items[items.length - 1] ?? null;
  const live = item && (item.status === "waiting" || item.status === "running");

  // A second-by-second redraw while waiting; finished lines go after a few seconds (failures stay a little longer).
  useEffect(() => {
    if (!item) return;
    const t = window.setInterval(() => {
      tick((n) => n + 1);
      const now = Date.now();
      for (const x of pendingStore().items()) {
        if (x.status === "waiting" || x.status === "running") continue;
        const at = hideAt.current.get(x.id) ?? now + (x.status === "failed" ? 9000 : 4000);
        hideAt.current.set(x.id, at);
        if (now >= at) {
          hideAt.current.delete(x.id);
          pendingStore().clearDone();
        }
      }
    }, 250);
    return () => window.clearInterval(t);
  }, [item]);

  if (!item) return <div className="cc-holdtoast-live" role="status" aria-live="polite" />;
  const secs = Math.max(1, Math.ceil((item.endsAt - Date.now()) / 1000));
  const text =
    item.status === "waiting" ? WAIT_WORD[item.kind](secs)
    : item.status === "running" ? H.toast.running
    : item.status === "undone" ? UNDONE[item.kind]
    : item.message || (item.status === "failed" ? H.toast.failed : H.results.done);
  return (
    <div className={`cc-holdtoast${item.status === "failed" ? " is-bad" : ""}${live ? " is-live" : ""}`} role={item.status === "failed" ? "alert" : "status"} aria-live={item.status === "failed" ? "assertive" : "polite"}>
      <span className="cc-holdtoast__text" data-hold-status={item.status}>{text}</span>
      {item.status === "waiting" ? (
        <button type="button" className="cc-holdtoast__undo" onClick={() => pendingStore().undo(item.id)}>{H.toast.undo}</button>
      ) : item.status === "failed" && item.fix ? (
        <Link className="cc-holdtoast__undo" href={item.fix.href}>{item.fix.label}</Link>
      ) : null}
    </div>
  );
}
