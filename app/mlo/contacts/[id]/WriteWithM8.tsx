"use client";

import { useId, useState } from "react";
import type { WriteResult } from "@/lib/concierge/write";
import { writeCopy as wc } from "@/lib/content/write-with-m8";

export type WriteDraft = { subject: string; body: string; purpose: "service" | "marketing" };

/**
 * D97: "Write it with M8" above a composer. One short ask (quick picks or a
 * few words), the AI disclosure before it, then the Marketing assistant's
 * draft lands in the composer's own boxes. It never sends: the loan officer
 * reads it and presses the composer's Send, which goes through the gate.
 *
 * `formId` fills a server form's subject/body/purpose boxes (they hold their
 * own values); `onDraft` hands the draft to a client composer (Text from my
 * phone). Not a <form> itself, and its box has no name, so nothing of it is
 * ever posted with the composer.
 */
export default function WriteWithM8({ action, topics, formId, onDraft, permission }: { action: (input: { topic: string | null; ask: string }) => Promise<WriteResult>; topics: { id: string; label: string }[]; formId?: string; onDraft?: (d: WriteDraft) => void; permission: string[] }) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [prev, setPrev] = useState<WriteDraft | null>(null);
  const hid = useId();

  const field = (name: string) => (formId ? ((document.getElementById(formId) as HTMLFormElement | null)?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) : null);

  function fill(d: WriteDraft) {
    if (onDraft) return onDraft(d);
    const s = field("subject");
    const b = field("body");
    const p = field("purpose");
    if (s) s.value = d.subject;
    if (b) b.value = d.body;
    if (p) p.value = d.purpose;
    // Into the box, reading from the top.
    const t = b as HTMLTextAreaElement | null;
    if (t) {
      t.focus();
      t.setSelectionRange(0, 0);
      t.scrollTop = 0;
    }
  }

  async function go() {
    if (busy) return;
    if (!topic && ask.trim().length < 2) return setMsg({ ok: false, text: wc.pickOrType });
    setBusy(true);
    setMsg(null);
    try {
      const r = await action({ topic, ask: ask.trim() });
      if (r.kind !== "draft") return setMsg({ ok: false, text: r.message });
      const had = onDraft ? null : { subject: field("subject")?.value ?? "", body: field("body")?.value ?? "", purpose: (field("purpose")?.value === "marketing" ? "marketing" : "service") as WriteDraft["purpose"] };
      fill({ subject: r.subject, body: r.body, purpose: r.purpose });
      setPrev(had && (had.subject || had.body) ? had : null);
      setMsg({ ok: true, text: r.note });
      setOpen(false);
    } catch {
      setMsg({ ok: false, text: wc.failed });
    } finally {
      setBusy(false);
    }
  }

  function undo() {
    if (!prev) return;
    const s = field("subject");
    const b = field("body");
    const p = field("purpose");
    if (s) s.value = prev.subject;
    if (b) b.value = prev.body;
    if (p) p.value = prev.purpose;
    setPrev(null);
    setMsg(null);
  }

  return (
    <div className="cc-write" data-write="">
      <div className="mlo-row-form">
        <button type="button" className="mlo-btn mlo-btn--ghost cc-write__open" aria-expanded={open} aria-controls={`${hid}-box`} onClick={() => setOpen(!open)}>
          {open ? wc.close : wc.button}
        </button>
      </div>
      {open ? (
        <div className="cc-write__box" id={`${hid}-box`} role="group" aria-labelledby={`${hid}-h`}>
          <p className="mlo-note">{wc.disclosure}</p>
          {permission.length ? (
            <p className="mlo-note cc-write__perm">
              <strong>{wc.permissionHeading}:</strong> {permission.join(" · ")}
            </p>
          ) : null}
          <p className="cc-write__h" id={`${hid}-h`}>{wc.heading}</p>
          <div className="cc-write__chips">
            {topics.map((t) => (
              <button key={t.id} type="button" className="cc-write__chip" aria-pressed={topic === t.id} onClick={() => setTopic(topic === t.id ? null : t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <label className="mlo-field">
            <span>{wc.askLabel}</span>
            <input
              className="mlo-input"
              value={ask}
              maxLength={300}
              placeholder={wc.askPlaceholder}
              onChange={(e) => setAsk(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void go();
                }
              }}
            />
          </label>
          <div className="mlo-row-form">
            <button type="button" className="mlo-btn" onClick={() => void go()} disabled={busy}>{busy ? wc.working : wc.go}</button>
            <span className="mlo-note">{wc.replaces}</span>
          </div>
        </div>
      ) : null}
      {msg ? (
        <div className={`mlo-flash ${msg.ok ? "mlo-flash--ok" : "mlo-flash--err"}`} role={msg.ok ? "status" : "alert"}>
          <p>{msg.text}</p>
          {prev ? (
            <div className="mlo-row-form">
              <button type="button" className="mlo-btn mlo-btn--ghost" onClick={undo}>{wc.undo}</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
