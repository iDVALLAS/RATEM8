import type { Metadata } from "next";
import Link from "next/link";
import { LESSONS, PP_LEARN as L } from "@/lib/content/partner-learn";
import { sharedNotesFor } from "@/lib/partners/notes";
import type { MarketNote } from "@/lib/partners/store";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";
import "./learn.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: L.title };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

function Note({ n, lo, h }: { n: MarketNote; lo: string; h: "h3" | "p" }) {
  const T = h;
  return (
    <article className="pp-mnote" data-note={n.id}>
      <T className="pp-mnote__title">{n.title}</T>
      <p className="pp-mnote__meta">{L.noteFrom(lo, day(n.sharedAt ?? n.updatedAt))} · {n.area}</p>
      <p className="pp-mnote__body">{n.body}</p>
    </article>
  );
}

/**
 * /partner/learn — D112: the loan officer's monthly market note (once shared) and short lessons on how financing works.
 * General education for every agent alike: no rates, nothing tied to sending anyone business.
 */
export default async function LearnPage() {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const notes = await sharedNotesFor(ws);
  const [latest, ...earlier] = notes;
  return (
    <PortalShell ws={v} active="more">
      <h1>{L.title}</h1>
      <p className="pp-lede">{L.lede(ws.loFirst)}</p>
      <section id="note" className="pp-card" aria-labelledby="pp-note-h">
        <h2 id="pp-note-h">{L.noteHeading(ws.loFirst)}</h2>
        {latest ? <Note n={latest} lo={ws.loFirst} h="h3" /> : <p className="pp-note">{L.noteNone(ws.loFirst)}</p>}
        {earlier.length ? (
          <details className="pp-mnote-earlier">
            <summary>{L.earlier}</summary>
            {earlier.map((n) => <Note key={n.id} n={n} lo={ws.loFirst} h="p" />)}
          </details>
        ) : null}
      </section>
      <section id="lessons" className="pp-card pp-lessons-card" aria-labelledby="pp-lessons-h">
        <h2 id="pp-lessons-h">{L.lessonsHeading}</h2>
        <p className="pp-note">{L.general}</p>
        <ul className="pp-lessons">
          {LESSONS.map((x) => (
            <li key={x.id} className="pp-lesson" data-lesson={x.id}>
              <div className="pp-lesson__main">
                <span className="pp-lesson__name">{x.title}</span>
                <span className="pp-lesson__what">{x.summary}</span>
                <span className="pp-lesson__meta">{L.minutes(x.minutes)}</span>
              </div>
              <Link className="pp-lesson__go" href={`/partner/learn/${x.id}`} aria-label={`${L.open}: ${x.title}`}>{L.open}</Link>
            </li>
          ))}
        </ul>
      </section>
    </PortalShell>
  );
}
