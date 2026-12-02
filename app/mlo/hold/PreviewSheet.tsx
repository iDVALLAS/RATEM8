"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { SheetPanel } from "@/components/ui/DetailSheet";
import { HOLD_COPY as H } from "@/lib/content/hold";

/**
 * D104: a button that opens a preview from the bottom of the screen (a dialog on a computer), on top of DetailSheet's
 * SheetPanel: focus moves in and stays in, Esc or × closes it, focus comes back to the button.
 *
 * Without JavaScript the button is a <details> summary and the same content opens in place (its forms are plain
 * forms, so a page still works), or, with `href`, a link to the page where it can be done. Once JavaScript runs, the
 * in-place copy is dropped and the content is drawn only inside the open sheet (never twice, never hidden in the page).
 */

type Api = { close: () => void; opened: number };
const PreviewCtx = createContext<Api>({ close: () => undefined, opened: 0 });
export const usePreview = () => useContext(PreviewCtx);

export default function PreviewSheet({
  title,
  sub,
  label,
  trigger,
  triggerClassName = "cc-ib",
  href,
  submit,
  tone,
  onOpen,
  open: openProp,
  onOpenChange,
  dataKey,
  children,
}: {
  /** The sheet's heading. */
  title: string;
  sub?: React.ReactNode;
  /** The button's accessible name, e.g. "Preview the draft to Maya Torres". */
  label: string;
  /** What the button shows (an icon, or an icon and words). */
  trigger: React.ReactNode;
  triggerClassName?: string;
  /** No-JS fallback: a link instead of an in-place fold. */
  href?: string;
  /** No-JS fallback: the button submits the form it sits in (a composer's own form). */
  submit?: boolean;
  tone?: "danger";
  onOpen?: () => void;
  /** Controlled open state (a deep link that opens it). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** For tests and QA: data-preview on the button. */
  dataKey?: string;
  children: React.ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const open = openProp ?? own;
  const [opened, setOpened] = useState(0);
  const btn = useRef<HTMLElement | null>(null);
  const setOpen = useCallback(
    (v: boolean) => {
      if (openProp === undefined) setOwn(v);
      onOpenChange?.(v);
      if (v) {
        setOpened((n) => n + 1);
        onOpen?.();
      }
    },
    [openProp, onOpenChange, onOpen],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);
  const go = (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(true);
  };
  // Once JavaScript runs, the content is drawn only inside the open sheet (the in-place fold is for no-JS only).
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  // Opened from outside (controlled): count it as an opening.
  useEffect(() => {
    if (openProp) setOpened((n) => n + 1);
  }, [openProp]);

  const cls = [triggerClassName, tone === "danger" ? "cc-ib--danger" : ""].filter(Boolean).join(" ");
  const common = { "aria-label": label, "aria-haspopup": "dialog" as const, "aria-expanded": open, "data-preview": dataKey ?? "", className: cls };
  const sheet = (
    <SheetPanel open={open} onClose={close} title={title} sub={sub} closeLabel={H.sheet.close} className={`cc-dsheet cc-pv${tone === "danger" ? " cc-pv--danger" : ""}`} returnTo={btn}>
      <PreviewCtx.Provider value={{ close, opened }}>{children}</PreviewCtx.Provider>
    </SheetPanel>
  );
  if (submit) {
    return (
      <>
        <button ref={(el) => void (btn.current = el)} type="submit" onClick={go} {...common}>
          {trigger}
        </button>
        {sheet}
      </>
    );
  }
  if (href) {
    return (
      <>
        <a ref={(el) => void (btn.current = el)} href={href} onClick={go} {...common}>
          {trigger}
        </a>
        {sheet}
      </>
    );
  }
  return (
    <>
      <details className="cc-pv-fold">
        <summary ref={(el) => void (btn.current = el)} onClick={go} {...common}>
          {trigger}
        </summary>
        {open || live ? null : <div className="cc-pv-inline cc-dsheet">{children}</div>}
      </details>
      {sheet}
    </>
  );
}
