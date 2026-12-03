import type { Metadata } from "next";
import { PORTAL as P } from "@/lib/content/partner-portal";
import { otherBuyers, sharedDeals, unreadFrom } from "@/lib/partners/deals";
import { partnerStore } from "@/lib/partners/store";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import DealCard from "../DealCard";
import { requirePortal } from "../session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.deals.title };

/** /partner/deals — D108: every shared deal in this workspace, read live (a buyer's "no" hides it on the next view). */
export default async function DealsPage() {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const [deals, others, msgs] = await Promise.all([sharedDeals(ws.partner), otherBuyers(ws.partner), partnerStore().messages(ws.partner.id)]);
  const open = deals.filter((d) => !d.closed);
  const closed = deals.filter((d) => d.closed);
  return (
    <PortalShell ws={v} active="deals">
      <h1>{P.deals.title}</h1>
      <p className="pp-lede">{P.deals.lede}</p>
      {deals.length ? (
        <div className="pp-deals">
          {[...open, ...closed].map((d) => (
            <DealCard key={d.loanId} id={`deal-${d.loanId}`} deal={d} unread={unreadFrom(msgs, "lo", d.loanId)} messageHref={`/partner/messages?d=${encodeURIComponent(d.loanId)}#thread`} />
          ))}
        </div>
      ) : (
        <p className="pp-note">{P.deals.empty(ws.loFirst)}</p>
      )}
      {others ? <p className="pp-others">{P.deals.others(others, ws.loFirst)}</p> : null}
      <div className="mlo-actions pp-after">
        <a className="mlo-btn mlo-btn--ghost" href="/partner/closings">{P.deals.calendar}</a>
      </div>
    </PortalShell>
  );
}
