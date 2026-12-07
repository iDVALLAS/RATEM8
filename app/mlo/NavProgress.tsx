"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { navTarget } from "@/lib/nav-progress";

type Ring = { x: number; y: number };

/**
 * D119: "it was clicked and it's on its way". A Command Center page can take a moment to build on the server, and nothing on
 * screen changed until it arrived. Now a click on a link to another page (or the same page with new ?options) at once:
 *  - draws a small turning ring where the pointer landed (touch: just above the finger; keyboard: beside the link), `.cc-navring`,
 *  - dims the link a little (aria-busy, `[data-cc-navpending]`), and
 *  - runs a thin bar across the top that creeps toward the end and finishes when the page lands (`.cc-navbar`, transform only).
 * A screen reader hears "Opening …" once. New tabs, downloads, modifier-clicks, #anchors on the same page, the browser's Back
 * button and links marked data-no-progress (the phone Concierge tab opens a panel) are left alone. Reduced motion: the ring and
 * bar hold still. If the page never changes (an error, or a link back to here), it clears after 12 seconds. Nothing is added
 * inside the page's own elements, so no layout moves.
 */
export default function NavProgress() {
  const pathname = usePathname();
  const params = useSearchParams();
  const [state, setState] = useState<"idle" | "going" | "done">("idle");
  const [ring, setRing] = useState<Ring | null>(null);
  const [said, setSaid] = useState("");
  const link = useRef<HTMLElement | null>(null);
  const timer = useRef<number | null>(null);
  const first = useRef(true);

  const clearLink = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    link.current?.removeAttribute("aria-busy");
    link.current?.removeAttribute("data-cc-navpending");
    link.current = null;
  };

  // The page (or its ?options) changed: finish the bar, drop the ring.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    clearLink();
    setRing(null);
    setSaid("");
    setState((s) => (s === "going" ? "done" : s));
    const t = window.setTimeout(() => setState("idle"), 450);
    return () => window.clearTimeout(t);
  }, [pathname, params]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.closest("[data-no-progress]")) return;
      if (!navTarget(a.href, window.location.href)) return;
      clearLink();
      link.current = a;
      a.setAttribute("aria-busy", "true");
      a.setAttribute("data-cc-navpending", "");
      // A tap or click has a point; Enter on a focused link doesn't (0, 0), so the ring sits at the link's right edge.
      const r = a.getBoundingClientRect();
      const keyboard = e.detail === 0 || (e.clientX === 0 && e.clientY === 0);
      // A finger covers the spot it taps, so on touch the ring sits just above it (kept on screen).
      const touch = (e as PointerEvent).pointerType === "touch" || window.matchMedia("(pointer: coarse)").matches;
      const at = keyboard ? { x: r.right + 26, y: r.top + r.height / 2 } : { x: e.clientX, y: touch ? e.clientY - 56 : e.clientY };
      setRing({ x: Math.max(24, Math.min(at.x, window.innerWidth - 24)), y: Math.max(24, Math.min(at.y, window.innerHeight - 24)) });
      setState("going");
      setSaid(`Opening ${(a.getAttribute("aria-label") || a.textContent || "the page").replace(/\s+/g, " ").trim().slice(0, 60)}…`);
      timer.current = window.setTimeout(() => {
        clearLink();
        setRing(null);
        setSaid("");
        setState("idle");
      }, 12_000);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      clearLink();
    };
  }, []);

  return (
    <>
      <div className="cc-navbar" data-state={state} aria-hidden="true">
        <span className="cc-navbar__fill" />
      </div>
      {ring ? <span className="cc-navring" style={{ left: ring.x, top: ring.y }} aria-hidden="true" /> : null}
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </>
  );
}
