"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useMic } from "@/components/chat/useMic";
import { AGENTS, type AgentKey } from "@/lib/agents/team";
import { floatCopy as F, HELP_TIPS, MEMBER_MARK, type BatchTopic } from "@/lib/content/concierge-float";
import type { AskAnswer, BatchResult, Brainstorm, DrumAction, DrumItem, FloatOpen } from "@/lib/concierge/float/service";
import type { FloatAction, Suggestion } from "@/lib/concierge/float/pages";
import { addIdeasAction, askFloatAction, brainstormAction, draftBatchAction, drumUpAction, floatOpenAction, notRightAction } from "./float-actions";
import { offlineAnswer, type AnswerView, type AskContext } from "@/lib/concierge/float/guide";

/** D100: the longest the panel waits for an answer before it answers from the guide itself. */
const ASK_TIMEOUT_MS = 15_000;

type View = "home" | "batch" | "brainstorm" | "help" | "import" | "business" | "ask";
type Opened = Extract<FloatOpen, { ok: true }> & { goal?: string };
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
const NATIVE = /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY|DETAILS)$/;

/** A team member's round badge. */
function Mark({ who }: { who: AgentKey | "concierge" }) {
  return <span className="cc-flt__mark" aria-hidden="true">{MEMBER_MARK[who]}</span>;
}

/**
 * D98: the floating Concierge's panel: a right drawer on desktop, a bottom sheet under 640px (a modal <dialog>, so
 * the page behind is inert; Tab stays inside, Esc closes, focus goes back to what opened it). Loaded on first open.
 * Inside: the page's top job, four ways in (Team brainstorm, Help me here, Import contacts, Drum up business), and
 * the ask box with the AI disclosure. Nothing in it sends a message to anyone.
 */
export default function ConciergePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = usePathname() ?? "/mlo";
  const router = useRouter();
  const dlg = useRef<HTMLDialogElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("home");
  const [data, setData] = useState<Opened | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [batch, setBatch] = useState<{ topic: BatchTopic; result: BatchResult | null } | null>(null);
  const [ideas, setIdeas] = useState<Extract<Brainstorm, { ok: true }> | null>(null);
  const [goal, setGoal] = useState("");
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [addMsg, setAddMsg] = useState<string | null>(null);
  const [drum, setDrum] = useState<DrumItem[] | null>(null);
  const [answer, setAnswer] = useState<AnswerView | null>(null);
  // D100: the last topic, for a follow-up ("and my application link?"). In memory only, gone when the page reloads.
  const [ctx, setCtx] = useState<AskContext | null>(null);
  const [miss, setMiss] = useState<"" | "sending" | "sent">("");
  const [text, setText] = useState("");
  const [pointing, setPointing] = useState(false);
  const [noHelp, setNoHelp] = useState(false);

  // Open and close the dialog with the prop; each open reads the page afresh.
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !pointing) {
      if (!d.open) d.showModal();
      window.setTimeout(() => head.current?.focus(), 0);
    } else if (d.open) d.close();
  }, [open, pointing]);
  useEffect(() => {
    if (!open) return;
    setView("home");
    setError(null);
    setAnswer(null);
    setCtx(null);
    setNoHelp(false);
    let live = true;
    floatOpenAction(path)
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setData(r);
          setGoal((g) => g || r.goal || F.brainstorm.goalDefault);
        } else setError(r.error);
      })
      .catch(() => live && setError(F.error));
    return () => {
      live = false;
    };
  }, [open, path]);
  // Leaving the page closes the panel.
  const lastPath = useRef(path);
  useEffect(() => {
    if (lastPath.current !== path && open) onClose();
    lastPath.current = path;
  }, [path, open, onClose]);
  useEffect(() => {
    body.current?.scrollTo?.({ top: 0 });
  }, [view]);

  const go = (v: View) => {
    setError(null);
    setView(v);
    if (v === "brainstorm" && !ideas) think(goal || data?.goal || F.brainstorm.goalDefault);
    if (v === "business" && !drum) start(async () => {
      const r = await drumUpAction().catch(() => ({ ok: false as const, error: F.error }));
      if (r.ok) setDrum(r.items);
      else setError(r.error);
    });
  };
  const think = (g: string) => start(async () => {
    const r = await brainstormAction(g).catch(() => ({ ok: false as const, error: F.error }));
    if (r.ok) {
      setIdeas(r);
      setAdded(new Set());
      setAddMsg(null);
    } else setError(r.error);
  });
  const runBatch = (topic: BatchTopic) => {
    setView("batch");
    setBatch({ topic, result: null });
    const run = draftBatchAction.bind(null, topic);
    start(async () => {
      const r = await run().catch(() => ({ ok: false as const, error: F.error }));
      setBatch({ topic, result: r });
      if (r.ok && r.made) router.refresh();
    });
  };
  const addKeys = (keys: string[]) => {
    const add = addIdeasAction.bind(null, keys);
    start(async () => {
      const r = await add().catch(() => ({ ok: false, line: F.error }));
      setAddMsg(r.line);
      if (r.ok) {
        setAdded((s) => new Set([...s, ...keys]));
        router.refresh();
      }
    });
  };
  const ask = (q: string) => {
    const t = q.trim();
    if (!t) return;
    setView("ask");
    setAnswer(null);
    setError(null);
    setMiss("");
    start(async () => {
      // D100: a failed or slow server call never leaves a blank panel: the guide answers here instead.
      const timeout = new Promise<null>((res) => window.setTimeout(() => res(null), ASK_TIMEOUT_MS));
      const r: AskAnswer | null = await Promise.race([askFloatAction(t, path, ctx).catch(() => null), timeout]);
      if (!r) {
        const off = offlineAnswer(t, path, ctx);
        setAnswer(off);
        setCtx(off.context ?? null);
        setText("");
      } else if (r.ok) {
        setAnswer(r);
        setCtx(r.context ?? null);
        setText("");
      } else setError(r.error);
    });
  };
  const [micErr, setMicErr] = useState<string | null>(null);
  const mic = useMic(useCallback((heard: string) => setText((t) => (t ? `${t} ${heard}` : heard)), []), (m) => setMicErr(m || null), { endpoint: "/api/cc/loa/listen" });

  // ---- Point at something ----
  const [tip, setTip] = useState<{ key: string; x: number; y: number } | null>(null);
  const tabbed = useRef<HTMLElement[]>([]);
  const stopPoint = useCallback(() => {
    document.documentElement.classList.remove("cc-pointing");
    for (const el of tabbed.current) {
      el.removeAttribute("tabindex");
      delete el.dataset.ccHelpTab;
    }
    tabbed.current = [];
    setTip(null);
    setPointing(false);
    setView("help");
  }, []);
  const startPoint = () => {
    const els = [...document.querySelectorAll<HTMLElement>("main [data-cc-help]")].filter((el) => HELP_TIPS[el.dataset.ccHelp ?? ""] && el.getClientRects().length);
    if (!els.length) {
      setNoHelp(true);
      return;
    }
    for (const el of els) {
      if (!NATIVE.test(el.tagName) && !el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "0");
        el.dataset.ccHelpTab = "1";
        tabbed.current.push(el);
      }
    }
    document.documentElement.classList.add("cc-pointing");
    setPointing(true);
  };
  useEffect(() => {
    if (!pointing) return;
    const inUi = (t: EventTarget | null) => t instanceof Element && !!t.closest(".cc-pointbar, .cc-pointtip");
    const show = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      setTip({ key: el.dataset.ccHelp ?? "", x: r.left, y: r.bottom });
    };
    const onClick = (e: MouseEvent) => {
      if (inUi(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-cc-help]") : null;
      if (el && HELP_TIPS[el.dataset.ccHelp ?? ""]) show(el);
      else setTip(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        stopPoint();
        return;
      }
      const el = e.target instanceof HTMLElement ? e.target : null;
      if ((e.key === "Enter" || e.key === " ") && el?.dataset.ccHelp && HELP_TIPS[el.dataset.ccHelp] && !inUi(el)) {
        e.preventDefault();
        e.stopPropagation();
        show(el);
      }
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [pointing, stopPoint]);
  useEffect(() => () => document.documentElement.classList.remove("cc-pointing"), []);

  // ---- Keyboard: Tab stays in the panel; Esc closes ----
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !dlg.current) return;
    const items = [...dlg.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === head.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const sub = view === "home" ? F.sub : view === "batch" ? (batch?.topic === "agents" ? F.batch.titleAgents : F.batch.title) : view === "brainstorm" ? F.tiles.brainstorm.title : view === "help" ? F.tiles.help.title : view === "import" ? F.tiles.import.title : view === "business" ? F.business.title : F.ask.label;
  const back = <button type="button" className="cc-flt__back" onClick={() => go("home")}>{F.back}</button>;
  const linkOut = (href: string, label: string, primary = false) => (
    <Link href={href} className={`mlo-btn${primary ? "" : " mlo-btn--ghost"}`} onClick={onClose}>{label}</Link>
  );
  const act = (s: Suggestion, primary = true) => {
    const a: FloatAction = s.action;
    if (a.kind === "batch") return <button type="button" className={`mlo-btn${primary ? "" : " mlo-btn--ghost"}`} disabled={pending} onClick={() => runBatch(a.topic)}>{s.label}</button>;
    if (a.kind === "link") return linkOut(a.href, s.label, primary);
    return <button type="button" className={`mlo-btn${primary ? "" : " mlo-btn--ghost"}`} onClick={() => go(a.view)}>{s.label}</button>;
  };
  const drumAct = (a: DrumAction, i: number) => (a.kind === "batch" ? <button key={i} type="button" className={`mlo-btn${i ? " mlo-btn--ghost" : ""}`} disabled={pending} onClick={() => runBatch(a.topic)}>{a.label}</button> : <Link key={i} href={a.href} className={`mlo-btn${i ? " mlo-btn--ghost" : ""}`} onClick={onClose}>{a.label}</Link>);

  const content = () => {
    if (error && view === "home") return <p className="mlo-flash mlo-flash--err" role="alert">{error}</p>;
    if (view === "home") {
      if (!data) return <p className="mlo-note" role="status">{F.loading}</p>;
      const j = data.job;
      return (
        <>
          <section className="cc-flt__ctx" aria-labelledby="cc-flt-job" data-job={j.main.key}>
            <p className="cc-flt__who">{F.onPage(j.where)}</p>
            <h3 id="cc-flt-job" className="cc-flt__t">{j.main.title}</h3>
            <p className="cc-flt__note">{j.main.note}</p>
            <div className="mlo-actions cc-flt__btns">{act(j.main)}</div>
            {j.also.length ? (
              <div className="cc-flt__also">
                <p className="cc-flt__who">{F.also}</p>
                <ul>
                  {j.also.map((s) => (
                    <li key={s.key}><span>{s.title}</span>{act(s, false)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          <div className="cc-flt__tiles">
            {(["brainstorm", "help", "import", "business"] as const).map((k) => (
              <button key={k} type="button" className="cc-flt__tile" onClick={() => go(k)}>
                <strong>{F.tiles[k].title}</strong>
                <span>{F.tiles[k].note}</span>
              </button>
            ))}
          </div>
          <p className="cc-flt__drafts"><Link href="/mlo/concierge" onClick={onClose}>{F.drafts(data.drafts)}</Link> <span className="mlo-note">{F.draftsNote}</span></p>
        </>
      );
    }
    if (view === "batch" && batch) {
      const r = batch.result;
      if (!r) return <>{back}<p className="mlo-note" role="status">{F.batch.working}</p></>;
      if (!r.ok) return <>{back}<p className="mlo-flash mlo-flash--err" role="alert">{r.error}</p></>;
      const skips = (Object.entries(r.skipped) as [keyof typeof F.batch.reasons, number][]).filter(([, n]) => n > 0);
      const skippedN = skips.reduce((n, [, x]) => n + x, 0);
      const writer: AgentKey = r.member;
      return (
        <>
          {back}
          <ol className="cc-flt__steps" role="status">
            <li><span className="cc-flt__dot is-done" aria-hidden="true">✓</span><div><p className="cc-flt__who">{AGENTS[writer].name}</p><p>{r.made ? F.batch.wrote(r.made) : F.batch.wroteNone}</p></div></li>
            <li><span className="cc-flt__dot is-done" aria-hidden="true">✓</span><div><p className="cc-flt__who">{AGENTS.compliance.name}</p><p>{F.batch.checked}</p></div></li>
            <li><span className="cc-flt__dot" aria-hidden="true">3</span><div><p className="cc-flt__who">{F.batch.youLabel}</p><p>{F.batch.you(r.texts, r.emails)}</p></div></li>
          </ol>
          {batch.topic === "agents" ? <p className="cc-flt__held">{F.batch.agents}</p> : null}
          {skippedN ? (
            <div className="cc-flt__skips">
              <p>{F.batch.skipped(skippedN)}</p>
              <ul>{skips.map(([k, n]) => <li key={k}>{F.batch.reasons[k](n)}</li>)}</ul>
            </div>
          ) : null}
          {r.over ? <p className="mlo-note">{F.batch.over(r.over)}</p> : null}
          {r.made ? (r.assistant ? <p className="mlo-note">{F.batch.reviewAssistant}</p> : <div className="mlo-actions">{linkOut("/mlo/concierge#drafts", F.batch.review, true)}</div>) : null}
        </>
      );
    }
    if (view === "brainstorm") {
      const addable = ideas?.ideas.filter((i) => i.addable && !added.has(i.key)).map((i) => i.key) ?? [];
      return (
        <>
          {back}
          <form
            className="cc-flt__goal"
            onSubmit={(e) => {
              e.preventDefault();
              think(goal);
            }}
          >
            <label className="mlo-field">
              <span>{F.brainstorm.goalLabel}</span>
              <input className="mlo-input" value={goal} maxLength={160} onChange={(e) => setGoal(e.target.value)} />
            </label>
            <p className="mlo-note">{F.brainstorm.goalNote}</p>
            <div className="mlo-actions"><button type="submit" className="mlo-btn mlo-btn--ghost" disabled={pending}>{pending && !ideas ? F.brainstorm.working : F.brainstorm.go}</button></div>
          </form>
          {error ? <p className="mlo-flash mlo-flash--err" role="alert">{error}</p> : null}
          {!ideas ? <p className="mlo-note" role="status">{F.brainstorm.working}</p> : (
            <>
              {ideas.note ? <p className="mlo-note">{ideas.note}</p> : null}
              <ol className="cc-flt__ideas" aria-label={F.tiles.brainstorm.title}>
                {ideas.ideas.map((i) => (
                  <li key={i.key} className="cc-flt__idea" data-agent={i.agent}>
                    <Mark who={i.agent} />
                    <div>
                      <p className="cc-flt__who">{i.name}</p>
                      <p className="cc-flt__it">{i.title}</p>
                      <p className="cc-flt__note">{i.why}</p>
                      <div className="mlo-actions cc-flt__btns">
                        {i.addable ? (
                          <button type="button" className="mlo-btn mlo-btn--ghost" disabled={pending || added.has(i.key)} onClick={() => addKeys([i.key])} aria-label={`${F.brainstorm.add}: ${i.title}`}>{added.has(i.key) ? F.brainstorm.added : F.brainstorm.add}</button>
                        ) : <span className="cc-flt__held">{F.brainstorm.reminder}</span>}
                        <Link href={i.href} className="cc-flt__open" onClick={onClose} aria-label={`${F.brainstorm.open}: ${i.title}`}>{F.brainstorm.open}</Link>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mlo-actions"><button type="button" className="mlo-btn" disabled={pending || !addable.length} onClick={() => addKeys(addable)}>{F.brainstorm.addAll}</button></div>
              {addMsg ? <p className="mlo-note" role="status">{addMsg}</p> : null}
            </>
          )}
        </>
      );
    }
    if (view === "help") {
      return (
        <>
          {back}
          <section className="cc-flt__ctx">
            <h3 className="cc-flt__t">{F.help.title}</h3>
            <p className="cc-flt__note">{F.help.note}</p>
            <div className="mlo-actions cc-flt__btns"><button type="button" className="mlo-btn" onClick={startPoint}>{F.help.point}</button></div>
            {noHelp ? <p className="mlo-note" role="status">{F.help.noHelp}</p> : null}
          </section>
          <p className="cc-flt__who">{F.help.asked}</p>
          <ul className="cc-flt__qs">
            {(data?.questions ?? []).map((q) => (
              <li key={q}><button type="button" className="cc-flt__q" disabled={pending} onClick={() => ask(q)}>{q}</button></li>
            ))}
          </ul>
        </>
      );
    }
    if (view === "import") {
      return (
        <>
          {back}
          <ol className="cc-flt__steps">
            {F.import.steps.map((s, i) => (
              <li key={s.title}><span className="cc-flt__dot" aria-hidden="true">{i + 1}</span><div><p className="cc-flt__it">{s.title}</p><p className="cc-flt__note">{s.note}</p></div></li>
            ))}
          </ol>
          <div className="mlo-actions">{linkOut("/mlo/contacts/import", F.import.start, true)}{linkOut("/mlo/contacts/import/history", F.import.history)}</div>
        </>
      );
    }
    if (view === "business") {
      return (
        <>
          {back}
          <p className="cc-flt__who">{F.business.lead}</p>
          {error ? <p className="mlo-flash mlo-flash--err" role="alert">{error}</p> : null}
          {!drum ? <p className="mlo-note" role="status">{F.loading}</p> : drum.length === 0 ? <p className="mlo-note">{F.business.empty}</p> : (
            <ul className="cc-flt__ideas">
              {drum.map((d) => (
                <li key={d.key} className="cc-flt__idea" data-item={d.key}>
                  <span className="cc-flt__mark cc-flt__mark--n" aria-hidden="true">{d.count > 999 ? "999+" : d.count}</span>
                  <div>
                    <p className="cc-flt__who">{AGENTS[d.member].name}</p>
                    <p className="cc-flt__it">{d.title}</p>
                    <p className="cc-flt__note">{d.note}</p>
                    <div className="mlo-actions cc-flt__btns">{d.actions.map(drumAct)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      );
    }
    // The ask.
    return (
      <>
        {back}
        {error ? <p className="mlo-flash mlo-flash--err" role="alert">{error}</p> : null}
        {!answer ? <p className="mlo-note" role="status">{pending ? F.working : ""}</p> : (
          <article className="cc-flt__answer" data-by={answer.by} aria-live="polite">
            <section className="cc-flt__ctx">
              <p className="cc-flt__who">{F.ask.you}</p>
              <p className="cc-flt__t">{answer.question}</p>
            </section>
            {answer.handoff ? (
              <div className="cc-flt__hand">
                <Mark who={answer.handoff.member} />
                <div>
                  <p className="cc-flt__who">{answer.handoff.member === "concierge" ? F.ask.self : F.ask.handed(answer.handoff.name)}</p>
                  {answer.lines.map((l, i) => <p key={i}>{l}</p>)}
                  {/* D100: one button, to the exact place, saying where it goes. */}
                  <div className="mlo-actions cc-flt__btns">{linkOut(answer.handoff.href, answer.handoff.cta, true)}</div>
                </div>
              </div>
            ) : (
              <>
                {answer.lines.map((l, i) => <p key={i}>{l}</p>)}
                {/* D100: not sure where it lives: the closest places, each a button, instead of a guess. */}
                {answer.options?.length ? (
                  <div className="mlo-actions cc-flt__btns" aria-label={F.ask.options}>
                    {answer.options.map((o) => <span key={o.href}>{linkOut(o.href, o.label)}</span>)}
                  </div>
                ) : null}
              </>
            )}
            <p className="mlo-note">{answer.by === "ai" ? F.ask.byAi : answer.by === "guide" ? F.ask.byGuide : answer.by === "fact" ? F.ask.byFact : answer.by === "offline" ? F.ask.byOffline : ""} {F.ask.nothingSent}</p>
            {/* D100: "Not quite right": the masked question, the page and where it went, for the owner to tune the guide. */}
            {answer.by !== "refused" ? (
              <div className="cc-flt__miss">
                {miss === "sent" ? <p className="mlo-note" role="status">{F.ask.sentMiss}</p> : (
                  <button type="button" className="mlo-btn mlo-btn--ghost" disabled={miss === "sending"} onClick={() => {
                    setMiss("sending");
                    notRightAction(answer.question, path, answer.dest, answer.by).catch(() => ({ ok: false })).then(() => setMiss("sent"));
                  }}>{F.ask.notRight}</button>
                )}
              </div>
            ) : null}
          </article>
        )}
      </>
    );
  };

  const tipInfo = tip ? HELP_TIPS[tip.key] : null;
  return (
    <>
      <dialog
        ref={dlg}
        className="cc-flt cc-dsheet"
        aria-labelledby="cc-flt-title"
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClick={(e) => e.target === e.currentTarget && onClose()}
        onKeyDown={onKeyDown}
      >
        <div className="cc-flt__in">
          <header className="cc-flt__head">
            <span className="cc-orb" aria-hidden="true" />
            <div>
              <h2 id="cc-flt-title" tabIndex={-1} ref={head}>{F.title}</h2>
              <p className="cc-flt__sub">{sub}</p>
            </div>
            <button type="button" className="cc-flt__x" aria-label={F.close} onClick={onClose}>×</button>
          </header>
          <div className="cc-flt__body" ref={body}>{content()}</div>
          <footer className="cc-flt__foot">
            <form
              className="cc-flt__ask"
              onSubmit={(e) => {
                e.preventDefault();
                ask(text);
              }}
            >
              <input className="mlo-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={F.ask.placeholder} aria-label={F.ask.label} aria-describedby="cc-flt-ai" maxLength={500} autoComplete="off" />
              {data?.mic ? (
                <button type="button" className="cc-flt__ib" aria-label={mic.state === "listening" ? F.ask.stopTalk(mic.seconds) : F.ask.talk} aria-pressed={mic.state === "listening"} disabled={mic.state === "working"} onClick={() => (mic.state === "listening" ? void mic.stop() : void mic.start())}>
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              ) : null}
              <button type="submit" className="cc-flt__ib cc-flt__ib--go" aria-label={F.ask.send} disabled={pending || text.trim().length < 2}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </form>
            {micErr ? <p className="mlo-note" role="status">{micErr}</p> : mic.state === "working" ? <p className="mlo-note" role="status">{F.ask.hearing}</p> : null}
            <p className="cc-flt__ai" id="cc-flt-ai">{F.disclosure}</p>
          </footer>
        </div>
      </dialog>
      {pointing
        ? createPortal(
            <div className="cc-dsheet cc-point-ui">
              <div className="cc-point-shade" aria-hidden="true" />
              <div className="cc-pointbar" role="status">
                <span>{F.help.pointBar}</span>
                <button type="button" onClick={stopPoint}>{F.help.pointDone}</button>
              </div>
              {tipInfo && tip ? (
                <div className="cc-pointtip" role="note" aria-live="polite" style={{ left: Math.max(16, Math.min(window.innerWidth - 336, tip.x)), top: Math.min(window.innerHeight - 180, tip.y + 8) }}>
                  <strong>{tipInfo.title}</strong>
                  <span>{tipInfo.text}</span>
                  <button type="button" onClick={() => setTip(null)}>{F.help.tipClose}</button>
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
