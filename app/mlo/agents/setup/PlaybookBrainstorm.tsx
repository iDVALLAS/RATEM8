"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import InfoTip from "../../InfoTip";
import { playbookCopy as C } from "@/lib/content/playbooks";
import { addIdeaAction, brainstormAction } from "../actions";
import type { IdeaView } from "@/lib/agents/playbook-ai";

/**
 * D103 "Brainstorm with M8": a theme (typed, or one of the suggestions) → five ideas, each already checked by Compliance
 * on the server (a name, who sends it, email or text, when it runs, a first draft). Add makes one a playbook of the loan
 * officer's own (checked again on the server, unapproved); it then shows with the other playbooks above, to edit, give a
 * list and approve. Only the theme goes to M8.
 */
export default function PlaybookBrainstorm() {
  const B = C.brainstorm;
  const router = useRouter();
  const [theme, setTheme] = useState("");
  const [ideas, setIdeas] = useState<IdeaView[] | null>(null);
  const [dropped, setDropped] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Record<number, string>>({});
  const [addError, setAddError] = useState<Record<number, string>>({});
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState<number | null>(null);

  const run = (words: string) => {
    const t = words.trim();
    setError(null);
    if (!t) return setError(B.empty);
    start(async () => {
      const r = await brainstormAction(t).catch(() => null);
      if (!r) return setError(B.failed);
      setAdded({});
      setAddError({});
      if (!r.ok) {
        setIdeas(null);
        return setError(r.error);
      }
      setIdeas(r.ideas);
      setDropped(r.dropped);
    });
  };

  const add = (i: number, idea: IdeaView) => {
    setAdding(i);
    setAddError((e) => ({ ...e, [i]: "" }));
    start(async () => {
      const r = await addIdeaAction({ name: idea.name, agent: idea.agent, channel: idea.channel, to: idea.to, trigger: idea.trigger, subject: idea.subject, body: idea.body }).catch(() => null);
      setAdding(null);
      if (!r) return setAddError((e) => ({ ...e, [i]: C.errors.failed }));
      if (!r.ok) return setAddError((e) => ({ ...e, [i]: r.error }));
      setAdded((a) => ({ ...a, [i]: r.id }));
      router.refresh();
    });
  };

  return (
    <div className="ag-bs cc-ask" id="pb-brainstorm" data-cc-help="team.brainstorm">
      <div className="ag-pb__panelhead">
        <h3 className="ag-sub" id="pb-brainstorm-h">{B.head}</h3>
        <InfoTip label={C.brainstormTipLabel} title={C.brainstormTipTitle} size="sm">
          {C.brainstormTip.map((t) => <p key={t}>{t}</p>)}
        </InfoTip>
      </div>
      <p className="mlo-note">{B.intro}</p>
      <form
        className="cc-ask__form"
        onSubmit={(e) => {
          e.preventDefault();
          run(theme);
        }}
      >
        <label htmlFor="pb-brainstorm-input" className="cc-ask__title">{B.label}</label>
        <p className="mlo-note cc-ask__note" id="pb-brainstorm-ai">{B.disclosure}</p>
        <div className="mlo-row-form cc-ask__row">
          <input id="pb-brainstorm-input" className="mlo-input" value={theme} onChange={(e) => setTheme(e.target.value)} placeholder={B.placeholder} aria-describedby="pb-brainstorm-ai" maxLength={200} autoComplete="off" disabled={pending} />
          <button type="submit" className="mlo-btn" disabled={pending}>{pending && adding === null ? B.working : B.go}</button>
        </div>
      </form>
      <div className="ag-listask__try">
        <span className="mlo-note">{B.tryHead}</span>
        <ul className="cc-leadask__try" aria-label={B.tryHead}>
          {B.chips.map((q) => (
            <li key={q}>
              <button type="button" className="cc-leadask__q" disabled={pending} onClick={() => { setTheme(q); run(q); }}>{q}</button>
            </li>
          ))}
        </ul>
      </div>
      {error ? <p className="cc-ask__error" role="alert">{error}</p> : null}
      {pending && adding === null ? <p className="mlo-note" role="status">{B.working}</p> : null}
      {ideas ? (
        <div className="ag-bs__ideas" aria-live="polite">
          <p className="ag-sub ag-bs__count">{B.ideasHead(ideas.length)}</p>
          {dropped ? <p className="mlo-note">{B.dropped(dropped)}</p> : null}
          <ul className="ag-pbs">
            {ideas.map((idea, i) => (
              <li key={`${i}-${idea.name}`} className="ag-pb ag-bs__idea">
                <div className="ag-pb__head">
                  <strong className="ag-pb__name">{idea.name}</strong>
                  <span className={`ag-badge ag-badge--${idea.agent}`}>{idea.member} · {idea.channel === "email" ? B.email : B.text} {idea.to === "agent" ? B.toAgent : B.toClient}</span>
                </div>
                <p className="mlo-note ag-pb__when">{B.whenRuns}{idea.when}</p>
                {idea.fromList ? <p className="mlo-note">{B.fromList}</p> : null}
                <pre className="ag-pb__words">{idea.subject ? `Subject: ${idea.subject}\n\n` : ""}{idea.body}</pre>
                <div className="mlo-actions">
                  {added[i] ? (
                    <p className="ag-pb__status is-on" role="status">{B.added}</p>
                  ) : (
                    <button type="button" className="mlo-btn" disabled={pending} onClick={() => add(i, idea)} aria-label={`${B.add}: ${idea.name}`}>{adding === i ? B.adding : B.add}</button>
                  )}
                </div>
                {addError[i] ? <p className="cc-ask__error" role="alert">{addError[i]}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
