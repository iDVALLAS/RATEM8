import type { Metadata } from "next";
import { PP_LETTER as L } from "@/lib/content/partner-portal";
import { letterDeals, lettersForAgent, notSharedBuyers } from "@/lib/partners/letters";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";
import { askLetterAction, askLetterNowAction } from "../actions";
import AskLetterForm from "./AskLetterForm";
import "../deal.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: L.title };

const LOAN = /^[\w-]{1,80}$/;

/**
 * /partner/letter — D110: ask the loan officer for an updated pre-approval letter for a shared buyer (a purchase loan
 * in progress). `?d=` picks the deal. Below, this agent's letters for deals still shared with them (the PDF opens
 * from here and from the deal's messages), and the buyers they sent who haven't shared updates.
 */
export default async function LetterPage({ searchParams }: { searchParams: Promise<{ d?: string; ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const { d, ok, err } = await searchParams;
  const [deals, mine, notShared] = await Promise.all([letterDeals(ws.partner), lettersForAgent(ws.partner), notSharedBuyers(ws.partner)]);
  const picked = d && LOAN.test(d) && deals.some((x) => x.deal.loanId === d) ? d : null;
  return (
    <PortalShell ws={v} active="deals">
      <h1>{L.title}</h1>
      <p className="pp-lede" id="pp-letter-lede">{L.lede(ws.loFirst)}</p>
      {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{ok.slice(0, 200)}</div> : null}
      {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
      <div className="pp-card pp-send">
        {deals.length ? (
          <AskLetterForm deals={deals.map((x) => ({ loanId: x.deal.loanId, name: x.deal.name }))} picked={picked} loFirst={ws.loFirst} action={askLetterNowAction} fallback={askLetterAction} />
        ) : (
          <p className="pp-note">{L.none}</p>
        )}
      </div>
      <section id="mine" aria-labelledby="pp-letters-h" className="pp-mine">
        <h2 id="pp-letters-h" className="pp-h2">{L.mine}</h2>
        {mine.length ? (
          <ul className="pp-buyers">
            {mine.map((x) => (
              <li key={x.id} className="pp-buyer" data-letter={x.id} data-status={x.status}>
                <span className="pp-buyer__name">{x.name}</span>
                <span className="pp-buyer__state">{x.label}</span>
                {x.download ? <a className="pp-buyer__go" href={`/api/partner/letter/${encodeURIComponent(x.id)}`}>{L.download}</a> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="pp-note">{L.mineEmpty}</p>
        )}
      </section>
      {notShared.length ? (
        <section aria-labelledby="pp-notshared-h" className="pp-mine">
          <h2 id="pp-notshared-h" className="pp-h2">{L.notSharedHead}</h2>
          <ul className="pp-buyers">
            {notShared.map((x) => (
              <li key={x.id} className="pp-buyer">
                <span className="pp-buyer__state">{L.notShared(x.first)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PortalShell>
  );
}
