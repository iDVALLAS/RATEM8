/**
 * lib/hold/machine.ts — the rules of tap-and-hold (D104), pure and client-safe, so they can be tested without a
 * browser. `<HoldButton>` feeds it pointer and key events and a timer.
 *
 * - The hold must start on the button (a press that started elsewhere and slid on never counts).
 * - 1 second (1.5 for batches, money and deletes); it fires when the fill completes, while still held.
 * - Moving more than 10px, letting go early, or the browser cancelling the touch cancels it.
 * - It fires once. After firing it stays fired until `reset()` (a new preview).
 * - Enter (not held down, not a repeat) fires at once: on a computer the keyboard is the second step.
 */

export const HOLD_MS = 1000;
export const HOLD_LONG_MS = 1500;
export const MOVE_LIMIT_PX = 10;

export type HoldPhase = "idle" | "holding" | "fired";

export type Hold = {
  readonly phase: HoldPhase;
  readonly duration: number;
  /** A press began on the button. Returns false (nothing starts) when it's disabled or already fired. */
  down(x: number, y: number, now: number, enabled: boolean): boolean;
  /** The pointer moved; true when that cancelled the hold. */
  move(x: number, y: number): boolean;
  /** Let go, or the browser cancelled: a hold that hadn't filled is cancelled. Returns true if it was holding. */
  up(): boolean;
  cancel(): boolean;
  /** The timer: fires (true, once) when the hold has lasted its full time. */
  complete(now: number): boolean;
  /** A key on the button: "fire" for Enter (once, not a repeat), else null. */
  key(key: string, repeat: boolean, enabled: boolean): "fire" | null;
  reset(): void;
};

export function createHold(duration: number = HOLD_MS): Hold {
  let phase: HoldPhase = "idle";
  let sx = 0;
  let sy = 0;
  let started = 0;
  const stop = () => {
    if (phase !== "holding") return false;
    phase = "idle";
    return true;
  };
  return {
    get phase() {
      return phase;
    },
    duration,
    down(x, y, now, enabled) {
      if (!enabled || phase !== "idle") return false;
      phase = "holding";
      sx = x;
      sy = y;
      started = now;
      return true;
    },
    move(x, y) {
      if (phase !== "holding") return false;
      if (Math.hypot(x - sx, y - sy) > MOVE_LIMIT_PX) return stop();
      return false;
    },
    up: stop,
    cancel: stop,
    complete(now) {
      if (phase !== "holding" || now - started < duration) return false;
      phase = "fired";
      return true;
    },
    key(key, repeat, enabled) {
      if (key !== "Enter" || repeat || !enabled || phase === "fired") return null;
      phase = "fired";
      return "fire";
    },
    reset() {
      phase = "idle";
    },
  };
}
