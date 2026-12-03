import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { HOLD_COPY } from "@/lib/content/hold";
import { PP_NOTES as N } from "@/lib/content/partner-learn";
import { marketNoteIssue, monthName, notesFor, NOTE_LIMITS } from "@/lib/partners/notes";
import type { MarketNote } from "@/lib/partners/store";
import PageHead from "../../PageHead";
import { FlashBox } from "../../MloChrome";
import PreviewSheet from "../../hold/PreviewSheet";
import { ActionForm, ConfirmHold } from "../../hold/ActionPreview";
import { draftNoteAction, saveNoteAction, shareNoteAction, shareNoteNowAction, withdrawNoteAction, withdrawNoteNowAction } from "./actions";
import "../../mlo.css";
import "../partners.css";
import "@/app/partner/learn/learn.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: N.title, robots: { index: false, follow: false } };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

function NoteCard({ n }: { n: Pick<MarketNote, "title" | "area" | "body"> }) {
  return (
    <article className="cc-note-preview pp-mnote">
      <p className="pp-mnote__title">{n.title}</p>
      <p className="pp-mnote__meta">{n.area}</p>
      <p className="pp-mnote__body">{n.body}</p>
    </article>
  );
}

/**
 * /mlo/partners/notes — D112: this month's market note for the agents in your portal. Write it or let M8 draft it
 * from your notes (AI disclosure first); Save reaches nobody; Share (preview + hold) shows it on each active agent's
 * Learn page and sends one email a month. Assistants read it only.
 */
export default async function NotesPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  const data = me ? await notesFor(me) : null;
  const x = data?.current ?? null;
  const canWrite = !!data?.canWrite;
  const issue = x ? marketNoteIssue(x) : null;
  const editable = canWrite && x?.status !== "shared";
  const hk = `pp-note:${x?.id ?? "new"}`;
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead
          eyebrow={<Link href="/mlo/partners">{N.back}</Link>}
          title={N.title}
          sub={N.sub}
          how={
            <ul className="cc-note-rules">
              {N.how.map((l) => <li key={l}>{l}</li>)}
            </ul>
          }
        />
        <FlashBox flash={decodeFlash(f)} />

        <section className="mlo-section" id="note" aria-labelledby="pn-note-h">
          <h2 id="pn-note-h">{N.monthHeading(monthName(data?.month ?? ""))}</h2>
          {x ? (
            <>
              <p className="mlo-note" data-status={x.status}>{x.status === "shared" && x.sharedAt ? N.sharedOn(day(x.sharedAt), x.emailed, x.held) : N.status[x.status]}</p>
              <NoteCard n={x} />
              {x.status !== "shared" && issue ? <p className="mlo-flash mlo-flash--err" role="status">{issue.error}</p> : null}
            </>
          ) : (
            <p className="mlo-note">{N.none}</p>
          )}
          {!canWrite ? <p className="mlo-note">{N.assistant}</p> : null}
          {canWrite && x ? (
            <div className="mlo-actions">
              {x.status !== "shared" && !issue && data!.activeAgents ? (
                <PreviewSheet title={N.shareSheet} label={`${N.share}: opens a preview`} trigger={<span>{N.share}</span>} triggerClassName="mlo-btn cc-pv-btn" dataKey={hk}>
                  <ActionForm hk={hk} kind="send" action={shareNoteNowAction} fallback={shareNoteAction} label={N.share}>
                    <NoteCard n={x} />
                    <p className="mlo-note">{x.sharedAt ? N.shareAgain : N.shareNote(data!.activeAgents)}</p>
                  </ActionForm>
                </PreviewSheet>
              ) : null}
              {x.status === "shared" ? (
                <ConfirmHold title={N.withdraw} label={`${N.withdraw}: opens a preview`} trigger={<span>{N.withdraw}</span>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" hk={`${hk}:down`} action={withdrawNoteNowAction} fallback={withdrawNoteAction} holdLabel={HOLD_COPY.label.remove} undoable>
                  <p>{N.withdrawWhy}</p>
                </ConfirmHold>
              ) : null}
            </div>
          ) : null}
          {canWrite && x && x.status !== "shared" && !data!.activeAgents ? <p className="mlo-note">{N.noAgents} <Link href="/mlo/partners#invite">{N.invite}</Link></p> : null}
        </section>

        {editable ? (
          <section className="mlo-section" id="write" aria-labelledby="pn-write-h">
            <h2 id="pn-write-h">{N.writeHeading(!!x)}</h2>
            <form action={saveNoteAction} className="cc-note-form">
              <div className="cc-note-row">
                <label className="mlo-field"><span>{N.fArea}</span><input name="area" required maxLength={NOTE_LIMITS.area} defaultValue={x?.area ?? ""} aria-describedby="pn-area-n" /></label>
                <label className="mlo-field"><span>{N.fTitle}</span><input name="title" required maxLength={NOTE_LIMITS.title} defaultValue={x?.title ?? ""} /></label>
              </div>
              <p className="mlo-note" id="pn-area-n">{N.fAreaHint}</p>
              <label className="mlo-field"><span>{N.fBody}</span><textarea name="body" required minLength={NOTE_LIMITS.bodyMin} maxLength={NOTE_LIMITS.body} defaultValue={x?.body ?? ""} aria-describedby="pn-body-n" /></label>
              <p className="mlo-note" id="pn-body-n">{N.fBodyHint}</p>
              <div className="mlo-actions"><button type="submit" className="mlo-btn">{N.save}</button></div>
            </form>
          </section>
        ) : null}

        {editable ? (
          <section className="mlo-section" id="draft" aria-labelledby="pn-draft-h">
            <h2 id="pn-draft-h">{N.draftHeading}</h2>
            <p className="mlo-note" data-ai-disclosure>{N.disclosure}</p>
            <form action={draftNoteAction} className="cc-note-form">
              <label className="mlo-field"><span>{N.fArea}</span><input name="area" required maxLength={NOTE_LIMITS.area} defaultValue={x?.area ?? ""} /></label>
              <label className="mlo-field"><span>{N.fNotes}</span><textarea name="notes" required minLength={NOTE_LIMITS.notesMin} maxLength={NOTE_LIMITS.notes} aria-describedby="pn-notes-n" /></label>
              <p className="mlo-note" id="pn-notes-n">{N.fNotesHint}</p>
              <div className="mlo-actions"><button type="submit" className="mlo-btn mlo-btn--ghost">{N.draftGo}</button></div>
            </form>
          </section>
        ) : null}

        <section className="mlo-section" id="rules" aria-labelledby="pn-rules-h">
          <h2 id="pn-rules-h">{N.rulesHeading}</h2>
          <ul className="cc-note-rules">
            {N.rules.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </section>

        {data?.earlier.length ? (
          <section className="mlo-section" id="earlier" aria-labelledby="pn-earlier-h">
            <h2 id="pn-earlier-h">{N.earlierHeading}</h2>
            {data.earlier.map((n) => (
              <div key={n.id}>
                <p className="mlo-note">{monthName(n.month)} · {N.status[n.status] ?? n.status}</p>
                <NoteCard n={n} />
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </PageShell>
  );
}
