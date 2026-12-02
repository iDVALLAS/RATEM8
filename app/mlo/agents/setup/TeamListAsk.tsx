"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { cleanRule, describeRule, isEmptyRule, ruleQuery, type ListRule, type RuleChip } from "@/lib/contacts/filter";
import { RELATIONSHIP_LABELS } from "@/lib/contacts/mapping";
import { contactListsCopy as lc } from "@/lib/content/contact-lists";
import { teamListsCopy as T } from "@/lib/content/team-lists";
import { PARTNERS_PAGE } from "@/lib/content/partner-portal";
import { Editor, GROUP_OF, chipLabels, groupsFor, without, type Group } from "../../contacts/AskList";
import { assignListAction, teamAskAction, teamPreviewAction, teamSaveListAction } from "../actions";
import type { ListAgent, Preview } from "@/lib/agents/lists";

type Saved = { id: string; name: string; members: ListAgent[]; canGive: boolean };

/**
 * D101 "Ask M8 for a list" in Lists for your team: the D80 ask (only the words go to M8), the rule as chips you can
 * change, the live count with the first few people and how many can be texted today, Save as a list (a D78 list, so
 * it's on Contacts too), then Give this list to a team member picked by what's in it (bound actions). The floating
 * Concierge hands an ask over as `prefill` (?ask=…): it lands in the box and waits for Ask M8.
 */
export default function TeamListAsk({ prefill = "" }: { prefill?: string }) {
  const [text, setText] = useState(prefill);
  const [rule, setRule] = useState<ListRule | null>(null);
  const [by, setBy] = useState<"m8" | "words" | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<Group | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!prefill) return;
    setText(prefill);
    box.current?.focus();
    box.current?.scrollIntoView({ block: "center" });
  }, [prefill]);

  const ask = (words: string) => {
    setError(null);
    const req = words.trim();
    if (!req) return setError(lc.ask.empty);
    start(async () => {
      const r = await teamAskAction(req).catch(() => null);
      if (!r) return setError(T.errors.failed);
      if (!r.ok) return setError(r.error);
      setRule(r.rule);
      setBy(r.by);
      setPreview(r.preview);
      setSaved(null);
      setEdit(null);
      setAdding(false);
      setName((n) => n || req.replace(/^(make|build|create|give|get|pull|find)( me)? (a )?(list of )?/i, "").slice(0, 60).replace(/^\w/, (c) => c.toUpperCase()));
      requestAnimationFrame(() => result.current?.focus());
    });
  };

  const change = (next: ListRule) => {
    setError(null);
    setEdit(null);
    setAdding(false);
    start(async () => {
      const r = await teamPreviewAction(cleanRule(next)).catch(() => null);
      if (!r) return setError(T.errors.failed);
      if (!r.ok) return setError(r.error);
      setRule(r.rule);
      setPreview(r.preview);
      setSaved(null);
    });
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rule) return;
    setError(null);
    start(async () => {
      const r = await teamSaveListAction(name, rule).catch(() => null);
      if (!r) return setError(T.errors.failed);
      if (!r.ok) return setError(r.error);
      setSaved({ id: r.id, name: r.name, members: r.members, canGive: r.canGive });
    });
  };

  const kind = rule?.kind ?? "contact";
  const chips: RuleChip[] = rule ? describeRule(rule, chipLabels) : [];
  if (rule?.kind === "agent") chips.unshift({ key: "kind", label: lc.chip.kindAgent });
  const empty = !rule || (isEmptyRule(rule) && rule.kind !== "agent");

  return (
    <div className="cc-ask ag-listask" id="team-ask" data-cc-help="team.lists">
      <form
        className="cc-ask__form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <label htmlFor="team-ask-input" className="cc-ask__title">{T.heading}</label>
        <p className="mlo-note cc-ask__note" id="team-ask-ai">{T.disclosure}</p>
        <div className="mlo-row-form cc-ask__row">
          <input id="team-ask-input" ref={box} className="mlo-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={T.placeholder} aria-label={T.label} aria-describedby="team-ask-ai" maxLength={300} autoComplete="off" disabled={pending} />
          <button type="submit" className="mlo-btn" disabled={pending}>{pending ? T.working : T.go}</button>
        </div>
      </form>
      <div className="ag-listask__try">
        <span className="mlo-note">{T.tryHead}</span>
        <ul className="cc-leadask__try" aria-label={T.tryHead}>
          {T.tries.map((q) => (
            <li key={q}>
              <button type="button" className="cc-leadask__q" disabled={pending} onClick={() => { setText(q); ask(q); }}>{q}</button>
            </li>
          ))}
        </ul>
      </div>
      {error ? <p className="cc-ask__error" role="alert">{error}</p> : null}

      {rule && preview ? (
        <div className="ag-listask__result" ref={result} tabIndex={-1} aria-live="polite">
          <div className="cc-ask__read">
            <span className="cc-ask__as">{by === "words" ? T.readAsWords : T.readAs}</span>
            <ul className="cc-ask__chips" aria-label={T.readAs}>
              {chips.map((c) => {
                const g = GROUP_OF[c.key];
                return (
                  <li key={`${c.key}|${c.label}`} className="cc-ask__chip">
                    {g ? (
                      <button type="button" className="cc-tag" aria-expanded={edit === g} aria-label={T.edit(c.label)} onClick={() => { setAdding(false); setEdit(edit === g ? null : g); }}>{c.label}</button>
                    ) : (
                      <span className="cc-tag">{c.label}</span>
                    )}
                    {c.key !== "kind" ? <button type="button" className="cc-ask__x" aria-label={T.remove(c.label)} disabled={pending} onClick={() => change(without(rule, c.key, c.label))}>×</button> : null}
                  </li>
                );
              })}
              <li>
                <button type="button" className="cc-linkbtn cc-ask__add" aria-expanded={adding} onClick={() => { setEdit(null); setAdding(!adding); }}>{T.addRule}</button>
              </li>
            </ul>
          </div>
          {adding ? (
            <label className="mlo-field cc-ask__pick">
              <span>{T.pickRule}</span>
              <select className="mlo-select" value="" onChange={(e) => { if (e.target.value) { setAdding(false); setEdit(e.target.value as Group); } }}>
                <option value="">…</option>
                {groupsFor(kind).map((g) => <option key={g} value={g}>{lc.ask.fields[g]}</option>)}
              </select>
            </label>
          ) : null}
          {edit ? <Editor key={edit} group={edit} rule={rule} onApply={change} onCancel={() => setEdit(null)} applyLabel={T.apply} /> : null}
          {by === "words" ? <p className="mlo-note cc-ask__note">{lc.ask.noAi}</p> : null}

          <div className="ag-listask__count" data-count={preview.total}>
            <p className="ag-listask__n" role="status">{pending ? T.counting : T.count(preview.total)}</p>
            {preview.first.length ? (
              <>
                <p className="mlo-note cc-ask__note">{T.firstFew}</p>
                <ul className="ag-listask__people">
                  {preview.first.map((p) => (
                    <li key={p.id}>
                      <Link href={`/mlo/contacts/${p.id}`}>{p.name}</Link>
                      <span className="mlo-note"> · {p.kind === "agent" ? lc.chip.kindAgent : (RELATIONSHIP_LABELS[p.relationship] ?? p.relationship)}{p.city ? ` · ${p.city}` : ""}</span>
                    </li>
                  ))}
                </ul>
                <p className="ag-listask__perm"><strong>{T.textable(preview.textable, preview.checked, preview.total)}</strong> <span className="mlo-note">{T.textableNote}</span></p>
                <p className="mlo-note cc-ask__note"><Link href={`/mlo/contacts?${ruleQuery(rule)}`}>{T.view}</Link></p>
                {/* D107: a list of agents can be invited to Agent M8 in one go (the invite page previews it; hold to send). */}
                {rule.kind === "agent" && preview.total ? <p className="mlo-note cc-ask__note"><Link href={`/mlo/partners/invite?${ruleQuery(rule)}`}>{PARTNERS_PAGE.listInvite(Math.min(preview.total, 25))}</Link></p> : null}
              </>
            ) : null}
          </div>

          {empty ? (
            <p className="mlo-note cc-ask__note">{T.noRules}</p>
          ) : saved ? (
            <div className="ag-listask__give" aria-labelledby="team-give-h">
              <p className="mlo-flash" role="status">{T.savedNote(saved.name)}</p>
              <h3 id="team-give-h" className="ag-sub">{T.giveHead}</h3>
              {!saved.canGive ? (
                <p className="mlo-note">{T.assistant}</p>
              ) : saved.members.length ? (
                <>
                  <p className="mlo-note">{T.giveNote}</p>
                  <ul className="ag-listask__members">
                    {saved.members.map((m, i) => (
                      <li key={m} className="ag-listask__member">
                        <form action={assignListAction.bind(null, saved.id, m)}>
                          <button type="submit" className={`mlo-btn${i ? " mlo-btn--ghost" : ""}`}>{T.give(T.member[m])}</button>
                        </form>
                        <span className="mlo-note">{T.does[m]}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mlo-note">{T.noFit}</p>
              )}
            </div>
          ) : (
            <form className="ag-listask__save" onSubmit={save}>
              <label className="mlo-field">
                <span>{T.saveName}</span>
                <input className="mlo-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={T.saveNamePlaceholder} required autoComplete="off" />
              </label>
              <div className="mlo-actions">
                <button type="submit" className="mlo-btn" disabled={pending}>{pending ? T.saving : T.save}</button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </div>
  );
}
