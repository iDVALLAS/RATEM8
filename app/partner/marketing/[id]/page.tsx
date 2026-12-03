import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import { pieceForAgent } from "@/lib/partners/comarketing";
import PreviewSheet from "@/app/mlo/hold/PreviewSheet";
import { ActionForm } from "@/app/mlo/hold/ActionPreview";
import PortalShell from "../../PortalShell";
import NotAvailable from "../../NotAvailable";
import { requirePortal } from "../../session";
import { PieceCard, PlanLog, PlanTerms } from "../PieceView";
import { agreePieceAction, agreePieceNowAction, declinePieceAction, declinePieceNowAction } from "../actions";
import "../marketing.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: M.title };

const ID = /^[\w-]{1,80}$/;

/**
 * /partner/marketing/<id> — D111: one plan the loan officer sent: the piece, each cost line and whose it is, each
 * side's share and why, who pays the vendor. Agree (preview + hold; the terms they saw are bound to the button) or
 * "Not this one". Drafts the loan officer is still working on never show here.
 */
export default async function PlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const [{ id }, { ok, err }] = await Promise.all([params, searchParams]);
  const hit = ID.test(id) ? await pieceForAgent(v.user, ws, id) : null;
  if (!hit) notFound();
  const pc = hit.piece;
  const hk = `pp-cm-agent:${pc.id}`;
  return (
    <PortalShell ws={v} active="more">
      <p className="pp-note"><Link className="cc-tap" href="/partner/marketing">← {M.title}</Link></p>
      <h1>{pc.title}</h1>
      <p className="pp-lede" data-status={pc.status}>{M.statusAgentView[pc.status]}</p>
      {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{ok.slice(0, 200)}</div> : null}
      {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
      <div className="pp-grid">
        <section className="pp-card" aria-labelledby="pp-cm-t-h">
          <h2 id="pp-cm-t-h">{M.costsHeading}</h2>
          <PlanTerms piece={pc} side="agent" />
          {pc.status === "proposed" && pc.terms ? (
            <div className="mlo-actions">
              <PreviewSheet title={M.agreeSheet} label={`${M.agree}: opens a preview`} trigger={<span>{M.agree}</span>} triggerClassName="mlo-btn cc-pv-btn" dataKey={hk}>
                <ActionForm hk={hk} kind="approve" action={agreePieceNowAction.bind(null, pc.id, pc.terms)} fallback={agreePieceAction.bind(null, pc.id, pc.terms)} label={M.agree}>
                  <PlanTerms piece={pc} side="agent" />
                  <p className="pp-note">{M.agreeNote}</p>
                </ActionForm>
              </PreviewSheet>
              <PreviewSheet title={M.decline} label={`${M.decline}: opens a preview`} trigger={<span>{M.decline}</span>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" dataKey={`${hk}:no`}>
                <ActionForm hk={`${hk}:no`} kind="send" action={declinePieceNowAction.bind(null, pc.id)} fallback={declinePieceAction.bind(null, pc.id)} label={M.decline}>
                  <p className="pp-note">{M.declineNote}</p>
                </ActionForm>
              </PreviewSheet>
            </div>
          ) : null}
          <div className="mlo-actions"><a className="mlo-btn mlo-btn--ghost" href="/partner/messages">{M.question}</a></div>
        </section>
        <section className="pp-card" aria-labelledby="pp-cm-p-h">
          <h2 id="pp-cm-p-h">{M.wordsHeading}</h2>
          <PieceCard title={pc.title} words={hit.text.words} loSignoff={hit.text.loSignoff} agentSignoff={hit.text.agentSignoff} />
        </section>
        <section className="pp-card" aria-labelledby="pp-cm-r-h">
          <h2 id="pp-cm-r-h">{M.record}</h2>
          <PlanLog piece={pc} agentName={v.user.name} loName={ws.lo.name || ws.loFirst} />
        </section>
      </div>
    </PortalShell>
  );
}
