"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DetailSheet from "@/components/ui/DetailSheet";
import { fieldsFor, RELATIONSHIP_LABELS, type Field, type ImportKind, type ImportRecord } from "@/lib/contacts/mapping";
import { formatPhone, type DateOrder } from "@/lib/contacts/normalize";
import { FIX_LABELS, skipReason, skippedCsv, type SkippedRow } from "@/lib/contacts/review";
import { BULK_AT, lookGroups, skipValues, suggestedFixes } from "@/lib/contacts/look-bulk";
import { MAX_IMPORT_TAGS } from "@/lib/contacts/tags";
import { contactsImportCopy as ic } from "@/lib/content/contacts-import";
import { contactTagsCopy as tc } from "@/lib/content/contact-tags";
import TagInput from "../TagInput";
import FixWithM8, { FixEditor } from "./FixWithM8";
import FixAll from "./FixAll";
import type { SortWhy } from "@/lib/contacts/guess";
import type { Item, Look, RowPlan } from "./types";
import { MoveTo, ShiftCards } from "./Shift";
import { moveOne, SLOT_FIELDS, type SlotField, type SlotFixes, type Slots } from "@/lib/contacts/reslot";

const rv = ic.review;
const LOOK_SHOWN = 100;
const SKIPPED_SHOWN = 50;
const READY_SHOWN = 25;

type Tab = "ready" | "look" | "skipped";
export type ReachSuggestion = { itemId: string; col: number; field: Field; header: string };
/** D93: one row of a mixed import, and how it was sorted. */
export type SortRow = { itemId: string; at: number; name: string; file: string; row: number; agent: boolean; why: SortWhy };
const SORT_SHOWN = 100;

/** Phones get the sheet; wider screens edit in the row. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const f = () => setNarrow(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return narrow;
}

export function downloadText(text: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * Step 3 (D74): Ready, Needs a look and Skipped, Fix with M8, then the tags
 * from D73. Every value that was read as blank is listed with what the file
 * said; every skipped row can be seen and downloaded with its reason. D93:
 * Fix all with M8 (a reviewable list of proposed fixes), placeholders read
 * as blank, and in a mixed import the client and agent split with a way to
 * move any row.
 */
export default function ReviewStep(props: {
  kind: ImportKind;
  items: Item[];
  records: ImportRecord[];
  merged: number;
  over: number | null;
  looks: Look[];
  /** D93.1: rows that look shifted one column, the row's five boxes now, and writing several boxes of a row at once. */
  plans: RowPlan[];
  slotsAt: (itemId: string, at: number) => Slots;
  onSlots: (itemId: string, at: number, patch: SlotFixes) => void;
  skipped: (SkippedRow & { itemId: string })[];
  /** D102: birthdays that couldn't be read (the person is still imported); in the Skipped CSV with their reason code only. */
  valueSkips?: (SkippedRow & { itemId: string })[];
  suggestions: ReachSuggestion[];
  stops: { all: number; phone: number; email: number };
  importTags: string[];
  setImportTags: (t: string[]) => void;
  knownTags: string[];
  dateOrderOf: (itemId: string) => DateOrder | undefined;
  onFix: (l: Look, value: string) => void;
  /** D95: many values at once (Skip or the suggested fix for a selection). */
  onFixMany: (list: { look: Look; value: string }[]) => void;
  onUseColumn: (s: ReachSuggestion) => void;
  update: (id: string, fn: (it: Item) => Item) => void;
  /** D75: "X new · Y already in your contacts · Z merged inside your files". */
  preview?: string | null;
  /** D75: a list's "X already in your book · Y would change". */
  fileLine?: (itemId: string) => string | null;
  /** D75: People you already have (between the review and the tags). */
  between?: React.ReactNode;
  /** D93: placeholder phones and emails read as blank. */
  placeholders: number;
  /** D93: whether a value may go to M8 (never a RETR file or an agent row), and its row for context. */
  m8Allowed: (l: Look) => boolean;
  contextOf: (l: Look) => { file: string; headers: string[]; context: Record<string, string> };
  /** D93: a mixed import's rows and how each was sorted (null: not mixed), and moving one. */
  sortList: SortRow[] | null;
  sortingNow: boolean;
  onMove: (r: SortRow, to: "client" | "agent") => void;
}) {
  const { kind, items, records, looks, skipped } = props;
  const vs = props.valueSkips ?? [];
  const [tab, setTab] = useState<Tab>(looks.length ? "look" : "ready");
  const [fixing, setFixing] = useState(false);
  const [fixingAll, setFixingAll] = useState(false);
  const narrow = useNarrow();
  const fields = fieldsFor(kind) as Record<string, string>;
  const people = new Set(looks.map((l) => `${l.itemId}:${l.at}`)).size;
  const readyN = Math.max(0, records.length - people);
  const tabs: [Tab, string, number][] = [["ready", rv.tabs.ready, readyN], ["look", rv.tabs.look, looks.length], ["skipped", rv.tabs.skipped, skipped.length]];
  const skip = (l: Look) => props.onFix(l, l.keep ?? "");
  const isSlot = (f: string): f is SlotField => (SLOT_FIELDS as readonly string[]).includes(f);
  const failingAt = (l: Look) => looks.filter((x) => x.itemId === l.itemId && x.at === l.at && isSlot(x.field)).map((x) => x.field as SlotField);
  const acceptPlan = (p: RowPlan) => props.onSlots(p.itemId, p.at, p.plan.fixes);
  // D95: with more than 10 to look at, a box on each, Select all, Select all like this, and a bar of actions for the picked ones.
  const bulk = looks.length > BULK_AT;
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [done, setDone] = useState<string | null>(null);
  const [fixAllKeys, setFixAllKeys] = useState<Set<string> | null>(null);
  const liveKeys = useMemo(() => new Set(looks.map((l) => l.key)), [looks]);
  const chosen = looks.filter((l) => picked.has(l.key));
  const groups = useMemo(() => lookGroups(looks), [looks]);
  const fixes = useMemo(() => suggestedFixes(chosen, props.dateOrderOf), [chosen, props.dateOrderOf]);
  const allBox = useRef<HTMLInputElement>(null);
  const allOn = bulk && chosen.length === looks.length;
  const some = chosen.length > 0 && !allOn;
  useEffect(() => {
    if (allBox.current) allBox.current.indeterminate = some;
  }, [some]);
  // A value fixed elsewhere drops out of the selection.
  useEffect(() => {
    setPicked((cur) => {
      const next = new Set([...cur].filter((k) => liveKeys.has(k)));
      return next.size === cur.size ? cur : next;
    });
  }, [liveKeys]);
  const toggle = (key: string) => setPicked((cur) => {
    const next = new Set(cur);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const setMany = (keys: string[], on: boolean) => setPicked((cur) => {
    const next = new Set(cur);
    for (const k of keys) if (on) next.add(k); else next.delete(k);
    return next;
  });
  const bulkSkip = () => {
    props.onFixMany(skipValues(chosen));
    setDone(rv.bulk.done(chosen.length));
    setPicked(new Set());
  };
  const bulkFix = () => {
    props.onFixMany(fixes);
    setDone(rv.bulk.done(fixes.length));
    setPicked(new Set());
  };
  const fixAllLooks = fixAllKeys ? looks.filter((l) => fixAllKeys.has(l.key)) : looks;

  return (
    <>
      <section className="mlo-section" aria-live="polite">
        <h2>{rv.ready(records.length)}</h2>
        {props.preview ? <p className="im-preview">{props.preview}</p> : null}
        <p className="mlo-note">
          {rv.from(items.length, props.merged, skipped.length)}
          {props.over ? ` ${rv.over(props.over)}` : ""}
        </p>
        {props.stops.all || props.stops.phone || props.stops.email ? (
          <div className="mlo-flash mlo-flash--ok" role="status">
            {props.stops.all ? <p>{ic.optOutAll(props.stops.all)}</p> : null}
            {props.stops.phone ? <p>{ic.optOutPhone(props.stops.phone)}</p> : null}
            {props.stops.email ? <p>{ic.optOutEmail(props.stops.email)}</p> : null}
          </div>
        ) : null}
        <div className="cc-tabs-inline" role="tablist" aria-label={rv.tabsLabel}>
          {tabs.map(([k, label, n]) => (
            <button key={k} type="button" role="tab" id={`im-tab-${k}`} aria-controls={`im-panel-${k}`} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}
              onKeyDown={(e) => {
                const i = tabs.findIndex(([t]) => t === k);
                const to = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length][0] : e.key === "ArrowLeft" ? tabs[(i + tabs.length - 1) % tabs.length][0] : null;
                if (to) { e.preventDefault(); setTab(to); document.getElementById(`im-tab-${to}`)?.focus(); }
              }}>
              {label} ({n.toLocaleString("en-US")})
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`im-panel-${tab}`} aria-labelledby={`im-tab-${tab}`} className="im-panel">
          {tab === "ready" ? (
            <>
              <div className="mlo-scroll">
                <table className="mlo-table mlo-table--cards im-ready">
                  <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>State</th><th>{kind === "agents" ? "Brokerage" : "Relationship"}</th><th>{tc.previewTags}</th></tr></thead>
                  <tbody>
                    {records.slice(0, READY_SHOWN).map((r, i) => (
                      <tr key={i}>
                        <th scope="row">{`${r.firstName} ${r.lastName}`.trim() || "(no name)"}</th>
                        <td data-label="Phone">{formatPhone(r.phone)}</td>
                        <td data-label="Email">{r.email ?? ""}</td>
                        <td data-label="State">{r.state ?? ""}</td>
                        <td data-label={kind === "agents" ? "Brokerage" : "Relationship"}>{kind === "agents" ? r.agent?.brokerage ?? "" : RELATIONSHIP_LABELS[r.relationship]}</td>
                        <td data-label={tc.previewTags}>
                          {r.tags.length ? (
                            <span className="cc-tags">
                              {r.tags.slice(0, 3).map((t) => <span key={t} className="cc-tag cc-tag--sm">{t}</span>)}
                              {r.tags.length > 3 ? <span className="cc-tag cc-tag--sm cc-tag--more">{tc.more(r.tags.length - 3)}</span> : null}
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rv.readyNote(READY_SHOWN, records.length) ? <p className="mlo-note">{rv.readyNote(READY_SHOWN, records.length)}</p> : null}
              {kind === "contacts" && records.some((r) => r.attestedOptIns.length) ? <p className="mlo-note">Some files have opt-in columns. Those are recorded as <strong>your word</strong> that they opted in, not as proof.</p> : null}
            </>
          ) : tab === "look" ? (
            looks.length || fixing || fixingAll ? (
              <>
                {fixingAll ? (
                  <FixAll looks={fixAllLooks} kind={kind} allowed={props.m8Allowed} contextOf={props.contextOf} dateOrderOf={props.dateOrderOf} onAccept={props.onFix} plans={props.plans} slotsAt={props.slotsAt} onAcceptRow={acceptPlan} onClose={() => { setFixingAll(false); setFixAllKeys(null); }} />
                ) : fixing ? (
                  <FixWithM8 looks={looks} kind={kind} dateOrderOf={props.dateOrderOf} onSave={props.onFix} onSkip={skip} onClose={() => setFixing(false)} />
                ) : (
                  <div className="mlo-actions">
                    <button type="button" className="mlo-btn" onClick={() => setFixingAll(true)}>{kind === "contacts" ? ic.fixAll.open : ic.fixAll.openLocal}</button>
                    <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setFixing(true)}>{ic.fix.open}</button>
                  </div>
                )}
                {looks.length ? <p className="mlo-note">{rv.lookNote}</p> : null}
                {props.placeholders ? <p className="mlo-note">{rv.placeholders(props.placeholders)}</p> : null}
                {!fixingAll ? <ShiftCards plans={props.plans} multi={items.length > 1} onAccept={acceptPlan} /> : null}
                {done ? <p className="mlo-note" role="status">{done}</p> : null}
                {bulk ? (
                  <div className="im-bulk" role="group" aria-label={rv.bulk.region}>
                    <label className="mlo-check im-bulk__all">
                      <input ref={allBox} type="checkbox" checked={allOn} onChange={(e) => setMany(looks.map((l) => l.key), e.target.checked)} />
                      <span>{rv.bulk.selectAll(looks.length)}</span>
                    </label>
                    {groups.length > 1 ? (
                      <div className="im-bulk__groups" role="group" aria-label={rv.bulk.groupsLabel}>
                        <span className="im-bulk__eyebrow" aria-hidden="true">{rv.bulk.groupsLabel}</span>
                        {groups.map((g) => {
                          const on = g.keys.every((k) => picked.has(k));
                          const label = `${FIX_LABELS[g.field]} · ${rv.bulk.reasons[g.reason]}`;
                          return <button key={g.id} type="button" className="mlo-btn mlo-btn--ghost im-choice" aria-pressed={on} onClick={() => setMany(g.keys, !on)}>{rv.bulk.group(label, g.keys.length)}</button>;
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <ul className="im-look">
                  {looks.slice(0, LOOK_SHOWN).map((l) => (
                    <li key={l.key} className={`im-look__row${bulk ? " im-look__row--pick" : ""}`} data-picked={picked.has(l.key) ? "" : undefined}>
                      {bulk ? (
                        <label className="im-look__pick">
                          <input type="checkbox" checked={picked.has(l.key)} onChange={() => toggle(l.key)} aria-label={rv.bulk.pick(`${l.name} · ${FIX_LABELS[l.field]} · row ${l.row}`)} />
                        </label>
                      ) : null}
                      <div className="im-look__who">
                        <strong>{l.name}</strong>
                        <span className="im-look__field">{FIX_LABELS[l.field]}{items.length > 1 ? ` · ${l.file}, row ${l.row}` : ` · row ${l.row}`}</span>
                        <span className="im-look__raw">{l.raw ? <>“{l.raw}” {l.reason}</> : l.reason}</span>
                        {isSlot(l.field) ? (
                          <MoveTo
                            from={l.field}
                            slots={props.slotsAt(l.itemId, l.at)}
                            failing={failingAt(l)}
                            dateOrder={props.dateOrderOf(l.itemId)}
                            onMove={(to) => {
                              const patch = moveOne(props.slotsAt(l.itemId, l.at), failingAt(l), l.field as SlotField, to, { dateOrder: props.dateOrderOf(l.itemId) });
                              if (patch) props.onSlots(l.itemId, l.at, patch);
                            }}
                          />
                        ) : null}
                      </div>
                      {narrow ? (
                        <DetailSheet label={rv.fix} title={`${FIX_LABELS[l.field]} · ${l.name}`} buttonClassName="mlo-btn mlo-btn--ghost" className="cc-dsheet" closeLabel={ic.fix.close}>
                          <FixEditor look={l} dateOrder={props.dateOrderOf(l.itemId)} saveLabel={rv.save} onSave={(v) => props.onFix(l, v)} onSkip={() => skip(l)} autoFocus />
                        </DetailSheet>
                      ) : (
                        <FixEditor look={l} dateOrder={props.dateOrderOf(l.itemId)} saveLabel={rv.save} onSave={(v) => props.onFix(l, v)} onSkip={() => skip(l)} />
                      )}
                    </li>
                  ))}
                </ul>
                {looks.length > LOOK_SHOWN ? <p className="mlo-note">{rv.lookMore(looks.length - LOOK_SHOWN)}</p> : null}
                {bulk && chosen.length ? (
                  <div className="cc-bulkbar im-bulkbar" role="region" aria-label={rv.bulk.selected(chosen.length)}>
                    <p className="cc-bulkbar__count"><strong>{rv.bulk.selected(chosen.length)}</strong></p>
                    <div className="cc-bulkbar__row">
                      <button type="button" className="mlo-btn" onClick={bulkSkip}>{rv.bulk.skip(chosen.length)}</button>
                      {fixes.length ? <button type="button" className="mlo-btn mlo-btn--ghost" onClick={bulkFix}>{rv.bulk.useFix(fixes.length)}</button> : null}
                      {!fixingAll ? <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => { setFixAllKeys(new Set(chosen.map((l) => l.key))); setFixingAll(true); setFixing(false); }}>{kind === "contacts" ? rv.bulk.askM8 : rv.bulk.askLocal}</button> : null}
                      <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setPicked(new Set())}>{rv.bulk.clear}</button>
                    </div>
                    <p className="mlo-note cc-bulkbar__note">{fixes.length ? rv.bulk.skipNote : `${rv.bulk.skipNote} ${rv.bulk.noFix}`}</p>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <p className="mlo-note">{rv.lookNone}</p>
                {props.placeholders ? <p className="mlo-note">{rv.placeholders(props.placeholders)}</p> : null}
              </>
            )
          ) : skipped.length ? (
            <>
              <p className="mlo-note">{rv.skippedNote}</p>
              {props.suggestions.map((s) => (
                <div key={`${s.itemId}-${s.col}`} className="mlo-flash im-suggest">
                  <p>{rv.suggest(s.header, fields[s.field] ?? s.field)}</p>
                  <div className="mlo-row-form">
                    <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => props.onUseColumn(s)}>{rv.useIt}</button>
                  </div>
                </div>
              ))}
              <div className="mlo-scroll">
                <table className="mlo-table mlo-table--cards">
                  <thead><tr><th>{rv.cols.name}</th><th>{rv.cols.file}</th><th>{rv.cols.row}</th><th>{rv.cols.reason}</th></tr></thead>
                  <tbody>
                    {skipped.slice(0, SKIPPED_SHOWN).map((p) => (
                      <tr key={`${p.itemId}-${p.row}`}>
                        <th scope="row">{p.name ?? "(no name)"}</th>
                        <td data-label={rv.cols.file}>{p.file}</td>
                        <td data-label={rv.cols.row}>{p.row}</td>
                        <td data-label={rv.cols.reason}>{skipReason(p.reason)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {skipped.length > SKIPPED_SHOWN ? <p className="mlo-note">{rv.skippedMore(skipped.length - SKIPPED_SHOWN)}</p> : null}
              <div className="mlo-actions">
                <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => downloadText(skippedCsv([...skipped, ...vs]), `loanm8-skipped-rows-${new Date().toISOString().slice(0, 10)}.csv`)}>{rv.download}</button>
              </div>
            </>
          ) : (
            <p className="mlo-note">{rv.skippedNone}</p>
          )}
          {vs.length ? (
            <>
              <p className="mlo-note">{rv.birthdaysNotRead(vs.length)}</p>
              {!skipped.length ? (
                <div className="mlo-actions">
                  <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => downloadText(skippedCsv(vs), `loanm8-skipped-rows-${new Date().toISOString().slice(0, 10)}.csv`)}>{rv.download}</button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </section>

      {props.sortList ? <SortReview rows={props.sortList} working={props.sortingNow} onMove={props.onMove} multi={items.length > 1} /> : null}

      {props.between}

      <section className="mlo-section">
        <h2>{rv.tagsTitle}</h2>
        <div className="im-tags" role="group" aria-labelledby="im-tags-title">
          <h3 id="im-tags-title" className="cc-card__title">{tc.importTitle}</h3>
          <p className="mlo-note">{tc.importNote}</p>
          <TagInput value={props.importTags} onChange={props.setImportTags} suggestions={props.knownTags} max={MAX_IMPORT_TAGS} label={tc.importTitle} />
        </div>
        <ol className="im-files">
          {items.map((it) => (
            <li key={it.id} className="cc-card">
              <div className="im-tags im-tags--list" role="group" aria-label={`${tc.listLabel}: ${it.name}`}>
                <p className="cc-card__title">{it.name}</p>
                {props.fileLine?.(it.id) ? <p className="mlo-note">{props.fileLine(it.id)}</p> : null}
                <p className="im-tags__label">{tc.listLabel}</p>
                <TagInput value={it.tags} onChange={(tags) => props.update(it.id, (x) => ({ ...x, tags }))} suggestions={props.knownTags.filter((t) => !props.importTags.includes(t))} max={MAX_IMPORT_TAGS} label={`${tc.listLabel}: ${it.name}`} />
                {it.mapping.tags !== undefined ? <p className="mlo-note">{tc.fileColumn}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/**
 * D93: a mixed import's split: "N clients · N agents", then the agents and
 * the rows that couldn't be sorted (counted as clients), each with a button
 * to move it; the clients in a fold. Moving a row changes nothing else.
 */
function SortReview({ rows, working, onMove, multi }: { rows: SortRow[]; working: boolean; onMove: (r: SortRow, to: "client" | "agent") => void; multi: boolean }) {
  const s = ic.sort;
  const agents = rows.filter((r) => r.agent);
  const unsure = rows.filter((r) => !r.agent && r.why === null);
  const clients = rows.filter((r) => !r.agent && r.why !== null);
  const table = (list: SortRow[], label: string) => (
    <div className="mlo-scroll">
      <table className="mlo-table mlo-table--cards im-sort">
        <caption className="sr-only">{label}</caption>
        <thead><tr><th>{s.cols.name}</th><th>{s.cols.row}</th><th>{s.cols.why}</th><th>{s.cols.move}</th></tr></thead>
        <tbody>
          {list.slice(0, SORT_SHOWN).map((r) => {
            const to = r.agent ? "client" : "agent";
            const verb = r.agent ? s.toClients : s.toAgents;
            return (
              <tr key={`${r.itemId}:${r.at}`}>
                <th scope="row">{r.name}</th>
                <td data-label={s.cols.row}>{multi ? `${r.file}, row ${r.row}` : `Row ${r.row}`}</td>
                <td data-label={s.cols.why}>{s.why[r.why ?? "none"]}</td>
                <td data-label={s.cols.move}><button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => onMove(r, to)} aria-label={s.moveLabel(r.name, verb)}>{verb}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className="mlo-section im-sortsec" aria-labelledby="im-sort-title" aria-live="polite">
      <h2 id="im-sort-title">{s.title}</h2>
      <p className="im-preview">{s.counts(rows.length - agents.length, agents.length)}</p>
      {working ? <p className="mlo-note" role="status">{s.working}</p> : null}
      {unsure.length ? <p className="mlo-note">{s.unsure(unsure.length)}</p> : null}
      <p className="mlo-note">{s.note}</p>
      {agents.length ? (
        <>
          <h3 className="cc-card__title im-sub">{s.lists.agents} ({agents.length.toLocaleString("en-US")})</h3>
          {table(agents, s.lists.agents)}
          {agents.length > SORT_SHOWN ? <p className="mlo-note">{s.more(agents.length - SORT_SHOWN)}</p> : null}
        </>
      ) : null}
      {unsure.length ? (
        <>
          <h3 className="cc-card__title im-sub">{s.lists.unsure} ({unsure.length.toLocaleString("en-US")})</h3>
          {table(unsure, s.lists.unsure)}
          {unsure.length > SORT_SHOWN ? <p className="mlo-note">{s.more(unsure.length - SORT_SHOWN)}</p> : null}
        </>
      ) : null}
      {clients.length ? (
        <details className="mlo-details">
          <summary>{s.lists.clients} ({clients.length.toLocaleString("en-US")})</summary>
          {table(clients, s.lists.clients)}
          {clients.length > SORT_SHOWN ? <p className="mlo-note">{s.more(clients.length - SORT_SHOWN)}</p> : null}
        </details>
      ) : null}
    </section>
  );
}
