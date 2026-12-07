"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { HOLD_COPY as H } from "@/lib/content/hold";
import { holdState } from "@/lib/hold/policy";
import type { PendingKind } from "@/lib/hold/pending";
import HoldBar from "./HoldBar";
import { useHold } from "./HoldRoot";
import PreviewSheet, { usePreview } from "./PreviewSheet";
import type { HoldResult } from "./types";

/**
 * D104: a preview whose hold approves, turns on, adds or deletes (patterns B and C). The caller's children are drawn
 * inside the form: what will happen and to whom, plus any step the law or the old page asked for (a tick box, a typed
 * word such as DELETE or UNDO, a "from" picker), which stay exactly as they were: they're form fields with
 * `required` / `pattern`, and the hold only unlocks once the form is valid (owner rule 6). The server action checks
 * them again. The hold works only once the end of the preview has been on screen (read before you hold).
 */
export function ActionForm({
  hk,
  kind,
  action,
  fallback,
  label,
  plainLabel,
  long,
  danger,
  blocked,
  note,
  what,
  children,
}: {
  /** One at a time per key. */
  hk: string;
  kind: PendingKind;
  action: (fd: FormData) => Promise<HoldResult>;
  fallback?: (fd: FormData) => Promise<void>;
  label: string;
  plainLabel?: string;
  long?: boolean;
  danger?: boolean;
  /** Why it can't be done now (the reason and its fix are in the children). */
  blocked?: boolean;
  note?: string;
  /** D118: one short line over the hold saying exactly what it confirms. */
  what?: string;
  children: React.ReactNode;
}) {
  const { close } = usePreview();
  const hold = useHold();
  const form = useRef<HTMLFormElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const armed = useRef(false);
  const [valid, setValid] = useState(false);
  const [seen, setSeen] = useState(false);
  const check = useCallback(() => setValid(!!form.current?.checkValidity()), []);
  useEffect(() => {
    check();
    const el = end.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") return void setSeen(true);
    const root = el.closest(".detail-sheet__panel");
    if (!root) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { root });
    io.observe(el);
    return () => io.disconnect();
  }, [check]);

  const state = holdState({ blocked, needs: !valid, seen, busy: hold.busy(hk) });
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!armed.current) return;
    armed.current = false;
    if (!state.ok) return;
    const fd = new FormData(e.currentTarget);
    if (hold.schedule(hk, kind, () => action(fd))) close();
  }
  return (
    <form ref={form} action={fallback} onSubmit={submit} onInput={check} onChange={check} className="cc-pv__form" data-action-preview={hk}>
      {children}
      <span ref={end} className="cc-pv__end" aria-hidden="true" />
      <HoldBar
        label={label}
        long={long}
        danger={danger}
        state={state}
        onFire={() => {
          armed.current = true;
          form.current?.requestSubmit();
        }}
        onPlain={() => void (armed.current = true)}
        plainLabel={plainLabel ?? (danger ? H.plainDelete : kind === "approve" ? H.plainApprove : H.plainDo)}
        note={note ?? (kind === "delete" ? H.delayNoteDelete : H.delayNote)}
        what={what}
      />
    </form>
  );
}

/**
 * Pattern C: a delete. The button opens "Delete X?", what goes and what stays, any typed word or tick box (kept), and
 * a red 1.5-second hold. Nothing is deleted for 5 seconds after it; Undo stops it.
 */
export function ConfirmHold({
  title,
  label,
  trigger,
  triggerClassName,
  hk,
  action,
  fallback,
  holdLabel = H.label.delete,
  undoable = false,
  children,
}: {
  title: string;
  label: string;
  trigger: React.ReactNode;
  triggerClassName?: string;
  hk: string;
  action: (fd: FormData) => Promise<HoldResult>;
  fallback?: (fd: FormData) => Promise<void>;
  holdLabel?: string;
  /** It can be taken back later (an import undo): skip "can't be undone". */
  undoable?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <PreviewSheet title={title} label={label} trigger={trigger} triggerClassName={triggerClassName} tone="danger" dataKey={hk}>
      <ActionForm hk={hk} kind="delete" action={action} fallback={fallback} label={holdLabel} long danger note={`${H.delayNoteDelete}${undoable ? "" : ` ${H.cantUndo}`}`}>
        <div className="cc-pv__info" id={`${id}-i`}>{children}</div>
      </ActionForm>
    </PreviewSheet>
  );
}
