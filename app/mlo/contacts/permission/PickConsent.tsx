"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ActionForm } from "../../hold/ActionPreview";
import PreviewSheet from "../../hold/PreviewSheet";
import type { HoldResult } from "../../hold/types";
import { recordPermissionCopy as R } from "@/lib/content/record-permission";
import {
  defaultSettings,
  gridState,
  HOWS,
  PICK_GROUPS,
  pickPairs,
  pickProblem,
  presentGroups,
  toggleGrid,
  willGet,
  withHow,
  wordOnlyLimits,
  type GridCell,
  type GridState,
  type GroupSetting,
  type How,
  type PickGroup,
  type PickLeft,
  type PickSettings,
} from "@/lib/contacts/pick-consent";
import "./permission.css";

type Counts = Record<PickGroup, number>;

/** A real checkbox that can show "mixed" (the indeterminate property, plus aria-checked for screen readers). */
function TriBox({ state, onToggle, label }: { state: GridState; onToggle: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "mixed";
  }, [state]);
  return (
    <label className="cc-perm__all">
      <input ref={ref} type="checkbox" checked={state === "all"} aria-checked={state === "mixed" ? "mixed" : undefined} onChange={onToggle} /> <span>{label}</span>
    </label>
  );
}

/** What a group's yes covers, in words: "texts (deal updates, check-ins and news) and calls (deal updates)". */
function covers(g: PickGroup, s: GroupSetting): string {
  const P = R.purpose(g);
  const of = (svc: boolean, mkt: boolean) => [svc ? P.service.toLowerCase() : "", mkt ? P.marketing.toLowerCase() : ""].filter(Boolean).join(", ");
  const t = of(s.kinds.textService, s.kinds.textMarketing);
  const c = of(s.kinds.callService, s.kinds.callMarketing);
  const ai = pickPairs(s).some((p) => p.channel === "ai_call");
  return [t ? `texts (${t})` : "", c ? `calls (${c})${ai ? ", AI-voice calls too" : ""}` : ""].filter(Boolean).join(" and ");
}

/**
 * D116 (owner 2026-12-05, mockup A with C's rows): the people you picked come first, then one grid for what they said
 * yes to, how you know and where the proof is, and one button that opens the preview and its hold. A pick of more than
 * one kind of person gets a row per group. Every count and rule is worked out again on the server.
 */
export default function PickConsent({
  counts,
  have,
  left,
  total,
  mode,
  canRecord,
  seeHref,
  action,
  fallback,
}: {
  counts: Counts;
  have: Counts;
  left: PickLeft;
  total: number;
  mode: "import" | "picked" | "book";
  canRecord: boolean;
  seeHref: string | null;
  action: (fd: FormData) => Promise<HoldResult>;
  fallback: (fd: FormData) => Promise<void>;
}) {
  const [settings, setSettings] = useState<PickSettings>(() => defaultSettings(counts));
  const present = presentGroups(counts);
  const single = present.length === 1;
  const will = willGet(settings, counts);
  const leftTotal = left.held + left.stopped + left.notYours;
  const haveAll = PICK_GROUPS.reduce((n, g) => n + have[g], 0);
  const inGroups = PICK_GROUPS.reduce((n, g) => n + counts[g], 0);
  const set = (g: PickGroup, f: (s: GroupSetting) => GroupSetting) => setSettings((all) => ({ ...all, [g]: f(all[g]) }));
  const problem = pickProblem(settings, counts, { ours: true, aiVoice: true });
  const anyAi = PICK_GROUPS.some((g) => settings[g].on && counts[g] > 0 && pickPairs(settings[g]).some((p) => p.channel === "ai_call"));
  const id = useId();

  return (
    <>
      <section className="mlo-section cc-perm" aria-label={R.tiles.picked}>
        <div className="cc-perm__tiles">
          <div className="cc-perm__tile"><strong>{total.toLocaleString("en-US")}</strong><span>{mode === "book" ? R.tiles.book : R.tiles.picked}</span></div>
          <div className="cc-perm__tile cc-perm__tile--hi" aria-live="polite"><strong>{will.toLocaleString("en-US")}</strong><span>{R.tiles.will}</span></div>
          {left.stopped ? <div className="cc-perm__tile"><strong>{left.stopped.toLocaleString("en-US")}</strong><span>{R.tiles.stopped}</span></div> : null}
          {left.held ? <div className="cc-perm__tile"><strong>{left.held.toLocaleString("en-US")}</strong><span>{R.tiles.held}</span></div> : null}
          {left.notYours ? <div className="cc-perm__tile"><strong>{left.notYours.toLocaleString("en-US")}</strong><span>{R.tiles.notYours}</span></div> : null}
        </div>
        {mode !== "book" ? (
          <div className="cc-perm__who">
            <span className="mlo-note">{R.who}</span>
            {present.map((g) => <span key={g} className="cc-chip">{R.group[g].short} <strong>{counts[g].toLocaleString("en-US")}</strong></span>)}
            {seeHref ? <Link href={seeHref} className="cc-perm__see">{R.seeThem(total)}</Link> : null}
          </div>
        ) : null}
        {inGroups ? <p className="mlo-note">{R.today(haveAll, inGroups - haveAll)}</p> : <p className="mlo-note">{R.nobody}</p>}
      </section>

      {!inGroups ? null : !canRecord ? (
        <section className="mlo-section" id="record"><p className="mlo-note">{R.assistant}</p></section>
      ) : (
        <>
          {single ? (
            <>
              <section className="mlo-section cc-perm" aria-labelledby={`${id}-s1`}>
                <h2 id={`${id}-s1`}><span className="cc-perm__num">1</span> {R.step1}</h2>
                <Grid g={present[0]} s={settings[present[0]]} set={set} />
              </section>
              <section className="mlo-section cc-perm" aria-labelledby={`${id}-s2`}>
                <h2 id={`${id}-s2`}><span className="cc-perm__num">2</span> {R.step2}</h2>
                <HowCards g={present[0]} s={settings[present[0]]} set={set} />
              </section>
            </>
          ) : (
            <section className="mlo-section cc-perm" aria-labelledby={`${id}-s1`}>
              <h2 id={`${id}-s1`}><span className="cc-perm__num">1</span> {R.step1}</h2>
              <p className="mlo-note">{R.mixedLead}</p>
              <div className="cc-perm__rows">
                {present.map((g) => <MixedRow key={g} g={g} n={counts[g]} s={settings[g]} set={set} />)}
              </div>
            </section>
          )}

          <section className="mlo-section cc-perm" id="record" aria-labelledby={`${id}-s3`}>
            <h2 id={`${id}-s3`}><span className="cc-perm__num">{single ? 3 : 2}</span> {R.step3}</h2>
            <p className="cc-perm__sum">{R.summary(will, leftTotal)}</p>
            <p className="mlo-note">{R.rules}</p>
            <div className="mlo-actions">
              <PreviewSheet title={R.sheetTitle(will)} label={R.openLabel(will)} trigger={<span>{R.open(will)}</span>} triggerClassName="mlo-btn" dataKey="perm:record">
                <ActionForm hk="perm:record" kind="other" action={action} fallback={fallback} label={R.hold(will)} plainLabel={R.plain} long blocked={!!problem}>
                  <input type="hidden" name="settings" value={JSON.stringify(settings)} />
                  <div className="cc-pv__info">
                    {problem ? <p role="alert">{R.err[problem]}</p> : null}
                    <ul className="cc-perm__lines">
                      {PICK_GROUPS.filter((g) => settings[g].on && counts[g] > 0).map((g) => (
                        <li key={g}>
                          <strong>{R.sheetLine(g, counts[g], covers(g, settings[g]) || "nothing yet", settings[g].how)}</strong>
                          <br />
                          <span className="mlo-note">{R.sheetProof(settings[g].proof.trim())}</span>
                          {wordOnlyLimits(settings[g]) ? <><br /><span className="mlo-note">{R.wordOnly(g)}</span></> : null}
                        </li>
                      ))}
                    </ul>
                    {leftTotal ? <p>{R.sheetLeftLine(R.sheetLeft(left))}</p> : null}
                    <p>{R.sheetEach}</p>
                  </div>
                  <label className="mlo-check"><input type="checkbox" name="ours" required /> <span>{R.confirm}</span></label>
                  {anyAi ? <label className="mlo-check"><input type="checkbox" name="aiVoice" required /> <span>{R.confirmAi}</span></label> : null}
                </ActionForm>
              </PreviewSheet>
            </div>
          </section>
        </>
      )}
    </>
  );
}

const CELL_ROWS: { label: "texts" | "calls"; cells: [GridCell, GridCell] }[] = [
  { label: "texts", cells: ["textService", "textMarketing"] },
  { label: "calls", cells: ["callService", "callMarketing"] },
];

/** One group's grid: texts and calls, each about their loan and check-ins, with "Everything below" on top. */
function Grid({ g, s, set }: { g: PickGroup; s: GroupSetting; set: (g: PickGroup, f: (s: GroupSetting) => GroupSetting) => void }) {
  const P = R.purpose(g);
  const cell = (c: GridCell, row: string, col: string) => (
    <label className="cc-perm__cell">
      <input type="checkbox" checked={s.kinds[c]} onChange={(e) => set(g, (x) => ({ ...x, kinds: { ...x.kinds, [c]: e.target.checked } }))} aria-label={`${row}: ${col}`} />
      <span aria-hidden="true">Yes</span>
    </label>
  );
  return (
    <>
      <div className="cc-perm__grid" role="group" aria-label={R.step1}>
        <TriBox state={gridState(s.kinds)} onToggle={() => set(g, (x) => ({ ...x, kinds: toggleGrid(x.kinds) }))} label={R.everything} />
        <span aria-hidden="true" />
        <span className="cc-perm__h">{P.service}</span>
        <span className="cc-perm__h">{P.marketing}</span>
        {CELL_ROWS.map((r) => {
          const row = r.label === "texts" ? R.texts : R.calls;
          return [
            <span key={`${r.label}-l`} className="cc-perm__rowlabel">{row}</span>,
            <span key={`${r.label}-a`}>{cell(r.cells[0], row, P.service)}</span>,
            <span key={`${r.label}-b`}>{cell(r.cells[1], row, P.marketing)}</span>,
          ];
        })}
      </div>
      <label className="mlo-check">
        <input type="checkbox" checked={s.kinds.aiCall && s.how !== "attested" && (s.kinds.callService || s.kinds.callMarketing)} disabled={s.how === "attested" || !(s.kinds.callService || s.kinds.callMarketing)} onChange={(e) => set(g, (x) => ({ ...x, kinds: { ...x.kinds, aiCall: e.target.checked } }))} />
        <span>{R.aiCall} <span className="mlo-note">· {R.aiCallNote}</span></span>
      </label>
      {wordOnlyLimits(s) ? <p className="cc-perm__warn">{R.wordOnly(g)}</p> : null}
    </>
  );
}

/** How you know (three choices) and where the proof is. */
function HowCards({ g, s, set }: { g: PickGroup; s: GroupSetting; set: (g: PickGroup, f: (s: GroupSetting) => GroupSetting) => void }) {
  const name = useId();
  return (
    <>
      <fieldset className="cc-perm__how">
        <legend className="cc-perm__sr">{R.step2}</legend>
        {HOWS.map((h) => (
          <label key={h} className={`cc-perm__card${s.how === h ? " cc-perm__card--on" : ""}`}>
            <span className="cc-perm__cardtop"><input type="radio" name={name} checked={s.how === h} onChange={() => set(g, (x) => withHow(x, g, h))} /> <strong>{R.how[h].label}</strong></span>
            <span className="mlo-note">{h === "attested" && g === "agents" ? `${R.how[h].note}: they gave you their cell for deal texts` : R.how[h].note}</span>
          </label>
        ))}
      </fieldset>
      <label className="mlo-field">
        <span>{R.proof}</span>
        <input value={s.proof} maxLength={400} onChange={(e) => set(g, (x) => ({ ...x, proof: e.target.value }))} />
      </label>
    </>
  );
}

/** C: one row per group in a mixed pick. */
function MixedRow({ g, n, s, set }: { g: PickGroup; n: number; s: GroupSetting; set: (g: PickGroup, f: (s: GroupSetting) => GroupSetting) => void }) {
  const P = R.purpose(g);
  const tog = (c: GridCell | "aiCall", label: string, disabled = false) => (
    <label className={`cc-perm__tog${s.kinds[c] && !disabled ? " cc-perm__tog--on" : ""}`}>
      <input type="checkbox" checked={s.kinds[c] && !disabled} disabled={disabled || !s.on} onChange={(e) => set(g, (x) => ({ ...x, kinds: { ...x.kinds, [c]: e.target.checked } }))} /> <span>{label}</span>
    </label>
  );
  return (
    <div className={`cc-perm__row${s.on ? "" : " cc-perm__row--off"}`} data-group={g}>
      <label className="cc-perm__inc">
        <input type="checkbox" checked={s.on} onChange={(e) => set(g, (x) => ({ ...x, on: e.target.checked }))} aria-label={R.include(g, n)} />
        <span><strong>{R.group[g].short}</strong><br /><span className="mlo-note">{R.groupCount(g, n)}</span></span>
      </label>
      <div className="cc-perm__togs" role="group" aria-label={`${R.step1} (${R.group[g].many})`}>
        {tog("textService", `Texts · ${P.service.toLowerCase()}`)}
        {tog("textMarketing", `Texts · ${P.marketing.toLowerCase()}`)}
        {tog("callService", `Calls · ${P.service.toLowerCase()}`)}
        {tog("callMarketing", `Calls · ${P.marketing.toLowerCase()}`)}
        {tog("aiCall", R.aiCallChip, s.how === "attested" || !(s.kinds.callService || s.kinds.callMarketing))}
      </div>
      <div className="cc-perm__rowhow">
        <label className="mlo-field">
          <span>{R.howFor(g)}</span>
          <select value={s.how} disabled={!s.on} onChange={(e) => set(g, (x) => withHow(x, g, e.target.value as How))}>
            {HOWS.map((h) => <option key={h} value={h}>{R.how[h].label}</option>)}
          </select>
        </label>
        <label className="mlo-field">
          <span>{R.proofFor(g)}</span>
          <input value={s.proof} maxLength={400} disabled={!s.on} onChange={(e) => set(g, (x) => ({ ...x, proof: e.target.value }))} />
        </label>
      </div>
      <div className="cc-perm__res"><strong>{s.on ? n.toLocaleString("en-US") : "0"}</strong><span className="mlo-note">{s.on ? R.willShort : R.rowOff}</span></div>
      {s.on && wordOnlyLimits(s) ? <p className="cc-perm__warn cc-perm__span">{R.wordOnly(g)}</p> : null}
      {g === "leads" ? <p className="mlo-note cc-perm__span">{R.leadsNote}</p> : null}
    </div>
  );
}
