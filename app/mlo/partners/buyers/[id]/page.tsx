import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { formatPhone } from "@/lib/contacts/normalize";
import { usStateName } from "@/lib/us-states";
import { BUYERS as B, REFERRAL as R } from "@/lib/content/partner-portal";
import { answerLine, referralForLo, shown } from "@/lib/partners/referrals";
import PageHead from "../../../PageHead";
import { FlashBox } from "../../../MloChrome";
import PreviewSheet from "../../../hold/PreviewSheet";
import { ActionForm } from "../../../hold/ActionPreview";
import { resendConnectAction, resendConnectNowAction } from "../../actions";
import "../../../mlo.css";
import "../../partners.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Buyer from an agent", robots: { index: false, follow: false } };

const ID = /^[\w-]{1,80}$/;

/**
 * /mlo/partners/buyers/<id> — D109: a buyer an agent sent, in your own book only (an assistant: their loan officer's).
 * What the agent wrote, whether the email with the buyer's own link went out, and the buyer's answer. Calls, texts
 * and emails happen from the buyer's own page, through the gate, like anyone else's. Opening it clears Home's card.
 */
export default async function BuyerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const [{ id }, { f }] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const me = v.user;
  const x = me && ID.test(id) ? await referralForLo(me, id) : null;
  if (!me || !x) notFound();
  const r = x.referral;
  const a = r.answer;
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead eyebrow={x.partner ? <Link href={`/mlo/partners/${encodeURIComponent(x.partner.id)}#buyers`}>← {x.agentName}</Link> : <Link href="/mlo/partners">← {B.back}</Link>} title={B.title(`${r.buyerFirst} ${r.buyerLast}`)} sub={B.sentBy(x.agentName, shown(r.at))} />
        <FlashBox flash={decodeFlash(f)} />
        <p className="mlo-note">{B.respa}</p>

        <section className="mlo-section" id="answer" aria-labelledby="pb-a-h">
          <h2 id="pb-a-h">{B.answer}</h2>
          <p data-answer={a ? (a.yes ? "yes" : "no") : "waiting"}>{answerLine(r)}</p>
          {a?.yes ? <p className="mlo-note">{a.shareUpdates ? B.shares : B.noShare}</p> : null}
          <p className="mlo-note">{r.emailed ? B.emailed : B.notEmailed(r.emailNote ?? "")}</p>
          <div className="mlo-actions">
            {x.contact ? <Link className="mlo-btn" href={`/mlo/contacts/${encodeURIComponent(x.contact.id)}`}>{B.contact}</Link> : null}
            {!a ? (
              <PreviewSheet title={B.resend} label={`${B.resend}: opens a preview`} trigger={<span>{B.resend}</span>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" dataKey={`pp-resend:${r.id}`}>
                <ActionForm hk={`pp-resend:${r.id}`} kind="send" action={resendConnectNowAction.bind(null, r.id)} fallback={resendConnectAction.bind(null, r.id)} label={B.resendHold}>
                  <p>{B.resendBody(r.buyerFirst)}</p>
                  <p className="mlo-note">{r.buyerEmail}</p>
                </ActionForm>
              </PreviewSheet>
            ) : null}
          </div>
        </section>

        <section className="mlo-section" id="details" aria-labelledby="pb-d-h">
          <h2 id="pb-d-h">{B.details}</h2>
          <dl className="pp-facts">
            <div><dt>{B.fields.email}</dt><dd>{r.buyerEmail}</dd></div>
            <div><dt>{B.fields.phone}</dt><dd>{r.buyerPhone ? formatPhone(r.buyerPhone) : B.fields.none}</dd></div>
            <div><dt>{B.fields.state}</dt><dd>{usStateName(r.buyerState) ?? B.fields.none}</dd></div>
            <div><dt>{B.fields.timeline}</dt><dd>{R.timelines[r.timeline]}</dd></div>
            <div><dt>{B.fields.price}</dt><dd>{r.priceRange ? R.prices[r.priceRange] : B.fields.none}</dd></div>
            <div><dt>{B.fields.notes}</dt><dd className="pp-facts__note">{r.notes ?? B.fields.none}</dd></div>
          </dl>
        </section>
      </div>
    </PageShell>
  );
}
