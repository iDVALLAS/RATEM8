"use client";

import { useRef, useState } from "react";

type Copy = { disclosure: string; start: string; box: string; ask: string; thinking: string; suggest: string; you: string; m8: string; error: string };
type Turn = { role: "user" | "assistant"; content: string };

/**
 * D108: "Ask M8 about financing in general". The AI disclosure comes first and must be accepted before the box
 * shows (nothing is asked of the model before that). The conversation lives in this tab only; nothing is saved.
 */
export default function AgentM8({ copy, questions }: { copy: Copy; questions: string[] }) {
  const [started, setStarted] = useState(false);
  const [log, setLog] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    setErr(null);
    setBusy(true);
    let next: Turn[] = [...log, { role: "user" as const, content: text }];
    // The newest 19 turns, starting with a question.
    while (next.length > 19 || next[0]?.role === "assistant") next = next.slice(1);
    setLog(next);
    if (box.current) box.current.value = "";
    try {
      const res = await fetch("/api/partner/m8", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; reply?: string; error?: string } | null;
      if (!res.ok || !j?.ok || !j.reply) {
        setErr(j?.error ?? copy.error);
        setLog(log);
      } else setLog([...next, { role: "assistant", content: j.reply }]);
    } catch {
      setErr(copy.error);
      setLog(log);
    } finally {
      setBusy(false);
    }
  }

  if (!started) {
    return (
      <div className="pp-ai">
        <p className="pp-ai__disclose" role="note">{copy.disclosure}</p>
        <div className="mlo-actions"><button type="button" className="mlo-btn" onClick={() => setStarted(true)}>{copy.start}</button></div>
      </div>
    );
  }
  return (
    <div className="pp-ai">
      <p className="pp-ai__disclose" role="note">{copy.disclosure}</p>
      {log.length ? (
        <ol className="pp-ai__log" aria-live="polite">
          {log.map((t, i) => (
            <li key={i} className={`pp-msg${t.role === "user" ? " pp-msg--mine" : ""}`}>
              <span className="pp-msg__who">{t.role === "user" ? copy.you : copy.m8}</span>
              <p className="pp-msg__body">{t.content}</p>
            </li>
          ))}
        </ol>
      ) : (
        <div>
          <p className="pp-note">{copy.suggest}</p>
          <div className="pp-ai__chips">
            {questions.map((q) => (
              <button key={q} type="button" className="mlo-btn mlo-btn--ghost" onClick={() => void ask(q)} disabled={busy}>{q}</button>
            ))}
          </div>
        </div>
      )}
      {busy ? <p className="pp-note" role="status">{copy.thinking}</p> : null}
      {err ? <p className="mlo-flash mlo-flash--err" role="alert">{err}</p> : null}
      <form
        className="pp-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(box.current?.value ?? "");
        }}
      >
        <label className="mlo-field"><span>{copy.box}</span><textarea ref={box} name="q" required maxLength={1500} rows={3} className="mlo-textarea" /></label>
        <div className="mlo-actions"><button type="submit" className="mlo-btn" disabled={busy}>{copy.ask}</button></div>
      </form>
    </div>
  );
}
