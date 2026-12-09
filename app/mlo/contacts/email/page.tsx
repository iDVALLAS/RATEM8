import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import PageHead from "@/app/mlo/PageHead";
import { requireViewer } from "@/lib/mlo/page-auth";
import { checkScope } from "@/lib/contacts/scope";
import { DAILY_LIST_EMAILS, LIST_TOPICS, listEmailStore, MAX_LIST_EMAIL, progressOf, whoGetsIt } from "@/lib/contacts/list-email";
import { listEmailCopy as L } from "@/lib/content/list-email";
import { TOPIC_LABELS } from "@/lib/content/write-with-m8";
import { checkListEmailAction, sendListEmailNowAction, stopListEmailAction, writeListEmailAction } from "./actions";
import ListEmail from "./ListEmail";
import "../../mlo.css";

export const dynamic = "force-dynamic";
/** The hold's background send runs for up to 45 seconds after the answer. */
export const maxDuration = 60;
export const metadata: Metadata = { title: "Email a list", robots: { index: false, follow: false } };

/**
 * /mlo/contacts/email — "Email" on a list or on the people picked (D121). Who gets it (the gate per person), the one
 * email (typed or drafted by M8), the preview and hold, and the loan officer's list emails with their progress.
 */
export default async function ListEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  const scope = checkScope(sp);
  const label = (sp.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const who = me && scope ? await whoGetsIt(me, scope) : null;
  const jobs = me ? await listEmailStore().forUser(me.id, 5).catch(() => []) : [];
  const fromList = scope.startsWith("scope=list");
  const seeHref = fromList ? `/mlo/contacts?${scope.replace(/^scope=list&?/, "")}` : "/mlo/contacts";
  const topics = who ? (who.audience === "agent" ? LIST_TOPICS.agent : who.audience === "client" ? LIST_TOPICS.client : [...LIST_TOPICS.client, ...LIST_TOPICS.agent]) : [];
  const leftOut = who ? who.total - who.can.length : 0;
  const assistant = me?.role === "assistant";

  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead
          eyebrow={<><Link href={seeHref}>← Contacts</Link>{who ? ` · ${fromList ? L.eyebrowList : L.eyebrowPicked}` : ""}</>}
          title={who ? `${L.title(who.total)}${label ? `: ${label}` : ""}` : L.titleNone}
          sub={who ? L.lead : undefined}
        />
        {!me ? (
          <section className="mlo-section"><p className="mlo-note"><Link href="/sign-in">Sign in with your email</Link> first.</p></section>
        ) : !who ? (
          <section className="mlo-section"><p className="mlo-note">{L.none} <Link href="/mlo/contacts">Contacts</Link></p></section>
        ) : who.tooMany ? (
          <section className="mlo-section"><p className="mlo-note">{L.tooMany(MAX_LIST_EMAIL)} <Link href={seeHref}>Back to the list</Link></p></section>
        ) : (
          <>
            <section className="mlo-section" id="who">
              <h2>{L.who.heading}</h2>
              <p><strong>{L.who.line(who.can.length, who.total)}</strong></p>
              {!who.can.length ? <p className="mlo-note">{L.who.noneCan}</p> : null}
              {who.can.length > DAILY_LIST_EMAILS ? <p className="mlo-note">{L.who.cap(DAILY_LIST_EMAILS)}</p> : null}
              {!who.emailReady.ready ? (
                <p className="mlo-note">
                  {who.emailReady.reconnect ? L.jobs.reconnect : "Email isn't connected yet."} <Link href="/mlo/email">Open Email</Link>
                </p>
              ) : null}
              {leftOut ? (
                <details className="mlo-details">
                  <summary>{L.who.why} · {L.who.leftOut(leftOut)}</summary>
                  <ul className="mlo-list">
                    {who.left.map((r) => (
                      <li key={r.reason}>{r.reason}: {r.n.toLocaleString("en-US")}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
            {assistant ? <section className="mlo-section"><p className="mlo-note">{L.assistant}</p></section> : null}
            <ListEmail
              topics={topics.map((t) => ({ id: t, label: TOPIC_LABELS[t] }))}
              write={writeListEmailAction.bind(null, scope)}
              check={checkListEmailAction.bind(null, scope)}
              send={sendListEmailNowAction.bind(null, scope, label)}
              canSend={!assistant && who.can.length > 0 && who.emailReady.ready}
              count={who.can.length}
            />
          </>
        )}
        {jobs.length ? (
          <section className="mlo-section" id="jobs">
            <h2>{L.jobs.heading}</h2>
            <ul className="cc-lme__jobs">
              {jobs.map((j) => {
                const p = progressOf(j);
                const waiting = j.status === "sending" && !!j.nextAt && j.nextAt > new Date().toISOString();
                return (
                  <li key={j.id} className="cc-lme__job">
                    <p><strong>{j.subject}</strong> <span className="mlo-note">· {j.label} · {new Date(j.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></p>
                    <p className="mlo-note">
                      {L.jobs.status[waiting ? "waiting" : j.status]} · {L.jobs.progress(p.sent, p.total)}{p.skip ? ` · ${L.jobs.skipped(p.skip)}` : ""}
                    </p>
                    {j.note ? <p className="mlo-note">{j.note}</p> : null}
                    {p.reasons.length ? (
                      <details className="mlo-details">
                        <summary>{L.jobs.skippedWhy}</summary>
                        <ul className="mlo-list">{p.reasons.map((r) => <li key={r.reason}>{r.reason}: {r.n}</li>)}</ul>
                      </details>
                    ) : null}
                    {j.status === "sending" ? (
                      <form action={stopListEmailAction.bind(null, j.id)} className="mlo-actions">
                        <button type="submit" className="mlo-btn mlo-btn--ghost">{L.jobs.stop}</button>
                        <Link href={`/mlo/contacts/email${scope ? `?${scope}` : ""}#jobs`} className="mlo-btn mlo-btn--ghost">{L.jobs.refresh}</Link>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </PageShell>
  );
}
