import { describe, expect, it, vi } from "vitest";
import { createHold, HOLD_LONG_MS, HOLD_MS, MOVE_LIMIT_PX } from "./machine";
import { createPending, UNDO_MS, type HoldResult } from "./pending";
import { blanksIn, holdState, typedOk } from "./policy";

/** D104: the rules of tap-and-hold, the 5-second wait with Undo, and when the hold may be held. */
describe("the hold (HoldButton's rules)", () => {
  it("fires after the full time while still held, and only once", () => {
    const h = createHold();
    expect(h.duration).toBe(HOLD_MS);
    expect(h.down(10, 10, 0, true)).toBe(true);
    expect(h.complete(HOLD_MS - 1)).toBe(false);
    expect(h.complete(HOLD_MS)).toBe(true);
    expect(h.phase).toBe("fired");
    expect(h.complete(HOLD_MS + 500)).toBe(false);
    expect(h.down(10, 10, HOLD_MS + 600, true)).toBe(false);
    expect(h.key("Enter", false, true)).toBeNull();
  });

  it("is 1.5 seconds for batches, money and deletes", () => {
    const h = createHold(HOLD_LONG_MS);
    h.down(0, 0, 0, true);
    expect(h.complete(HOLD_MS)).toBe(false);
    expect(h.complete(HOLD_LONG_MS)).toBe(true);
  });

  it("cancels when the pointer moves more than 10px, and not before", () => {
    const h = createHold();
    h.down(0, 0, 0, true);
    expect(h.move(6, 8)).toBe(false); // exactly 10px
    expect(h.phase).toBe("holding");
    expect(h.move(MOVE_LIMIT_PX + 1, 0)).toBe(true);
    expect(h.phase).toBe("idle");
    expect(h.complete(HOLD_MS * 2)).toBe(false);
  });

  it("cancels when let go early or when the browser cancels the touch", () => {
    const h = createHold();
    h.down(0, 0, 0, true);
    expect(h.up()).toBe(true);
    expect(h.complete(HOLD_MS)).toBe(false);
    h.down(0, 0, 0, true);
    expect(h.cancel()).toBe(true);
    expect(h.complete(HOLD_MS)).toBe(false);
  });

  it("must start on the button: a move or a timer with no press does nothing", () => {
    const h = createHold();
    expect(h.move(100, 100)).toBe(false);
    expect(h.complete(5000)).toBe(false);
    expect(h.up()).toBe(false);
  });

  it("never starts when disabled (a blocked send, an unseen draft)", () => {
    const h = createHold();
    expect(h.down(0, 0, 0, false)).toBe(false);
    expect(h.complete(HOLD_MS)).toBe(false);
    expect(h.key("Enter", false, false)).toBeNull();
  });

  it("Enter fires at once on a computer, once, never on a key repeat or another key", () => {
    const h = createHold();
    expect(h.key(" ", false, true)).toBeNull();
    expect(h.key("Enter", true, true)).toBeNull();
    expect(h.key("Enter", false, true)).toBe("fire");
    expect(h.key("Enter", false, true)).toBeNull();
    h.reset();
    expect(h.key("Enter", false, true)).toBe("fire");
  });
});

function fakeTimers() {
  let now = 0;
  let seq = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    set: (fn: () => void, ms: number) => {
      const id = ++seq;
      due.set(id, { at: now + ms, fn });
      return id;
    },
    clear: (h: unknown) => void due.delete(h as number),
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...due]) if (t.at <= now) {
        due.delete(id);
        t.fn();
      }
    },
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("the 5-second wait with Undo (lib/hold/pending.ts)", () => {
  it("sends nothing when undone inside the 5 seconds", async () => {
    const t = fakeTimers();
    const q = createPending(t);
    const run = vi.fn(async (): Promise<HoldResult> => ({ ok: true, message: "Sent." }));
    const id = q.schedule({ key: "draft:p1", kind: "send", run })!;
    expect(q.items()[0].status).toBe("waiting");
    expect(q.items()[0].endsAt).toBe(UNDO_MS);
    t.advance(4999);
    expect(q.undo(id)).toBe(true);
    t.advance(10_000);
    await flush();
    expect(run).not.toHaveBeenCalled();
    expect(q.items()[0].status).toBe("undone");
    expect(q.busy("draft:p1")).toBe(false);
  });

  it("sends exactly once after 5 seconds when not undone, and Undo is then too late", async () => {
    const t = fakeTimers();
    const q = createPending(t);
    const settled = vi.fn();
    const run = vi.fn(async (): Promise<HoldResult> => ({ ok: true, message: "Sent to Maya." }));
    const id = q.schedule({ key: "draft:p1", kind: "send", run, onSettled: settled })!;
    t.advance(UNDO_MS - 1);
    expect(run).not.toHaveBeenCalled();
    t.advance(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(q.undo(id)).toBe(false);
    await flush();
    expect(q.items()[0]).toMatchObject({ status: "done", message: "Sent to Maya." });
    expect(settled).toHaveBeenCalledWith({ ok: true, message: "Sent to Maya." });
    t.advance(60_000);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps a typed send disabled while it waits or runs: one at a time per key", async () => {
    const t = fakeTimers();
    const q = createPending(t);
    let finish: (r: HoldResult) => void = () => undefined;
    const run = vi.fn(() => new Promise<HoldResult>((r) => (finish = r)));
    const other = vi.fn(async (): Promise<HoldResult> => ({ ok: true, message: "Sent." }));
    expect(q.schedule({ key: "compose:c1", kind: "send", run })).not.toBeNull();
    expect(q.busy("compose:c1")).toBe(true);
    expect(q.schedule({ key: "compose:c1", kind: "send", run })).toBeNull();
    expect(q.schedule({ key: "compose:c2", kind: "send", run: other })).not.toBeNull();
    t.advance(UNDO_MS);
    expect(q.busy("compose:c1")).toBe(true); // running
    expect(q.schedule({ key: "compose:c1", kind: "send", run })).toBeNull();
    finish({ ok: false, error: "Not allowed now." });
    await flush();
    expect(q.busy("compose:c1")).toBe(false);
    expect(q.items().find((x) => x.key === "compose:c1")).toMatchObject({ status: "failed", message: "Not allowed now." });
  });

  it("a server error reads as a failure, never as sent", async () => {
    const t = fakeTimers();
    const q = createPending(t);
    q.schedule({ key: "k", kind: "delete", run: async () => { throw new Error("boom"); } });
    t.advance(UNDO_MS);
    await flush();
    await flush();
    expect(q.items()[0].status).toBe("failed");
  });

  it("tells listeners, and clears finished lines", async () => {
    const t = fakeTimers();
    const q = createPending(t);
    const seen = vi.fn();
    const off = q.subscribe(seen);
    const id = q.schedule({ key: "k", kind: "send", run: async () => ({ ok: true, message: "ok" }) })!;
    q.undo(id);
    expect(seen).toHaveBeenCalledTimes(2);
    q.clearDone();
    expect(q.items()).toEqual([]);
    off();
  });
});

describe("when the hold may be held (owner rules 6–8)", () => {
  const ok = { seen: true };
  it("a send the contact rules block can't be held", () => {
    expect(holdState({ ...ok, blocked: true })).toEqual({ ok: false, why: "blocked" });
  });
  it("an unseen draft can't be held: the words must have been on screen", () => {
    expect(holdState({ seen: false })).toEqual({ ok: false, why: "unseen" });
    expect(holdState({ seen: true })).toEqual({ ok: true });
  });
  it("needs words, finished ticks and typed words, and nothing already in flight", () => {
    expect(holdState({ ...ok, empty: true })).toEqual({ ok: false, why: "empty" });
    expect(holdState({ ...ok, needs: true })).toEqual({ ok: false, why: "needs" });
    expect(holdState({ ...ok, busy: true })).toEqual({ ok: false, why: "busy" });
    expect(holdState({ ...ok, loading: true })).toEqual({ ok: false, why: "loading" });
  });
  it("blocked wins over everything (the reason shows first)", () => {
    expect(holdState({ seen: false, blocked: true, empty: true, busy: true })).toEqual({ ok: false, why: "blocked" });
  });
  it("finds an LOA letter's blanks once each", () => {
    expect(blanksIn("Request to open escrow: [property address]", "Loan amount: [loan amount]\nProperty: [property address]")).toEqual(["property address", "loan amount"]);
    expect(blanksIn("Escrow fee estimate", "Hi Dana, could you send your fees?")).toEqual([]);
  });
  it("matches a typed confirmation word (DELETE, UNDO, a tag's name)", () => {
    expect(typedOk(" delete ", "DELETE")).toBe(true);
    expect(typedOk("DELET", "DELETE")).toBe(false);
    expect(typedOk("", "")).toBe(false);
  });
});

import { MemoryPrefsStore, markHoldTipSeen, prefsFor, setPrefsStoreForTests } from "@/lib/profile/prefs";

describe("the one-time tip (saved in cc_user_prefs, not the browser)", () => {
  it("starts unseen, is saved once seen, and keeps the other settings", async () => {
    const store = new MemoryPrefsStore();
    setPrefsStoreForTests(store);
    try {
      const u = { id: "lo-tip", mloId: null };
      expect((await prefsFor(u)).holdTipSeen).toBe(false);
      await store.put({ ...(await prefsFor(u)), leadAlert: "both", alertPhone: "+12065550123" });
      await markHoldTipSeen(u);
      const p = await prefsFor(u);
      expect(p.holdTipSeen).toBe(true);
      expect(p.leadAlert).toBe("both");
      await markHoldTipSeen(u);
      expect((await prefsFor(u)).holdTipSeen).toBe(true);
      // An odd stored value reads as unseen.
      await store.put({ ...p, holdTipSeen: "yes" as unknown as boolean });
      expect((await prefsFor(u)).holdTipSeen).toBe(false);
    } finally {
      setPrefsStoreForTests(null);
    }
  });
});
