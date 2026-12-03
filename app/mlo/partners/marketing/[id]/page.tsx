import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import { dollars, pieceForLo, pieceText, planIssue } from "@/lib/partners/comarketing";
import { splitOf, PLAN_LIMITS } from "@/lib/partners/respa";
import { expenseStore } from "@/lib/expenses/store";
import PageHead from "../../../PageHead";
import { FlashBox } from "../../../MloChrome";
import PreviewSheet from "../../../hold/PreviewSheet";
import { ActionForm, ConfirmHold } from "../../../hold/ActionPreview";
import { PieceCard, PlanLog, PlanTerms } from "@/app/partner/marketing/PieceView";
import { cancelPieceAction, cancelPieceNowAction, finishPieceAction, proposePieceAction, proposePieceNowAction, savePieceAction, settlePieceAction } from "../actions";
import "../../../mlo.css";
import "../../partners.css";
import "@/app/partner/marketing/marketing.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: M.title, robots: { index: false, follow: false } };

const ID = /^[\w-]{1,80}$/;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
const money = (cents: number) => (cents ? (cents / 100).toFixed(cents % 100 ? 2 : 0) : "");

/**
 * /mlo/partners/marketing/<id> — D111: one co-marketing plan, in your own book only (an assistant reads it, never
 * changes it). Edit the piece, its costs and the fair share (Save is one tap and reaches nobody), see each side's
 * share and whether it's ready, then preview and hold to send it to the agent to agree. Once they agree: your share
 * is a draft in Expenses, the piece with both sign-offs, and the agreement record.
 */
export default async function PlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const [{ id }, { f }] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const me = v.user;
  const x = me && ID.test(id) ? await pieceForLo(me, id) : null;
  if (!me || !x) notFound();
  const pc = x.piece;
  const s = splitOf(pc);
  const text = await pieceText(pc, x.lo, x.partner);
  const issue = planIssue(pc);
  const editable = x.mayAct && pc.status !== "cancelled" && pc.status !== "done";
  const canPropose = x.mayAct && (pc.status === "draft" || pc.status === "declined") && x.partner.status === "active";
  const expense = pc.expenseId ? await expenseStore().get(pc.ownerUserId, pc.expenseId) : null;
  const hk = `pp-cm:${pc.id}`;
  const rows = [...pc.lines, ...Array.from({ length: Math.max(0, Math.min(PLAN_LIMITS.lines, pc.lines.length + 2) - pc.lines.length) }, () => null)];
  const partnerHref = `/mlo/partners/${encodeURIComponent(x.partner.id)}#marketing`;
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead eyebrow={<Link href={partnerHref}>{M.back(x.agentName)}</Link>} title={pc.title} sub={M.with(x.agentName)} />
        <FlashBox flash={decodeFlash(f)} />
        <p className="mlo-note">{M.rule}</p>

        <section className="mlo-section" id="status" aria-labelledby="cm-st-h">
          <h2 id="cm-st-h" data-status={pc.status}>{M.status[pc.status]}</h2>
          <PlanTerms piece={pc} side="lo" />
          {pc.status === "draft" || pc.status === "declined" ? <p className={`pp-cm-status ${issue ? "mlo-flash mlo-flash--err" : "mlo-note"}`} role="status">{issue ? M.issue(issue) : M.ready}</p> : null}
          {!x.mayAct ? <p className="mlo-note">{M.assistant}</p> : null}
          <div className="mlo-actions">
            {canPropose && !issue ? (
              <PreviewSheet title={M.proposeSheet} label={`${M.propose(x.agentFirst)}: opens a preview`} trigger={<span>{M.propose(x.agentFirst)}</span>} triggerClassName="mlo-btn cc-pv-btn" dataKey={hk}>
                <ActionForm hk={hk} kind="send" action={proposePieceNowAction.bind(null, pc.id)} fallback={proposePieceAction.bind(null, pc.id)} label={M.propose(x.agentFirst)}>
                  <PlanTerms piece={pc} side="lo" />
                  <PieceCard title={pc.title} words={text.words} loSignoff={text.loSignoff} agentSignoff={text.agentSignoff} />
                  <p className="mlo-note">{M.proposeNote(x.agentFirst)}</p>
                </ActionForm>
              </PreviewSheet>
            ) : null}
            {x.mayAct && pc.status === "agreed" ? (
              <form action={finishPieceAction.bind(null, pc.id)}><button type="submit" className="mlo-btn mlo-btn--ghost">{M.done}</button></form>
            ) : null}
            {x.mayAct && (pc.status === "agreed" || pc.status === "done") && pc.paidBy !== "each" && !pc.settledAt ? (
              <form action={settlePieceAction.bind(null, pc.id)}><button type="submit" className="mlo-btn mlo-btn--ghost">{pc.paidBy === "lo_first" ? M.settleAgent : M.settleMine}</button></form>
            ) : null}
            {x.mayAct && pc.status !== "cancelled" && pc.status !== "done" ? (
              <ConfirmHold title={M.cancel} label={`${M.cancel}: opens a preview`} trigger={<span>{M.cancel}</span>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" hk={`${hk}:cancel`} action={cancelPieceNowAction.bind(null, pc.id)} fallback={cancelPieceAction.bind(null, pc.id)}>
                <p>{M.cancelWhy}</p>
              </ConfirmHold>
            ) : null}
          </div>
          {(pc.status === "agreed" || pc.status === "done") && pc.paidBy !== "each" ? (
            <p className="mlo-note">{pc.settledAt ? M.settled(day(pc.settledAt)) : pc.paidBy === "lo_first" ? M.owes(x.agentName, dollars(s.agentCents)) : M.owesYou(x.agentName, dollars(s.loCents))}</p>
          ) : null}
        </section>

        {pc.status === "agreed" || pc.status === "done" ? (
          <section className="mlo-section" id="expense" aria-labelledby="cm-x-h">
            <h2 id="cm-x-h">{M.expense}</h2>
            <p>{expense ? M.expenseLine(dollars(expense.amountCents)) : M.expenseNone}</p>
            {expense ? <div className="mlo-actions"><Link className="mlo-btn mlo-btn--ghost" href="/mlo/expenses">{M.expenseOpen}</Link></div> : null}
          </section>
        ) : null}

        {editable ? (
          <section className="mlo-section" id="details" aria-labelledby="cm-d-h">
            <h2 id="cm-d-h">{M.detailsHeading}</h2>
            <form action={savePieceAction.bind(null, pc.id)} className="pp-cm-form">
              <label className="mlo-field"><span>{M.fTitle}</span><input name="title" required maxLength={PLAN_LIMITS.title} defaultValue={pc.title} /></label>
              <div className="pp-cm-row">
                <label className="mlo-field"><span>{M.fDate}</span><input name="date" type="date" defaultValue={pc.date ?? ""} /></label>
                <label className="mlo-field"><span>{M.fTime}</span><input name="time" maxLength={PLAN_LIMITS.time} defaultValue={pc.time ?? ""} /></label>
              </div>
              <label className="mlo-field"><span>{M.fPlace}</span><input name="place" maxLength={PLAN_LIMITS.place} defaultValue={pc.place ?? ""} aria-describedby="cm-place-n" /></label>
              <p className="mlo-note" id="cm-place-n">{M.fPlaceNote}</p>
              <label className="mlo-field"><span>{M.fAudience}</span><input name="audience" maxLength={PLAN_LIMITS.audience} defaultValue={pc.audience ?? ""} aria-describedby="cm-aud-n" /></label>
              <p className="mlo-note" id="cm-aud-n">{M.fAudienceNote}</p>

              <h3>{M.costsHeading}</h3>
              <p className="mlo-note">{M.costsNote} {M.agentOnlyNote}</p>
              {rows.map((l, i) => (
                <fieldset key={i} className="pp-cm-line">
                  <legend className="sr-only">{`${M.costsHeading} ${i + 1}`}</legend>
                  <label className="mlo-field"><span>{M.fLabel}</span><input name={`label${i}`} maxLength={60} defaultValue={l?.label ?? ""} /></label>
                  <label className="mlo-field"><span>{M.fAmount}</span><input name={`amount${i}`} inputMode="decimal" maxLength={10} defaultValue={l ? money(l.cents) : ""} /></label>
                  <label className="mlo-field">
                    <span>{M.fWhose}</span>
                    <select name={`whose${i}`} defaultValue={l?.whose ?? "shared"}>
                      {(["shared", "lo", "agent"] as const).map((w) => <option key={w} value={w}>{M.whose[w]}</option>)}
                    </select>
                  </label>
                </fieldset>
              ))}

              <h3>{M.splitHeading}</h3>
              <label className="mlo-field"><span>{M.fPct}</span><input name="loPct" inputMode="numeric" pattern="\d{1,3}" maxLength={3} required defaultValue={String(pc.loPct)} aria-describedby="cm-pct-n" /></label>
              <p className="mlo-note" id="cm-pct-n">{M.fPctNote}</p>
              <label className="mlo-field"><span>{M.fBasis}</span><input name="basis" maxLength={PLAN_LIMITS.basis} defaultValue={pc.basis ?? ""} aria-describedby="cm-basis-n" /></label>
              <p className="mlo-note" id="cm-basis-n">{M.fBasisNote}</p>
              <label className="mlo-field">
                <span>{M.fPaidBy}</span>
                <select name="paidBy" defaultValue={pc.paidBy}>
                  {(["each", "lo_first", "agent_first"] as const).map((w) => <option key={w} value={w}>{M.paidBy[w]}</option>)}
                </select>
              </label>

              <h3>{M.wordsHeading}</h3>
              <label className="mlo-field"><span>{M.wordsHeading}</span><textarea name="words" maxLength={PLAN_LIMITS.words} defaultValue={pc.words} aria-describedby="cm-words-n" /></label>
              <p className="mlo-note" id="cm-words-n">{M.wordsNote}</p>
              <div className="mlo-actions"><button type="submit" className="mlo-btn">{M.save}</button></div>
            </form>
          </section>
        ) : null}

        <section className="mlo-section" id="piece" aria-labelledby="cm-p-h">
          <h2 id="cm-p-h">{M.print}</h2>
          <p className="mlo-note">{M.printNote}</p>
          <PieceCard title={pc.title} words={text.words} loSignoff={text.loSignoff} agentSignoff={text.agentSignoff} />
        </section>

        <section className="mlo-section" id="record" aria-labelledby="cm-r-h">
          <h2 id="cm-r-h">{M.record}</h2>
          <p className="mlo-note">{M.recordNote}</p>
          {pc.terms ? <p className="mlo-note">{M.termsId(pc.terms)}</p> : null}
          <PlanLog piece={pc} agentName={x.agentName} />
        </section>
      </div>
    </PageShell>
  );
}
