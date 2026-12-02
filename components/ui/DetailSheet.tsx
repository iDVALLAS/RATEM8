"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * SheetPanel (D104) — the panel DetailSheet opens, on its own so other sheets (the tap-and-hold preview) can open
 * it themselves: a bottom sheet on phones, a centred dialog from lg up, rendered into <body>. Esc, the backdrop or ×
 * closes it; focus moves in, Tab stays inside, and focus goes back to whatever had it before (or `returnTo`).
 */
export function SheetPanel({
  open,
  onClose,
  title,
  sub,
  closeLabel = "Close",
  className,
  returnTo,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** A line under the title. */
  sub?: React.ReactNode;
  closeLabel?: string;
  className?: string;
  /** Where focus goes when it closes (default: what had focus when it opened). */
  returnTo?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const back = returnTo?.current ?? null;
    panel.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // A pop-up opened from inside the sheet (an "i" tip) handles its own keys.
    const inOther = () => {
      const at = document.activeElement;
      return !!at && !!panel.current && !panel.current.contains(at) && !!at.closest('[role="dialog"]');
    };
    const onKey = (e: KeyboardEvent) => {
      if (inOther()) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panel.current || !panel.current.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !panel.current.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
      const to = back ?? before;
      if (to && document.contains(to)) to.focus();
    };
  }, [open, returnTo]);

  if (!open) return null;
  return createPortal(
    <div className={className ? `detail-sheet ${className}` : "detail-sheet"} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`}>
      <div className="detail-sheet__backdrop" onClick={() => close.current()} />
      <div className="detail-sheet__panel" ref={panel} tabIndex={-1}>
        <span aria-hidden="true" className="detail-sheet__grip" />
        <div className="detail-sheet__head">
          <div className="detail-sheet__titles">
            <h2 id={`${id}-t`} className="detail-sheet__title">
              {title}
            </h2>
            {sub ? <p className="detail-sheet__sub">{sub}</p> : null}
          </div>
          <button type="button" className="detail-sheet__x" aria-label={closeLabel} onClick={() => close.current()}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="detail-sheet__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * DetailSheet — a "Detail" button that opens a panel (v24): a bottom
 * sheet on phones, a centred dialog from lg up. Esc, the backdrop or ×
 * closes it; focus moves in and returns to the button. The content is
 * passed in already rendered (server side), so nothing sensitive or
 * lender-named is bundled here.
 */
export default function DetailSheet({
  label,
  title,
  closeLabel = "Close",
  buttonClassName = "lo-btn-secondary text-[10px]",
  className,
  buttonContent,
  children,
}: {
  label: string;
  /** D77: what the button shows, when it's more than the label (an icon and the label). */
  buttonContent?: React.ReactNode;
  title: string;
  closeLabel?: string;
  buttonClassName?: string;
  /** Extra class on the sheet (D74: "cc-dsheet" gives it Command Center's palette). */
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} type="button" className={buttonClassName} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {buttonContent ?? label}
      </button>
      <SheetPanel open={open} onClose={() => setOpen(false)} title={title} closeLabel={closeLabel} className={className} returnTo={btn}>
        {children}
      </SheetPanel>
    </>
  );
}
