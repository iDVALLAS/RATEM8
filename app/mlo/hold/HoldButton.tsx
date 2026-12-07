"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createHold, HOLD_LONG_MS, HOLD_MS } from "@/lib/hold/machine";
import { HOLD_COPY as H } from "@/lib/content/hold";

/**
 * D104: the hold button. Press and hold for a second (1.5 for batches, money and deletes): it fills, then fires once.
 * The press must start on the button; moving more than 10px, letting go early or the browser cancelling the touch
 * cancels it. Enter (on a computer) fires at once; holding Space for the same time works too. No long-press menu, no
 * text selection, 44px or more. The fill is a transform (scaleX) only; with reduced motion there's no fill, the same
 * timing, and the label reads "Hold…".
 *
 * D118: a ring fills around a dot at the start of the label while it's held (two half-rings turned with transforms,
 * so it's transform-only too), and `what`, when given, is one short line above the button saying exactly what holding
 * confirms ("Buy 112 holiday notecards · $228.48 · charged to your Thanks.io"); it reads as part of the button's
 * description and stands out while held.
 *
 * Without JavaScript it's a plain submit button (the page still works). After a hold, a click that lands on whatever
 * is under the finger as the sheet closes is swallowed for a moment.
 */
export default function HoldButton({
  label,
  long = false,
  danger = false,
  disabled = false,
  onFire,
  describedBy,
  className,
  what,
}: {
  label: string;
  long?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onFire: () => void;
  describedBy?: string;
  className?: string;
  /** D118: one short line saying exactly what holding confirms. */
  what?: string;
}) {
  const whatId = useId();
  const duration = long ? HOLD_LONG_MS : HOLD_MS;
  const hold = useRef(createHold(duration));
  const timer = useRef<number | null>(null);
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const [reduced, setReduced] = useState(false);
  // Before JavaScript runs it's a plain submit (the server checks everything again), so it's never disabled then.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  const fire = useRef(onFire);
  fire.current = onFire;

  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);
  // A new preview (or the button coming back) starts fresh.
  useEffect(() => {
    if (!disabled) hold.current.reset();
  }, [disabled]);

  const stopTimer = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const cancel = () => {
    stopTimer();
    if (hold.current.cancel()) {
      setHolding(false);
      setHint(true);
    }
  };
  const swallowNextClick = () => {
    const until = Date.now() + 450;
    const stop = (e: Event) => {
      if (Date.now() > until) return document.removeEventListener("click", stop, true);
      const t = e.target as Element | null;
      if (t?.closest?.(".cc-holdtoast")) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", stop, true);
    window.setTimeout(() => document.removeEventListener("click", stop, true), 500);
  };
  const done = () => {
    stopTimer();
    setHolding(false);
    setHint(false);
    swallowNextClick();
    fire.current();
  };
  const begin = (x: number, y: number) => {
    if (!hold.current.down(x, y, Date.now(), !disabled)) return;
    setHolding(true);
    setHint(false);
    timer.current = window.setTimeout(() => {
      if (hold.current.complete(Date.now())) done();
    }, duration);
  };

  const text = disabled ? label : holding && reduced ? H.holding : label;
  return (
    <span className={["cc-hold-wrap", holding ? "is-holding" : ""].filter(Boolean).join(" ")}>
      {what ? <span className="cc-hold__what" id={whatId} data-hold-what="">{what}</span> : null}
      <button
        type="submit"
        className={["cc-hold", danger ? "cc-hold--danger" : "", holding ? "is-holding" : "", className ?? ""].filter(Boolean).join(" ")}
        style={{ ["--hold-ms" as string]: `${duration}ms` }}
        disabled={live && disabled}
        aria-describedby={[what ? whatId : "", describedBy ?? ""].filter(Boolean).join(" ") || undefined}
        data-hold=""
        data-blocked={disabled ? "" : undefined}
        data-hold-ms={duration}
        onPointerDown={(e) => {
          if (e.button !== 0 || disabled) return;
          e.preventDefault();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* not supported */
          }
          begin(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (hold.current.move(e.clientX, e.clientY)) cancel();
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (hold.current.key("Enter", e.repeat, !disabled) === "fire") done();
          } else if (e.key === " " && !e.repeat) {
            e.preventDefault();
            begin(0, 0);
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " ") cancel();
        }}
        // Pointer and keyboard are handled above; a plain click (a tap, or a key's own click) never submits by itself.
        onClick={(e) => e.preventDefault()}
      >
        <span className="cc-hold__fill" aria-hidden="true" />
        <span className="cc-hold__label">
          {disabled ? null : (
            <span className="cc-hold__ring" aria-hidden="true">
              <span className="cc-hold__half cc-hold__half--r"><i /></span>
              <span className="cc-hold__half cc-hold__half--l"><i /></span>
            </span>
          )}
          <span>{text}</span>
        </span>
      </button>
      <span className="cc-hold__hint" role="status" aria-live="polite">{hint && !disabled ? H.tooShort : ""}</span>
    </span>
  );
}
