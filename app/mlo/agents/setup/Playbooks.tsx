"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import InfoTip from "../../InfoTip";
import { PB_FIELD_LABELS, playbookCopy as C } from "@/lib/content/playbooks";
import { segmentInfo, toGsm } from "@/lib/messaging/segments";
import { playbookAction, playbookTriggerAction, previewPlaybookAction, removePlaybookAction, resetPlaybookAction, rewritePlaybookAction, savePlaybookAction } from "../actions";
import type { PlaybookView } from "@/lib/agents/playbook-book";
import type { PreviewView } from "@/lib/agents/playbook-preview";
import type { Version } from "@/lib/agents/playbook-ai";
import PreviewSheet from "../../hold/PreviewSheet";
import { ActionForm } from "../../hold/ActionPreview";
import { playbookApproveNowAction, playbookRemoveNowAction } from "../../hold-actions";
import { HOLD_COPY } from "@/lib/content/hold";
import { Icon } from "../../icons";

type Flash = { ok: boolean; lines: string[] } | null;
type Mode = "edit" | "write" | "preview" | null;

const FIELDS = ["first", "myFirst", "myName", "company", "area"] as const;
const MAX = { email: 600, text: 300 } as const;
/** About what the sign-off and STOP line add to a text (the send adds the loan officer's own). */
const SIGN_OFF = `Alexandra at Your Company Home Loans, NMLS #${"0".repeat(7)}. Reply STOP to opt out.`;

/**
 * D103: the Playbooks section's cards. Each card keeps D54's Approve / Take back (bound) and the stale flag, and adds
 * Edit (checked by Compliance on Save; the approval goes until the new wording is approved), Write a new version with
 * M8 (three checked versions that fill the editor), Preview with a real name (never sends), and for the loan officer's
 * own playbooks when they run and Remove.
 *
 * D104 note: a card is a head (`PlaybookHead`), the approval controls (`PlaybookApproval`) and one panel at a time
 * (`PlaybookPanel`: edit, write or preview), so a later preview sheet (tap and hold) can host the same pieces.
 */
export default function Playbooks({ views, lists, canEdit, flashFor, flash, today }: { views: PlaybookView[]; lists: { id: string; name: string }[]; canEdit: boolean; flashFor: string | null; flash: Flash; today: string }) {
  return (
    <ul className="ag-pbs" aria-label={C.head.tipTitle}>
      {views.map((p) => (
        <PlaybookCard key={p.id} p={p} lists={lists} canEdit={canEdit} flash={flashFor === p.id ? flash : null} today={today} />
      ))}
    </ul>
  );
}

function PlaybookCard({ p, lists, canEdit, flash, today }: { p: PlaybookView; lists: { id: string; name: string }[]; canEdit: boolean; flash: Flash; today: string }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [subject, setSubject] = useState(p.subject);
  const [body, setBody] = useState(p.body);
  const [picked, setPicked] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  // The Concierge's "Take me there" (?focus=pb-edit-<id>, pb-write-…, pb-preview-…) opens this playbook's preview at that panel.
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("focus") ?? "";
    const m = f.match(/^pb-(edit|write|preview)-(.+)$/);
    if (m && m[2] === p.id && canEdit) {
      setMode(m[1] as Mode);
      setOpen(true);
      window.setTimeout(() => panel.current?.scrollIntoView({ block: "center" }), 120);
    }
  }, [p.id, canEdit]);

  const toggle = (m: Exclude<Mode, null>) => {
    setMode((cur) => (cur === m ? null : m));
    if (m === "edit" && mode !== "edit") {
      setSubject(p.subject);
      setBody(p.body);
      setPicked(false);
    }
  };

  return (
    <li className="ag-pb ag-pb--short" id={`pb-${p.id}`} data-playbook={p.id}>
      <div className="ag-pb__row">
        <div className="ag-pb__rowtext">
          <PlaybookHead p={p} />
          <PlaybookStatus p={p} />
        </div>
        {/* D104: one button opens the playbook: its words, Approve (hold), Edit, Write a new version, Preview, when it runs, Remove. */}
        <PreviewSheet open={open} onOpenChange={setOpen} title={p.label} sub={`${p.memberName} · ${p.channel} · ${p.whenText}`} label={C.reviewLabel(p.label)} trigger={<Icon name="approve" size={20} />} triggerClassName={p.approved ? "cc-ib" : "cc-ib cc-ib--go"} dataKey={`pb:${p.id}`}>
          <div className="ag-pb__sheet">
            {flash ? <FlashLines flash={flash} /> : null}
            <pre className="ag-pb__words">{p.subject ? `Subject: ${p.subject}\n\n` : ""}{p.body}</pre>
            <PlaybookApproval p={p} />
            {canEdit ? (
              <>
                <div className="mlo-actions ag-pb__acts">
                  <button type="button" className="mlo-btn mlo-btn--ghost" aria-expanded={mode === "edit"} data-focus={`pb-edit-${p.id}`} onClick={() => toggle("edit")}>{C.edit.open}</button>
                  <button type="button" className="mlo-btn mlo-btn--ghost" aria-expanded={mode === "write"} data-focus={`pb-write-${p.id}`} onClick={() => toggle("write")}>{C.write.button}</button>
                  <button type="button" className="mlo-btn mlo-btn--ghost" aria-expanded={mode === "preview"} data-focus={`pb-preview-${p.id}`} onClick={() => toggle("preview")}>{C.preview.open}</button>
                </div>
                {mode ? (
                  <div className="ag-pb__panel" ref={panel}>
                    <PlaybookPanel
                      p={p}
                      mode={mode}
                      subject={subject}
                      body={body}
                      picked={picked}
                      onWords={(s2, b) => {
                        setSubject(s2);
                        setBody(b);
                      }}
                      onPick={(v) => {
                        setSubject(v.subject);
                        setBody(v.body);
                        setPicked(true);
                        setMode("edit");
                      }}
                      onClose={() => setMode(null)}
                    />
                  </div>
                ) : null}
                {p.custom && p.trigger && p.trigger.kind !== "event" ? <TriggerForm p={p} lists={lists} today={today} /> : null}
                {p.custom ? <RemovePlaybook p={p} /> : null}
              </>
            ) : null}
          </div>
        </PreviewSheet>
      </div>
      {flash ? <FlashLines flash={flash} /> : null}
    </li>
  );
}

function FlashLines({ flash }: { flash: NonNullable<Flash> }) {
  return (
    <div className={`mlo-flash ${flash.ok ? "mlo-flash--ok" : "mlo-flash--err"} ag-pb__flash`} role={flash.ok ? "status" : "alert"}>
      {flash.lines.map((l) => <p key={l}>{l}</p>)}
    </div>
  );
}

/** D104: Remove (a custom playbook) asks first: a red hold, 5 seconds to undo. */
function RemovePlaybook({ p }: { p: PlaybookView }) {
  return (
    <div className="ag-pb__remove">
      <p className="mlo-note">{C.remove.note}</p>
      <ActionForm hk={`pb-remove:${p.id}`} kind="delete" action={playbookRemoveNowAction.bind(null, p.id)} fallback={removePlaybookAction.bind(null, p.id)} label={HOLD_COPY.label.remove} plainLabel={C.remove.confirm} long danger note={`${HOLD_COPY.delayNoteDelete} ${HOLD_COPY.cantUndo}`}>
        <span className="cc-pv__end" />
      </ActionForm>
    </div>
  );
}

/** The name, who sends it, when it runs and where it stands. */
export function PlaybookHead({ p }: { p: PlaybookView }) {
  return (
    <>
      <div className="ag-pb__head">
        <strong className="ag-pb__name">{p.label}</strong>
        <span className={`ag-badge ag-badge--${p.agent}`}>{p.memberName} · {p.channel}</span>
        {p.custom ? <span className="ag-tag">{C.status.yours}</span> : null}
      </div>
      <p className="mlo-note ag-pb__when">When: {p.whenText}</p>
    </>
  );
}

/** Where it stands (approved, edited, new, stale), one line under the name. */
function PlaybookStatus({ p }: { p: PlaybookView }) {
  const status = statusOf(p);
  return status ? <p className={`ag-pb__status${p.approved ? " is-on" : p.edited || p.custom || p.stale ? " is-wait" : ""}`}>{status}</p> : null;
}

const statusOf = (p: PlaybookView) =>
  p.approved
    ? p.edited
      ? C.status.editedApproved
      : C.status.approved
    : p.custom
      ? C.status.custom
      : p.edited
        ? C.status.edited
        : p.stale
          ? C.status.stale
          : null;

/**
 * D54's approval controls, with the D103 statuses: edited, new, stale, needs a list. D104: Approve is a hold (it
 * lets the team send these exact words on its own); Take back stays one tap (stopping never gets harder).
 */
export function PlaybookApproval({ p }: { p: PlaybookView }) {
  const status = statusOf(p);
  return (
    <div className="ag-pb__approve">
      {status ? <p className={`ag-pb__status${p.approved ? " is-on" : p.edited || p.custom || p.stale ? " is-wait" : ""}`}>{status}</p> : null}
      {p.needsList ? <p className="mlo-note ag-pb__status">{C.status.needsList}</p> : null}
      <div className="mlo-actions">
        {p.approved ? (
          <form action={playbookAction.bind(null, p.id, false)}><button type="submit" className="mlo-btn mlo-btn--ghost">Take back</button></form>
        ) : null}
        <InfoTip label={C.approveTipLabel} title={C.approveTipTitle} size="sm">
          {C.approveTip.map((t) => <p key={t}>{t}</p>)}
        </InfoTip>
      </div>
      {p.approved ? null : (
        <ActionForm hk={`pb:${p.id}`} kind="approve" action={playbookApproveNowAction.bind(null, p.id)} fallback={playbookAction.bind(null, p.id, true)} label={HOLD_COPY.label.approve}>
          <p className="mlo-note">{C.approveHold}</p>
        </ActionForm>
      )}
    </div>
  );
}

/** One open panel: the editor, the three versions, or the preview. */
export function PlaybookPanel({ p, mode, subject, body, picked, onWords, onPick, onClose }: { p: PlaybookView; mode: Exclude<Mode, null>; subject: string; body: string; picked: boolean; onWords: (s: string, b: string) => void; onPick: (v: Version) => void; onClose: () => void }) {
  if (mode === "write") return <WriteVersions p={p} onPick={onPick} />;
  if (mode === "preview") return <PlaybookPreview p={p} />;
  return <Editor p={p} subject={subject} body={body} picked={picked} onWords={onWords} onClose={onClose} />;
}

function SaveButton() {
  const { pending } = useFormStatus();
  return <button type="submit" className="mlo-btn" disabled={pending}>{pending ? C.edit.saving : C.edit.save}</button>;
}

function Editor({ p, subject, body, picked, onWords, onClose }: { p: PlaybookView; subject: string; body: string; picked: boolean; onWords: (s: string, b: string) => void; onClose: () => void }) {
  const last = useRef<"subject" | "body">("body");
  const subjectBox = useRef<HTMLInputElement>(null);
  const bodyBox = useRef<HTMLTextAreaElement>(null);
  const id = `pbe-${p.id}`;
  useEffect(() => {
    bodyBox.current?.focus({ preventScroll: true });
  }, []);

  const insert = (f: string) => {
    const token = `{${f}}`;
    const into = p.channel === "email" && last.current === "subject" ? subjectBox.current : bodyBox.current;
    const value = into === subjectBox.current ? subject : body;
    const at = into ? (into.selectionStart ?? value.length) : value.length;
    const end = into ? (into.selectionEnd ?? at) : at;
    const next = value.slice(0, at) + token + value.slice(end);
    if (into === subjectBox.current) onWords(next, body);
    else onWords(subject, next);
    requestAnimationFrame(() => {
      if (!into) return;
      into.focus();
      into.setSelectionRange(at + token.length, at + token.length);
    });
  };

  const seg = p.channel === "text" ? segmentInfo(toGsm(`${body.replace(/\{first\}/g, "Alexandra").replace(/\{[A-Za-z]+\}/g, "Your Company")}\n\n${SIGN_OFF}`)).segments : 0;
  return (
    <div className="ag-pb__edit">
      <div className="ag-pb__panelhead">
        <h3 className="ag-sub">{C.edit.title}</h3>
        <InfoTip label={C.editTipLabel} title={C.editTipTitle} size="sm">
          {C.editTip.map((t) => <p key={t}>{t}</p>)}
        </InfoTip>
      </div>
      {picked ? <p className="mlo-note" role="status">{C.write.picked}</p> : null}
      <form action={savePlaybookAction.bind(null, p.id)} className="ag-pb__form">
        {p.channel === "email" ? (
          <label className="mlo-field">
            <span>{C.edit.subject}</span>
            <input ref={subjectBox} name="subject" className="mlo-input" value={subject} maxLength={78} onFocus={() => (last.current = "subject")} onChange={(e) => onWords(e.target.value, body)} autoComplete="off" />
          </label>
        ) : null}
        <div className="ag-pb__fields">
          <span className="mlo-note" id={`${id}-fields`}>{C.edit.fieldsHead}</span>
          <ul className="ag-pb__chips" aria-labelledby={`${id}-fields`}>
            {FIELDS.map((f) => (
              <li key={f}>
                <button type="button" className="cc-tag ag-pb__chip" aria-label={C.edit.insert(PB_FIELD_LABELS[f])} title={PB_FIELD_LABELS[f]} onClick={() => insert(f)}>{`{${f}}`}</button>
              </li>
            ))}
          </ul>
        </div>
        <label className="mlo-field">
          <span>{C.edit.body}</span>
          <textarea ref={bodyBox} name="body" className="mlo-textarea ag-pb__body" rows={p.channel === "email" ? 8 : 4} value={body} maxLength={MAX[p.channel] + 200} onFocus={() => (last.current = "body")} onChange={(e) => onWords(subject, e.target.value)} />
        </label>
        <p className="mlo-note ag-pb__count" aria-live="polite">
          {C.edit.count(body.length, MAX[p.channel])}
          {p.channel === "text" ? ` · ${C.edit.segments(seg)}` : ""}
        </p>
        <p className="mlo-note">{C.edit.note}</p>
        <div className="mlo-actions">
          <SaveButton />
          <button type="button" className="mlo-btn mlo-btn--ghost" onClick={onClose}>{C.edit.cancel}</button>
        </div>
      </form>
      {p.edited && p.original ? (
        <div className="ag-pb__original">
          <p className="mlo-note">{C.edit.original}</p>
          <pre className="ag-pb__words">{p.original.subject ? `Subject: ${p.original.subject}\n\n` : ""}{p.original.body}</pre>
          <form action={resetPlaybookAction.bind(null, p.id)} className="mlo-actions">
            <button type="submit" className="mlo-btn mlo-btn--ghost">{C.edit.putBack}</button>
          </form>
          <p className="mlo-note">{C.edit.putBackNote}</p>
        </div>
      ) : null}
    </div>
  );
}

function WriteVersions({ p, onPick }: { p: PlaybookView; onPick: (v: Version) => void }) {
  const [state, setState] = useState<{ versions: Version[]; dropped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ran = useRef(false);
  const ask = () => {
    setError(null);
    start(async () => {
      const r = await rewritePlaybookAction(p.id).catch(() => null);
      if (!r) return setError(C.write.failed);
      if (!r.ok) return setError(r.error);
      setState({ versions: r.versions, dropped: r.dropped });
    });
  };
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="ag-pb__write" aria-busy={pending}>
      <div className="ag-pb__panelhead">
        <h3 className="ag-sub">{C.write.head}</h3>
        <InfoTip label={C.writeTipLabel} title={C.writeTipTitle} size="sm">
          {C.writeTip.map((t) => <p key={t}>{t}</p>)}
        </InfoTip>
      </div>
      <p className="mlo-note">{C.write.disclosure}</p>
      {pending ? <p className="mlo-note" role="status">{C.write.working}</p> : null}
      {error ? <p className="cc-ask__error" role="alert">{error}</p> : null}
      {state && !pending ? (
        <>
          {state.dropped ? <p className="mlo-note">{C.write.fewer(state.versions.length)}</p> : null}
          <ol className="ag-pb__versions">
            {state.versions.map((v, i) => (
              <li key={i} className="ag-pb__version">
                <pre className="ag-pb__words">{v.subject ? `Subject: ${v.subject}\n\n` : ""}{v.body}</pre>
                <div className="mlo-actions">
                  <button type="button" className="mlo-btn" onClick={() => onPick(v)} aria-label={`${C.write.pick} (${i + 1})`}>{C.write.pick}</button>
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {!pending && (error || state) ? (
        <div className="mlo-actions">
          <button type="button" className="mlo-btn mlo-btn--ghost" onClick={ask}>{C.write.button}</button>
        </div>
      ) : null}
    </div>
  );
}

function PlaybookPreview({ p }: { p: PlaybookView }) {
  const [view, setView] = useState<PreviewView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ran = useRef(false);
  const load = (contactId: string | null) => {
    setError(null);
    start(async () => {
      const r = await previewPlaybookAction(p.id, contactId).catch(() => null);
      if (!r) return setError(C.preview.failed);
      if (!r.ok) return setError(r.error);
      setView(r);
    });
  };
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    load(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pick = `pbp-${p.id}`;
  return (
    <div className="ag-pb__preview" aria-busy={pending}>
      <div className="ag-pb__panelhead">
        <h3 className="ag-sub">{C.preview.open}</h3>
        <InfoTip label={C.previewTipLabel} title={C.previewTipTitle} size="sm">
          {C.previewTip.map((t) => <p key={t}>{t}</p>)}
        </InfoTip>
      </div>
      {error ? <p className={view ? "cc-ask__error" : "mlo-note"} role="alert">{error}</p> : null}
      {view ? (
        <>
          <label className="mlo-field ag-pb__pick" htmlFor={pick}>
            <span>{C.preview.label}</span>
            <select id={pick} className="mlo-select" value={view.contactId} disabled={pending} onChange={(e) => load(e.target.value)}>
              {view.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <p className={`ag-pb__gate is-${view.gate.kind}`} role="status">{view.gate.text}</p>
          <p className="mlo-note">{C.preview.to(view.name, view.to)}</p>
          {view.channel === "email" ? (
            <div className="ag-pb__mail">
              <p className="ag-pb__subject"><span className="mlo-note">{C.preview.subject}: </span>{view.subject}</p>
              {view.html ? (
                <>
                  <iframe className="ag-pb__frame" sandbox="" srcDoc={view.html} title={C.preview.frame(view.name)} />
                  <details className="ag-pb__plain">
                    <summary>{C.preview.plain}</summary>
                    <pre className="ag-pb__words">{view.text}</pre>
                  </details>
                </>
              ) : (
                <pre className="ag-pb__words">{view.text}</pre>
              )}
            </div>
          ) : (
            <div className="ag-pb__sms">
              <p className="mlo-note">{C.preview.textHead}</p>
              <pre className="ag-pb__bubble">{view.text}</pre>
              {view.segments ? <p className="mlo-note">{view.segments}</p> : null}
            </div>
          )}
          <p className="mlo-note ag-pb__never">{C.preview.neverSent}</p>
        </>
      ) : pending ? (
        <p className="mlo-note" role="status">{C.preview.working}</p>
      ) : null}
    </div>
  );
}

/** A list or date playbook: which list, and the date (bound: the playbook rides in the action). */
function TriggerForm({ p, lists, today }: { p: PlaybookView; lists: { id: string; name: string }[]; today: string }) {
  const dated = p.trigger?.kind === "date";
  return (
    <form action={playbookTriggerAction.bind(null, p.id)} className="ag-pb__trigger">
      <p className="ag-sub ag-pb__trighead">{C.trigger.head}</p>
      <div className="ag-pb__trigrow">
        <label className="mlo-field">
          <span>{C.trigger.listLabel}</span>
          <select name="listId" className="mlo-select" defaultValue={p.listId ?? ""} required>
            <option value="">{C.trigger.listPick}</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        {dated ? (
          <label className="mlo-field">
            <span>{C.trigger.dateLabel}</span>
            <input type="date" name="on" className="mlo-input" defaultValue={p.on ?? ""} min={today} required />
          </label>
        ) : null}
      </div>
      <div className="mlo-actions">
        <button type="submit" className="mlo-btn mlo-btn--ghost">{C.trigger.save}</button>
      </div>
    </form>
  );
}
