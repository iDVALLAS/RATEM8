"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { floatCopy as F } from "@/lib/content/concierge-float";

const OPEN_EVENT = "cc:concierge";
/** Opens the floating Concierge from anywhere in Command Center (the phones' center tab uses it). */
export const openConcierge = () => window.dispatchEvent(new Event(OPEN_EVENT));

// The panel and everything in it load on the first open (or a hover or focus just before), never with the page.
const load = () => import("./ConciergePanel");
const Panel = dynamic(load, { ssr: false, loading: () => null });

/**
 * D98: the floating Concierge button, on every signed-in Command Center page (CcShell mounts it). Desktop: a round,
 * breathing orb above the Report a problem flag, its word shown on hover and focus. Phones and tablets (the bottom
 * tabs, up to 1100px): no floating button; the raised Concierge tab in the middle opens the same panel.
 */
export default function ConciergeFloat() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const show = useCallback(() => {
    opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : btn.current;
    setMounted(true);
    setOpen(true);
  }, []);
  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [show]);
  const close = useCallback(() => {
    setOpen(false);
    // Focus goes back to whatever opened it (this button, or the phone tab).
    const back = opener.current && opener.current.isConnected && opener.current.offsetParent !== null ? opener.current : btn.current;
    window.setTimeout(() => back?.focus(), 0);
  }, []);
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="cc-float-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={F.buttonLabel}
        onClick={show}
        onPointerEnter={() => void load()}
        onFocus={() => void load()}
      >
        <span className="cc-orb" aria-hidden="true" />
        <span className="cc-float-btn__label" aria-hidden="true">{F.button}</span>
      </button>
      {mounted ? <Panel open={open} onClose={close} /> : null}
    </>
  );
}
