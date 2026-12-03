import type { Metadata } from "next";
import { REFERRAL as R } from "@/lib/content/partner-portal";
import { referralsForAgent } from "@/lib/partners/referrals";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";
import { sendBuyerAction, sendBuyerNowAction } from "../actions";
import SendBuyerForm from "./SendBuyerForm";
import "../deal.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: R.title };

/**
 * /partner/send — D109: send a buyer to the loan officer. The buyer says yes or no thanks themselves on their own
 * link; nothing is paid, owed or earned for it. Below the form, the buyers this agent sent, with "Sent" and, only
 * for buyers who said the agent may be kept updated, where things stand.
 */
export default async function SendPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const { ok, err } = await searchParams;
  const mine = await referralsForAgent(ws.partner);
  return (
    <PortalShell ws={v} active="send">
      <h1>{R.title}</h1>
      <p className="pp-lede" id="pp-send-lede">{R.lede(ws.loFirst)}</p>
      {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{ok.slice(0, 200)}</div> : null}
      {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
      <div className="pp-card pp-send">
        <SendBuyerForm loName={ws.lo.name || ws.loFirst} loFirst={ws.loFirst} agentName={v.user.name} defaultState={v.user.licenseState} action={sendBuyerNowAction} fallback={sendBuyerAction} />
      </div>
      <section id="mine" aria-labelledby="pp-mine-h" className="pp-mine">
        <h2 id="pp-mine-h" className="pp-h2">{R.mineHeading}</h2>
        <p className="pp-note">{R.mineNote}</p>
        {mine.length ? (
          <ul className="pp-buyers">
            {mine.map((r) => (
              <li key={r.id} className="pp-buyer" data-referral={r.id}>
                <span className="pp-buyer__name">{r.name}</span>
                <span className="pp-buyer__state">{r.label}</span>
                {r.dealLoanId ? <a className="pp-buyer__go" href={`/partner/deals#deal-${encodeURIComponent(r.dealLoanId)}`}>{R.status.deal}</a> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="pp-note">{R.mineEmpty}</p>
        )}
      </section>
    </PortalShell>
  );
}
