"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { contactsImportCopy as ic } from "@/lib/content/contacts-import";
import { permissionLinks } from "@/lib/contacts/import-steps";
import { allState, ALL_KINDS, DEFAULT_KINDS, groupState, nameMatches, selection, toggleAll, type AllState, type Kinds } from "@/lib/contacts/import-consent";
import { SkeletonBlock } from "@/components/ui/Skeleton";
import type { ImportConsentPreview, ImportConsentResult } from "@/lib/contacts/bulk-consent";
import { allowImportConsentAction, importConsentPreviewAction } from "../actions";

type Ready = Extract<ImportConsentPreview, { ok: true }>;
type Done = Extract<ImportConsentResult, { ok: true }>;
type Stage = { s: "load" } | { s: "failed" } | { s: "pick" } | { s: "confirm" } | { s: "working" } | { s: "done"; r: Done };

/** Rows "Pick who" draws at a time (the server sends up to PICKER_CAP per group; search finds the rest). */
const SHOW = 300;

/** A real checkbox that can show "mixed" (the indeterminate property, plus aria-checked for screen readers). */
function TriBox({ state, onToggle, id, describedBy }: { state: AllState; onToggle: () => void; id?: string; describedBy?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "mixed";
  }, [state]);
  return <input ref={ref} id={id} type="checkbox" checked={state === "all"} aria-checked={state === "mixed" ? "mixed" : undefined} aria-describedby={describedBy} onChange={onToggle} />;
}

/**
 * D96 (owner, 2026-11-30, "A with C"): as soon as an import finishes, the
 * permission is recorded right here. Past clients start ticked with their
 * proof line; the others are one box away; "Select all" and "Pick who";
 * Consent for all over the four kinds (recorded or AI-voice calls stay
 * their own box); Allow opens a confirm step in the dialog, then the yes is
 * recorded on the server, which works out every count again. Everyone who
 * could have been allowed and wasn't is tagged "Check permission". Not now
 * changes nothing.
 */
export default function PermissionDialog({ importId, returnFocus }: { importId: string; returnFocus: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const links = permissionLinks(importId);
  const d = ic.done.dialog;
  const [stage, setStage] = useState<Stage>({ s: "load" });
  const [data, setData] = useState<Ready | null>(null);
  const [past, setPast] = useState(true);
  const [others, setOthers] = useState(false);
  const [unticked, setUnticked] = useState<Set<string>>(() => new Set());
  const [kinds, setKinds] = useState<Kinds>(DEFAULT_KINDS);
  const [proof, setProof] = useState<string>(d.proofDefault);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(SHOW);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open && typeof el.showModal === "function") el.showModal();
    let live = true;
    importConsentPreviewAction(importId)
      .then((r) => {
        if (!live) return;
        if (!r.ok) return setStage({ s: "failed" });
        setData(r);
        setPast(r.counts.past > 0);
        setStage({ s: "pick" });
      })
      .catch(() => live && setStage({ s: "failed" }));
    return () => {
      live = false;
    };
  }, [importId]);

  const groups = useMemo(() => ({ past: data?.past ?? [], others: data?.others ?? [] }), [data]);
  const pick = useMemo(() => selection(groups, { past, others, unticked: [...unticked] }), [groups, past, others, unticked]);
  // Counts the loan officer sees; the server counts again on Allow.
  const total = (data?.counts.past ?? 0) + (data?.counts.others ?? 0);
  const allowN = pick.past.length + pick.others.length;
  const pastIds = useMemo(() => groups.past.map((p) => p.id), [groups]);
  const otherIds = useMemo(() => groups.others.map((p) => p.id), [groups]);
  const pastState = groupState(pastIds, past, unticked);
  const otherState = groupState(otherIds, others, unticked);
  const canRecord = data?.canRecord ?? false;
  const channelOn = kinds.text || kinds.call || (kinds.aiCall && pick.past.length > 0);
  const ready = canRecord ? allowN > 0 && channelOn && (kinds.service || kinds.marketing) : total > 0;

  const close = () => {
    if (stage.s === "working") return;
    ref.current?.close();
  };
  const toggleGroup = (g: "past" | "others") => {
    const ids = g === "past" ? pastIds : otherIds;
    const st = g === "past" ? pastState : otherState;
    const next = new Set(unticked);
    for (const id of ids) next.delete(id);
    setUnticked(next);
    (g === "past" ? setPast : setOthers)(st === "none");
  };
  const togglePerson = (id: string, g: "past" | "others") => {
    const on = g === "past" ? past : others;
    const ids = g === "past" ? pastIds : otherIds;
    const next = new Set(unticked);
    if (!on) {
      // Ticking someone in a group that's off: that group goes on with only them.
      for (const x of ids) if (x !== id) next.add(x);
      next.delete(id);
      (g === "past" ? setPast : setOthers)(true);
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    setUnticked(next);
  };
  const selectAll = () => {
    setUnticked(new Set());
    setPast(pastIds.length > 0);
    setOthers(otherIds.length > 0);
  };
  const allow = async () => {
    setStage({ s: "working" });
    setError(null);
    const act = allowImportConsentAction.bind(null, importId);
    const r = await act({ past, others, unticked: [...unticked], kinds, proof }).catch(() => null);
    if (r?.ok) return setStage({ s: "done", r });
    setError(r?.error ?? d.failed);
    setStage({ s: "pick" });
  };
  const toConfirm = () => {
    if (canRecord && pick.past.length && proof.trim().length < 12) return setError(d.proofShort);
    if (!ready) return setError(d.pickSome);
    setError(null);
    setStage({ s: "confirm" });
  };

  const list = useMemo(() => {
    const all = [...groups.past.map((p) => ({ ...p, g: "past" as const })), ...groups.others.map((p) => ({ ...p, g: "others" as const }))];
    return q.trim() ? all.filter((p) => nameMatches(p.name, q)) : all;
  }, [groups, q]);
  const isOn = (id: string, g: "past" | "others") => (g === "past" ? past : others) && !unticked.has(id);
  const tagHref = `/mlo/contacts?${new URLSearchParams({ tag: d.checkTag, import: importId })}`;
  const leftLine = data ? d.left(data.left) : "";

  return (
    <dialog
      ref={ref}
      className="cc-report im-perm"
      aria-labelledby="im-perm-title"
      aria-describedby="im-perm-body"
      onCancel={(e) => stage.s === "working" && e.preventDefault()}
      onClose={() => document.getElementById(returnFocus)?.focus()}
      onClick={(e) => e.target === e.currentTarget && stage.s !== "working" && close()}
    >
      <div className="cc-report__panel">
        <div className="cc-report__head">
          <h2 id="im-perm-title">{stage.s === "done" ? d.doneTitle : stage.s === "confirm" ? d.confirmTitle : d.title}</h2>
          <button type="button" className="cc-sheet__close" onClick={close} aria-label={d.close} disabled={stage.s === "working"}>×</button>
        </div>

        {stage.s === "load" ? (
          <div role="status" className="im-perm__wait">
            <p id="im-perm-body" className="im-perm__body">{d.loading}</p>
            <SkeletonBlock className="im-perm__bar" />
            <SkeletonBlock className="im-perm__bar im-perm__bar--short" />
          </div>
        ) : null}

        {stage.s === "failed" ? (
          <>
            <p id="im-perm-body" className="im-perm__body">{d.loadFailed}</p>
            <div className="mlo-actions">
              <Link href={links.record} className="mlo-btn">{d.record}</Link>
              <button type="button" className="mlo-btn mlo-btn--ghost" onClick={close} autoFocus>{d.later}</button>
            </div>
          </>
        ) : null}

        {stage.s === "pick" && data ? (
          <>
            <p id="im-perm-body" className="im-perm__body">{canRecord ? d.body : d.assistant}</p>
            {total === 0 ? <p className="mlo-note">{d.nobody}</p> : (
              <>
                <div className="im-perm__groups">
                  {data.counts.past > 0 ? (
                    <div className="cc-card im-perm__group">
                      <label className="mlo-check im-perm__box">
                        <TriBox state={pastState} onToggle={() => toggleGroup("past")} />
                        <span><strong>{d.past(data.counts.past)}</strong></span>
                      </label>
                      {canRecord && pastState !== "none" ? (
                        <label className="mlo-field im-perm__proof"><span>{d.proofLabel}</span><input value={proof} maxLength={400} onChange={(e) => setProof(e.target.value)} /></label>
                      ) : null}
                    </div>
                  ) : null}
                  {data.counts.others > 0 ? (
                    <div className="cc-card im-perm__group">
                      <label className="mlo-check im-perm__box">
                        <TriBox state={otherState} onToggle={() => toggleGroup("others")} describedBy={canRecord ? "im-perm-others-note" : undefined} />
                        <span><strong>{d.others(data.counts.others)}</strong></span>
                      </label>
                      {canRecord ? <p id="im-perm-others-note" className="mlo-note im-perm__note">{d.othersNote}</p> : null}
                    </div>
                  ) : null}
                </div>
                <div className="mlo-actions im-perm__row">
                  <button type="button" className="mlo-btn mlo-btn--ghost" onClick={selectAll}>{d.selectAll(total)}</button>
                  <button type="button" className="mlo-btn mlo-btn--ghost" aria-expanded={picking} aria-controls="im-perm-pick" onClick={() => setPicking(!picking)}>{picking ? d.hidePick : d.pickWho}</button>
                </div>
                {picking ? (
                  <div id="im-perm-pick" className="im-perm__pick">
                    <label className="mlo-field"><span>{d.search}</span><input type="search" value={q} onChange={(e) => { setQ(e.target.value); setShown(SHOW); }} autoComplete="off" /></label>
                    {data.capped ? <p className="mlo-note">{d.pickCapped(data.past.length + data.others.length, total)}</p> : null}
                    {list.length ? (
                      <ul className="im-perm__people">
                        {list.slice(0, shown).map((p) => (
                          <li key={p.id}>
                            <label className="mlo-check">
                              <input type="checkbox" checked={isOn(p.id, p.g)} onChange={() => togglePerson(p.id, p.g)} />
                              <span className="im-perm__name">{p.name}{p.g === "past" ? <span className="im-perm__tag">{d.pastTag}</span> : null}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mlo-note">{d.noMatch}</p>}
                    {list.length > shown ? <div className="mlo-actions"><button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setShown(shown + SHOW)}>{d.showMore(Math.min(SHOW, list.length - shown))}</button></div> : null}
                  </div>
                ) : null}
                {canRecord ? (
                  <fieldset className="im-perm__kinds">
                    <legend className="cc-card__title">{d.kindsTitle}</legend>
                    <label className="mlo-check im-perm__box">
                      <TriBox state={allState(kinds)} onToggle={() => setKinds(toggleAll(kinds))} />
                      <span><strong>{d.all}</strong></span>
                    </label>
                    <div className="im-perm__sub">
                      {ALL_KINDS.map((k) => (
                        <label key={k} className="mlo-check">
                          <input type="checkbox" checked={kinds[k]} onChange={() => setKinds({ ...kinds, [k]: !kinds[k] })} />
                          <span>{d.kinds[k]}</span>
                        </label>
                      ))}
                    </div>
                    <label className="mlo-check im-perm__ai">
                      <input type="checkbox" checked={kinds.aiCall} aria-describedby="im-perm-ai-note" onChange={() => setKinds({ ...kinds, aiCall: !kinds.aiCall })} />
                      <span>{d.aiCall}<span id="im-perm-ai-note" className="mlo-note im-perm__note">{d.aiCallNote}</span></span>
                    </label>
                  </fieldset>
                ) : null}
              </>
            )}
            {leftLine ? <p className="mlo-note"><strong>{d.leftLead}</strong> {leftLine}</p> : null}
            {error ? <p className="mlo-note im-perm__error" role="alert">{error}</p> : null}
            <div className="mlo-actions">
              {total > 0 ? (
                <button type="button" className="mlo-btn" onClick={toConfirm} aria-disabled={!ready}>{canRecord ? d.allow(allowN) : d.tagOnly(total)}</button>
              ) : null}
              <button type="button" className="mlo-btn mlo-btn--ghost" onClick={close}>{d.later}</button>
            </div>
            <details className="mlo-details im-perm__more">
              <summary>{d.more}</summary>
              <ul className="im-perm__opts">
                <li><Link href={links.record} className="cc-card im-next__tile im-perm__opt"><strong>{d.record}</strong><span className="mlo-note">{d.recordNote}</span></Link></li>
                <li><Link href={links.oneByOne} className="cc-card im-next__tile im-perm__opt"><strong>{d.oneByOne}</strong><span className="mlo-note">{d.oneByOneNote}</span></Link></li>
              </ul>
            </details>
          </>
        ) : null}

        {stage.s === "confirm" && data ? (
          <>
            <p id="im-perm-body" className="im-perm__body">
              {canRecord ? d.confirm(d.what({ text: kinds.text, call: kinds.call, aiCall: kinds.aiCall && pick.past.length > 0 }), allowN) : d.assistant}
            </p>
            {canRecord && pick.notAllowed.length ? <p className="mlo-note">{d.notTagged(pick.notAllowed.length)}</p> : null}
            <div className="mlo-actions">
              <button type="button" className="mlo-btn" onClick={allow} autoFocus>{canRecord ? d.allowGo : d.tagOnly(total)}</button>
              <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setStage({ s: "pick" })}>{d.back}</button>
            </div>
          </>
        ) : null}

        {stage.s === "working" ? (
          <div role="status" className="im-perm__wait">
            <p id="im-perm-body" className="im-perm__body">{d.working(canRecord ? allowN : total)}</p>
            <SkeletonBlock className="im-perm__bar" />
          </div>
        ) : null}

        {stage.s === "done" ? (
          <div className="cc-report__done" role="status">
            <span className="cc-report__check" aria-hidden="true">✓</span>
            <p id="im-perm-body">{stage.r.tagOnly ? d.doneTagOnly : d.done(stage.r.allowed)}</p>
            {stage.r.already ? <p className="mlo-note">{d.doneAlready(stage.r.already)}</p> : null}
            {d.left(stage.r.left) ? <p className="mlo-note"><strong>{d.leftLead}</strong> {d.left(stage.r.left)}</p> : null}
            {stage.r.tagged ? <p className="mlo-note">{d.tagged(stage.r.tagged)}</p> : null}
            {stage.r.tagFull ? <p className="mlo-note">{d.tagFull(stage.r.tagFull)}</p> : null}
            <div className="mlo-actions">
              <button type="button" className="mlo-btn" onClick={close} autoFocus>{d.close}</button>
              {stage.r.tagged ? <Link href={tagHref} className="mlo-btn mlo-btn--ghost">{d.seeTagged}</Link> : null}
            </div>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
