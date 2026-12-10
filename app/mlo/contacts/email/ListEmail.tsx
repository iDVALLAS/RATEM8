"use client";

import { useId, useRef, useState } from "react";
import { listEmailCopy as L } from "@/lib/content/list-email";
import { writeCopy as wc } from "@/lib/content/write-with-m8";
import { ActionForm } from "../../hold/ActionPreview";
import PreviewSheet from "../../hold/PreviewSheet";
import type { HoldResult } from "../../hold/types";
import type { ListWriteResult } from "@/lib/contacts/list-email";
import { emailPhotoCopy as P } from "@/lib/content/email-photo";
import EmailPhoto, { type PickedPhoto } from "../../EmailPhoto";

type Checked = { ok: true; count: number; sample: { first: string; subject: string; body: string } } | { ok: false; error: string };
const MAX_BODY = 600;

/**
 * D121: the one email for a whole list. Subject and message boxes (with {first}), "Write it with M8" (disclosure first;
 * the draft fills the boxes, never sends), then "Preview and send": the words are checked on the server and shown as the
 * first person gets them, and the hold (1.5 s, then 5 s to undo) starts sending, one person at a time, through the gate.
 */
export default function ListEmail({
  topics,
  write,
  check,
  send,
  canSend,
  count,
}: {
  topics: { id: string; label: string }[];
  write: (i: { topic: string | null; ask: string }) => Promise<ListWriteResult>;
  check: (subject: string, body: string, photo: { token: string; alt: string } | null) => Promise<Checked>;
  send: (fd: FormData) => Promise<HoldResult>;
  canSend: boolean;
  count: number;
}) {
  const hid = useId();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [prev, setPrev] = useState<{ subject: string; body: string } | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  async function draft() {
    if (busy) return;
    if (!topic && ask.trim().length < 2) return setMsg({ ok: false, text: wc.pickOrType });
    setBusy(true);
    setMsg(null);
    try {
      const r = await write({ topic, ask: ask.trim() });
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setPrev(subject || body ? { subject, body } : null);
      setSubject(r.subject);
      setBody(r.body);
      setMsg({ ok: true, text: r.note });
      setOpen(false);
      box.current?.focus();
    } catch {
      setMsg({ ok: false, text: wc.failed });
    } finally {
      setBusy(false);
    }
  }

  function addFirst() {
    const t = box.current;
    const at = t ? t.selectionStart : body.length;
    const next = `${body.slice(0, at)}{first}${body.slice(at)}`;
    setBody(next.slice(0, MAX_BODY));
    requestAnimationFrame(() => {
      t?.focus();
      t?.setSelectionRange(at + 7, at + 7);
    });
  }

  return (
    <section className="mlo-section cc-lme" id="write" aria-labelledby={`${hid}-w`}>
      <h2 id={`${hid}-w`}>{L.write.heading}</h2>
      <div className="cc-write" data-write="">
        <div className="mlo-row-form">
          <button type="button" className="mlo-btn mlo-btn--ghost cc-write__open" aria-expanded={open} aria-controls={`${hid}-box`} onClick={() => setOpen(!open)}>
            {open ? wc.close : L.write.m8}
          </button>
        </div>
        {open ? (
          <div className="cc-write__box" id={`${hid}-box`} role="group" aria-labelledby={`${hid}-h`}>
            <p className="mlo-note">{L.write.m8Lead}</p>
            <p className="cc-write__h" id={`${hid}-h`}>{wc.heading}</p>
            <div className="cc-write__chips">
              {topics.map((t) => (
                <button key={t.id} type="button" className="cc-write__chip" aria-pressed={topic === t.id} onClick={() => setTopic(topic === t.id ? null : t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
            <label className="mlo-field">
              <span>{L.write.ask}</span>
              <input
                className="mlo-input"
                value={ask}
                maxLength={300}
                placeholder={L.write.askPh}
                onChange={(e) => setAsk(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void draft();
                  }
                }}
              />
            </label>
            <div className="mlo-row-form">
              <button type="button" className="mlo-btn" onClick={() => void draft()} disabled={busy}>{busy ? L.write.drafting : wc.go}</button>
              <span className="mlo-note">{wc.replaces}</span>
            </div>
          </div>
        ) : null}
        {msg ? (
          <div className={`mlo-flash ${msg.ok ? "mlo-flash--ok" : "mlo-flash--err"}`} role={msg.ok ? "status" : "alert"}>
            <p>{msg.text}</p>
            {prev ? (
              <div className="mlo-row-form">
                <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => { setSubject(prev.subject); setBody(prev.body); setPrev(null); setMsg(null); }}>{L.write.putBack}</button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mlo-grid">
        <label className="mlo-field">
          <span>{L.write.subject}</span>
          <input className="mlo-input" name="subject" value={subject} maxLength={78} onChange={(e) => setSubject(e.target.value)} autoComplete="off" />
        </label>
        <label className="mlo-field">
          <span>{L.write.body}</span>
          <textarea ref={box} className="mlo-input cc-lme__body" name="body" value={body} maxLength={MAX_BODY} rows={8} onChange={(e) => setBody(e.target.value)} aria-describedby={`${hid}-n ${hid}-f`} />
        </label>
        <div className="mlo-row-form cc-lme__tools">
          <button type="button" className="mlo-btn mlo-btn--ghost" onClick={addFirst}>{L.write.first}</button>
          <span className="mlo-note" id={`${hid}-n`} aria-live="polite">{L.write.chars(body.length, MAX_BODY)}</span>
        </div>
        <p className="mlo-note" id={`${hid}-f`}>{L.write.firstNote} {L.write.foot}</p>
        <EmailPhoto onChange={setPhoto} />
      </div>

      {canSend ? (
        <div className="mlo-actions">
          <PreviewSheet
            title={L.preview.title(checked?.ok ? checked.count : count)}
            sub={L.preview.sub}
            label={L.preview.button}
            trigger={<span>{L.preview.button}</span>}
            triggerClassName="mlo-btn cc-pv-btn"
            dataKey="list-email"
            onOpen={() => {
              setChecked(null);
              void check(subject, body, photo ? { token: photo.token, alt: photo.alt } : null).then(setChecked, () => setChecked({ ok: false, error: wc.failed }));
            }}
          >
            {!checked ? (
              <p className="mlo-note" role="status">{L.preview.checking}</p>
            ) : !checked.ok ? (
              <div className="mlo-flash mlo-flash--err" role="alert"><p><strong>{L.preview.fixFirst}</strong> {checked.error}</p></div>
            ) : (
              <ActionForm hk="list-email" kind="send" action={send} label={L.preview.hold(checked.count)} long what={L.preview.what(checked.count, checked.sample.subject)}>
                <input type="hidden" name="subject" value={subject} />
                <input type="hidden" name="body" value={body} />
                {photo ? <><input type="hidden" name="photo" value={photo.token} /><input type="hidden" name="photoAlt" value={photo.alt} /></> : null}
                <p className="mlo-note">{L.preview.to(checked.count)}</p>
                <p className="cc-pv__h">{L.preview.asSeen(checked.sample.first)}</p>
                <div className="cc-lme__mail">
                  <p className="cc-lme__subj">{checked.sample.subject}</p>
                  <p className="cc-lme__text">{checked.sample.body}</p>
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="cc-lme__photo" src={photo.src} alt={photo.alt || P.imgAlt} width={photo.w} height={photo.h} />
                  ) : null}
                </div>
                <p className="mlo-note">{L.write.foot}</p>
              </ActionForm>
            )}
          </PreviewSheet>
        </div>
      ) : null}
    </section>
  );
}
