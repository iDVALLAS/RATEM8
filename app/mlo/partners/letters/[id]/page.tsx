import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { PP_LETTER as L } from "@/lib/content/partner-portal";
import { shortName } from "@/lib/partners/deals";
import { letterDefaults, letterForLo, planLetter, shownAt } from "@/lib/partners/letters";
import { addDays, longDay, money, pacificDay, MAX_DAYS_AHEAD } from "@/lib/partners/letter-words";
import PageHead from "../../../PageHead";
import { FlashBox } from "../../../MloChrome";
import PreviewSheet from "../../../hold/PreviewSheet";
import { ActionForm } from "../../../hold/ActionPreview";
import { closeLetterAction, closeLetterNowAction, sendLetterAction, sendLetterNowAction, setOnFileAction } from "../../actions";
import "../../../mlo.css";
import "../../partners.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pre-approval letter", robots: { index: false, follow: false } };

const ID = /^[\w-]{1,80}$/;
const q = (v: string | undefined, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

/**
 * /mlo/partners/letters/<id> — D110: an agent's ask for a pre-approval letter, in your own book only (an assistant
 * sees their loan officer's but can't act). Record what you approved (the cap), make the letter from the file, change
 * the price, the date or the address and update the preview (`?a=&t=&addr=`), then preview and hold to send it into
 * the deal's thread. The send checks everything again on the server; nothing is ever issued on its own.
 */
export default async function LetterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string; a?: string; t?: string; addr?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const me = v.user;
  const x = me && ID.test(id) ? await letterForLo(me, id) : null;
  if (!me || !x) notFound();
  const r = x.letter;
  const name = x.deal?.name ?? (x.contact ? shortName(x.contact) : "your buyer");
  const today = pacificDay(new Date());
  const d = letterDefaults(x);
  const input = { amount: q(sp.a, 20) ?? d.amount, goodThrough: q(sp.t, 10) ?? d.goodThrough, address: q(sp.addr, 200) ?? d.address };
  const waiting = r.status === "waiting";
  const plan = waiting && x.mayAct && x.onFile && x.deal ? await planLetter(me, x, input) : null;
  const over = x.onFile && r.askedCents > x.onFile.maxPriceCents;
  const hk = `pp-letter:${r.id}`;
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead eyebrow={x.partner ? <Link href={`/mlo/partners/${encodeURIComponent(x.partner.id)}#deal-${encodeURIComponent(r.loanId)}`}>{L.backTo(x.agentName)}</Link> : <Link href="/mlo/partners">← {L.title}</Link>} title={L.page(name)} sub={L.askedBy(x.agentName, shownAt(r.at))} />
        <FlashBox flash={decodeFlash(sp.f)} />
        <p className="mlo-note">{L.respa}</p>

        <section className="mlo-section" id="ask" aria-labelledby="pl-ask-h">
          <h2 id="pl-ask-h">{L.loStatus[r.status]}</h2>
          <p data-status={r.status}>{L.askedFor(money(r.askedCents), r.address)}</p>
          {r.status === "sent" && r.sentAt && r.sentCents !== null && r.goodThrough ? (
            <>
              <p>{L.sentLine(shownAt(r.sentAt), money(r.sentCents), longDay(r.goodThrough))}</p>
              {r.formId ? <div className="mlo-actions"><a className="mlo-btn mlo-btn--ghost" href={`/api/cc/forms/${encodeURIComponent(r.formId)}`}>{L.pdfLink}</a></div> : null}
            </>
          ) : null}
          {waiting && !x.deal ? <p className="mlo-note" role="status">{L.lo.errors.share}</p> : null}
          {waiting && x.loan && !/purchase/i.test(x.loan.purpose ?? "") ? <p className="mlo-note" role="status">{L.lo.errors.purchase}</p> : null}
          {!x.mayAct ? <p className="mlo-note">{L.assistant}</p> : null}
        </section>

        <section className="mlo-section" id="on-file" aria-labelledby="pl-file-h">
          <h2 id="pl-file-h">{L.onFile}</h2>
          <p>{x.onFile ? L.onFileLine(money(x.onFile.maxPriceCents), longDay(x.onFile.goodThrough)) : L.onFileNone}</p>
          <p className="mlo-note">{L.onFileNote}</p>
          {waiting && x.mayAct ? (
            <form action={setOnFileAction.bind(null, r.id)} className="pp-letter-form">
              <div className="pp-letter-row">
                <label className="mlo-field"><span>{L.maxPrice}</span><input name="maxPrice" required inputMode="numeric" maxLength={16} defaultValue={x.onFile ? String(Math.round(x.onFile.maxPriceCents / 100)) : ""} /></label>
                <label className="mlo-field"><span>{L.goodThrough}</span><input name="goodThrough" type="date" required min={today} max={addDays(today, MAX_DAYS_AHEAD)} defaultValue={x.onFile?.goodThrough ?? ""} /></label>
              </div>
              <label className="mlo-check"><input type="checkbox" name="reviewed" value="yes" required /><span>{L.reviewed}</span></label>
              <div className="mlo-actions"><button type="submit" className="mlo-btn mlo-btn--ghost">{L.saveOnFile}</button></div>
            </form>
          ) : null}
        </section>

        {waiting && x.mayAct && x.onFile && x.deal ? (
          <section className="mlo-section" id="letter" aria-labelledby="pl-letter-h">
            <h2 id="pl-letter-h">{L.letterHead}</h2>
            <p className="mlo-note">{L.letterNote}</p>
            {over ? <p className="mlo-note" role="status">{L.over(money(r.askedCents), money(x.onFile.maxPriceCents))}</p> : null}
            <form method="get" action={`/mlo/partners/letters/${encodeURIComponent(r.id)}#letter`} className="pp-letter-form">
              <div className="pp-letter-row">
                <label className="mlo-field"><span>{L.amount2}</span><input name="a" required inputMode="numeric" maxLength={16} defaultValue={input.amount} /></label>
                <label className="mlo-field"><span>{L.through2}</span><input name="t" type="date" required min={today} max={x.onFile.goodThrough} defaultValue={input.goodThrough} /></label>
              </div>
              <label className="mlo-field"><span>{L.address2}</span><input name="addr" maxLength={120} defaultValue={input.address} /></label>
              <div className="mlo-actions"><button type="submit" className="mlo-btn mlo-btn--ghost">{L.update}</button></div>
            </form>
            {plan && plan.ok ? (
              <>
                <div className="pp-letter" data-letter-words>
                  <p className="pp-letter__title">{plan.title}</p>
                  <p className="pp-letter__body">{plan.body}</p>
                </div>
                <div className="mlo-actions">
                  <PreviewSheet title={L.sheet} label={`${L.preview}: opens a preview`} trigger={<span>{L.preview}</span>} triggerClassName="mlo-btn cc-pv-btn" dataKey={hk}>
                    <ActionForm hk={hk} kind="send" action={sendLetterNowAction.bind(null, r.id)} fallback={sendLetterAction.bind(null, r.id)} label={L.hold}>
                      <div className="pp-letter">
                        <p className="pp-letter__title">{plan.title}</p>
                        <p className="pp-letter__body">{plan.body}</p>
                      </div>
                      <p className="mlo-note">{L.sheetNote(x.agentName)}</p>
                      <input type="hidden" name="amount" value={String(Math.round(plan.amountCents / 100))} />
                      <input type="hidden" name="goodThrough" value={plan.goodThrough} />
                      <input type="hidden" name="address" value={plan.address ?? ""} />
                    </ActionForm>
                  </PreviewSheet>
                </div>
              </>
            ) : plan ? (
              <p className="mlo-flash mlo-flash--err" role="alert">{plan.error}</p>
            ) : null}
          </section>
        ) : null}

        {waiting && x.mayAct ? (
          <section className="mlo-section" id="close" aria-labelledby="pl-close-h">
            <h2 id="pl-close-h">{L.close}</h2>
            <p className="mlo-note">{L.closeNote(x.agentName)}</p>
            <div className="mlo-actions">
              <PreviewSheet title={L.close} label={`${L.close}: opens a preview`} trigger={<span>{L.close}</span>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" dataKey={`${hk}:close`}>
                <ActionForm hk={`${hk}:close`} kind="send" action={closeLetterNowAction.bind(null, r.id)} fallback={closeLetterAction.bind(null, r.id)} label={L.closeHold}>
                  <p className="pp-preview-words">{L.closedMessage(name)}</p>
                  <p className="mlo-note">{L.closeNote(x.agentName)}</p>
                </ActionForm>
              </PreviewSheet>
            </div>
          </section>
        ) : null}

        <section className="mlo-section" id="history" aria-labelledby="pl-hist-h">
          <h2 id="pl-hist-h">{L.history}</h2>
          {x.sent.length ? (
            <ul className="pp-who">
              {x.sent.map((y) => (
                <li key={y.id}>
                  <span>{L.historyLine(shownAt(y.sentAt ?? y.at), money(y.sentCents ?? 0), longDay(y.goodThrough ?? today), y.sentBy ?? "")}</span>
                  {y.formId ? <a href={`/api/cc/forms/${encodeURIComponent(y.formId)}`}>{L.pdfLink}</a> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mlo-note">{L.historyEmpty}</p>
          )}
        </section>
      </div>
    </PageShell>
  );
}
