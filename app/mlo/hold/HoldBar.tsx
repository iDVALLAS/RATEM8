"use client";

import { useEffect, useId, useState } from "react";
import { HOLD_COPY as H } from "@/lib/content/hold";
import type { HoldWhy } from "@/lib/hold/policy";
import HoldButton from "./HoldButton";
import { useHold } from "./HoldRoot";

/** D104: the one-time "press and hold" tip (once per person: saved in their settings). */
export function HoldTip() {
  const { tipSeen, markTip } = useHold();
  if (tipSeen) return null;
  return (
    <div className="cc-pv__tip" data-hold-tip="">
      <span><strong>{H.tip.title}</strong> {H.tip.body}</span>
      <button type="button" className="cc-pv__tipok" onClick={markTip}>{H.tip.ok}</button>
    </div>
  );
}

const WHY_LABEL: Record<HoldWhy, string> = { blocked: H.blocked, needs: H.ticksFirst, empty: H.writeFirst, unseen: H.readFirst, busy: H.busy, loading: H.sheet.loading };

/**
 * The bottom of every preview: the tip the first time, the 5-second note, the hold button (it says what holding
 * does, or why it can't be held), and a plain button for keyboards and screen readers (it shows when it has focus).
 * Both are submit buttons of the preview's form; the form decides (only a hold or the plain button counts).
 */
export default function HoldBar({
  label,
  long,
  danger,
  state,
  onFire,
  onPlain,
  plainLabel,
  describedBy,
  note,
  what,
}: {
  label: string;
  long?: boolean;
  danger?: boolean;
  state: { ok: true } | { ok: false; why: HoldWhy };
  onFire: () => void;
  onPlain: () => void;
  plainLabel: string;
  describedBy?: string;
  /** The 5-second line (default: the send one). */
  note?: string;
  /** D118: one short line over the hold saying exactly what it confirms. */
  what?: string;
}) {
  const id = useId();
  const { markTip } = useHold();
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  return (
    <div className="cc-pv__bar">
      <HoldTip />
      <p className="cc-pv__delay" id={`${id}-d`}>{note ?? H.delayNote}</p>
      <HoldButton
        label={state.ok ? label : WHY_LABEL[state.why]}
        long={long}
        danger={danger}
        disabled={!state.ok}
        what={state.ok ? what : undefined}
        describedBy={[describedBy, `${id}-d`].filter(Boolean).join(" ")}
        onFire={() => {
          markTip();
          onFire();
        }}
      />
      <button type="submit" className="cc-sr-focus mlo-btn mlo-btn--ghost" disabled={live && !state.ok} onClick={() => { markTip(); onPlain(); }}>
        {plainLabel}
      </button>
    </div>
  );
}
