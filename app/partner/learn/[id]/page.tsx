import type { Metadata } from "next";
import Link from "next/link";
import { lessonById, PP_LEARN as L } from "@/lib/content/partner-learn";
import { MAX_MESSAGE } from "@/lib/partners/messages";
import PortalShell from "../../PortalShell";
import NotAvailable from "../../NotAvailable";
import { requirePortal } from "../../session";
import { askLessonAction } from "../actions";
import "../learn.css";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: lessonById(id)?.title ?? L.title };
}

/** /partner/learn/<id> — D112: one lesson, a line for buyers, and "Ask <first>" (to Messages, the General thread). */
export default async function LessonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const [{ id }, { ok, err }] = await Promise.all([params, searchParams]);
  const x = lessonById(id);
  if (!x) {
    return (
      <PortalShell ws={v} active="more">
        <h1>{L.title}</h1>
        <p className="pp-note">{L.noLesson}</p>
        <Link className="pp-back" href="/partner/learn">{L.back}</Link>
      </PortalShell>
    );
  }
  return (
    <PortalShell ws={v} active="more">
      <Link className="pp-back" href="/partner/learn#lessons">← {L.back}</Link>
      <h1>{x.title}</h1>
      <p className="pp-lede">{x.summary} · {L.minutes(x.minutes)}</p>
      <div className="pp-lesson-body">
        {x.sections.map((s) => (
          <section key={s.heading} aria-label={s.heading}>
            <h2>{s.heading}</h2>
            <p>{s.body}</p>
          </section>
        ))}
      </div>
      <section className="pp-card pp-tell" aria-labelledby="pp-tell-h">
        <h2 id="pp-tell-h">{L.tellBuyersHeading}</h2>
        <p>{x.tellBuyers}</p>
        <p className="pp-note">{L.general}</p>
      </section>
      <section id="ask" className="pp-card" aria-labelledby="pp-ask-h">
        <h2 id="pp-ask-h">{L.askHeading(ws.loFirst)}</h2>
        {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{ok.slice(0, 200)}</div> : null}
        {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
        <p className="pp-note">{L.askNote(ws.loFirst)}</p>
        <p className="pp-note">{L.askIdeasHeading}</p>
        <ul className="pp-askideas">
          {x.askIdeas.map((q) => <li key={q}>{q}</li>)}
        </ul>
        <form action={askLessonAction.bind(null, x.id)} className="pp-ask">
          <label className="mlo-field"><span>{L.askLabel}</span><textarea name="question" required maxLength={MAX_MESSAGE - 120} rows={3} className="mlo-textarea" /></label>
          <div className="mlo-actions"><button type="submit" className="mlo-btn">{L.askGo}</button></div>
        </form>
      </section>
    </PortalShell>
  );
}
