"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { openReport } from "./ReportProblem";
import { FIX } from "@/lib/content/status-fixes";
import { FOCUS_TARGETS, isFocusKey } from "@/lib/concierge/float/focus";

/**
 * D100: the owner's rule, "right from where it's mentioned it should allow me to remedy". Small pieces every
 * "not set" or "not on" status uses for its fix, right beside it:
 *  - AskOwnerButton: for a loan officer when only the owner can turn something on: opens Report a problem with the
 *    kind and the words filled in (they can change them before sending).
 *  - CopySteps: inside the owner's Technical steps, copies the steps as plain text.
 *  - HashOpen (on every page, from CcShell): `?focus=<key>` (lib/concierge/float/focus.ts) opens the right section
 *    and puts the cursor in the right box; an inline edit (`<details data-open-on="booking-link">`) also opens from
 *    its #anchor, so a "Set it up" link elsewhere lands with the box open.
 */
export function AskOwnerButton({ what, className = "mlo-btn mlo-btn--ghost" }: { what: string; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => openReport({ kind: "idea", message: FIX.askMessage(what) })}>
      {FIX.askOwner}
    </button>
  );
}

export function CopySteps({ text: given }: { text?: string } = {}) {
  const [done, setDone] = useState<"" | "copied" | "selected">("");
  const copy = async (btn: HTMLButtonElement) => {
    const body = btn.closest(".cc-tech, [data-copy-root]")?.querySelector<HTMLElement>(".cc-tech__body, [data-copy-body]");
    if (!body && !given) return;
    const clone = body ? (body.cloneNode(true) as HTMLElement) : null;
    clone?.querySelectorAll("[data-copy-skip]").forEach((n) => n.remove());
    const text = given ?? (clone!.innerText || clone!.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
    try {
      await navigator.clipboard.writeText(text);
      setDone("copied");
    } catch {
      if (!body) return;
      const r = document.createRange();
      r.selectNodeContents(body);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      setDone("selected");
    }
  };
  return (
    <div className="mlo-actions" data-copy-skip="">
      <button type="button" className="mlo-btn mlo-btn--ghost" onClick={(e) => copy(e.currentTarget)}>{FIX.copySteps}</button>
      <span className="mlo-note" role="status">{done === "copied" ? FIX.copied : done === "selected" ? FIX.selected : ""}</span>
    </div>
  );
}

export function HashOpen() {
  const path = usePathname();
  // A server action's redirect back to the same page (a refused save → #booking-link) changes only the query.
  const search = useSearchParams()?.toString() ?? "";
  useEffect(() => {
    const fields = "input:not([type=hidden]):not([disabled]), textarea, select, [contenteditable], [role=textbox]";
    const land = (el: HTMLElement) => {
      // Open every fold around it, and the element itself when it's an inline Edit.
      for (let p: HTMLElement | null = el; p; p = p.parentElement) if (p instanceof HTMLDetailsElement) p.open = true;
      // D120.4: a box to type in wins over a link or button before it (Lead sources' "Remove" sits above its form).
      const target = el instanceof HTMLDetailsElement ? (el.querySelector<HTMLElement>(fields) ?? el) : el.matches(`${fields}, a, button`) ? el : (el.querySelector<HTMLElement>(fields) ?? el.querySelector<HTMLElement>("a, button") ?? el);
      // Center its row or section, unless that's taller than most of the screen: then center the box itself.
      const box = target.closest<HTMLElement>("tr, li, section");
      (box && box.getBoundingClientRect().height < window.innerHeight * 0.8 ? box : target).scrollIntoView({ block: "center" });
      // D120.4: a short green outline on what you landed on, so it's clear where to type.
      el.classList.add("cc-landed");
      window.setTimeout(() => el.classList.remove("cc-landed"), 1800);
      // A section with nothing to type in (Face ID on a computer without it) still takes the focus, so the keyboard and
      // a screen reader start right there.
      if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    };
    const open = () => {
      const focus = new URLSearchParams(window.location.search).get("focus") ?? "";
      if (focus && isFocusKey(focus)) {
        const el = document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`) ?? (FOCUS_TARGETS[focus]?.selectors ?? []).map((s) => document.querySelector<HTMLElement>(s)).find(Boolean) ?? null;
        if (el) return land(el);
      }
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      const d = id ? document.querySelector<HTMLDetailsElement>(`details[data-open-on="${CSS.escape(id)}"]`) : null;
      if (d) return land(d);
      // D120.4: a link to a fold (an Edit pencil), a form or a section marked `data-land` ("Save as a list", "Set a
      // monthly amount") opens it and puts the cursor in its first box, instead of only scrolling there.
      const t = id ? document.getElementById(id) : null;
      if (t && (t instanceof HTMLDetailsElement || t.matches("form, [data-land]"))) land(t);
    };
    // After the page's own content has painted, and again once a navigation's new content has replaced it (a field
    // that already has the focus is left alone, so typing is never interrupted).
    let done = false;
    const once = () => {
      const a = document.activeElement;
      if (done && a && a !== document.body && a.closest("details[open], [data-focus], form, [data-land]")) return;
      open();
      done = true;
    };
    const timers = [60, 450, 1200].map((ms) => window.setTimeout(once, ms));
    // A same-page link (the Concierge's button, a checklist step) changes the address without a hashchange event.
    const later = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('a[href*="#"], a[href*="focus="]')) window.setTimeout(open, 150);
    };
    window.addEventListener("hashchange", open);
    document.addEventListener("click", later, true);
    return () => {
      timers.forEach((x) => window.clearTimeout(x));
      window.removeEventListener("hashchange", open);
      document.removeEventListener("click", later, true);
    };
  }, [path, search]);
  return null;
}
