import type { Metadata } from "next";
import { headers } from "next/headers";
import { PORTAL as P } from "@/lib/content/partner-portal";
import { sharedDeals } from "@/lib/partners/deals";
import { icalToken } from "@/lib/partners/ical";
import { CONFIG } from "@/lib/config";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { fmtDay } from "../DealCard";
import { requirePortal } from "../session";
import { renewIcalAction } from "../actions";
import "../deal.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.closings.title };

const C = P.closings;

/** /partner/closings — D108: shared buyers' closing dates as a list, plus a private calendar link (signed, revocable). */
export default async function ClosingsPage({ searchParams }: { searchParams: Promise<{ renewed?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const { renewed } = await searchParams;
  const deals = (await sharedDeals(ws.partner)).filter((d) => d.closingOn && !d.closed).sort((a, b) => a.closingOn!.localeCompare(b.closingOn!));
  const h = await headers();
  const host = h.get("host");
  const origin = (host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : CONFIG.siteUrl).replace(/\/$/, "");
  const token = icalToken(ws.partner);
  const feed = token ? `${origin}/api/partner/ical/${encodeURIComponent(token)}.ics` : null;
  return (
    <PortalShell ws={v} active="deals">
      <h1>{C.title}</h1>
      <p className="pp-lede">{C.lede}</p>
      {deals.length ? (
        <ul className="pp-closings">
          {deals.map((d) => (
            <li key={d.loanId}>
              <span className="pp-closings__date">{fmtDay(d.closingOn)}</span>
              <span className="pp-closings__name">{d.name}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pp-note">{C.empty}</p>
      )}
      {feed ? (
        <section className="pp-card pp-after" id="feed" aria-labelledby="pp-feed-h">
          <h2 id="pp-feed-h">{C.feed}</h2>
          {renewed ? <div className="mlo-flash mlo-flash--ok" role="status">{C.renewed}</div> : null}
          <p>{C.feedNote}</p>
          <div className="pp-feed">
            <label className="mlo-field"><span>{C.copy}</span><input className="mlo-input" readOnly value={feed} /></label>
          </div>
          <form action={renewIcalAction} className="mlo-actions pp-after">
            <button type="submit" className="mlo-btn mlo-btn--ghost">{C.renew}</button>
            <span className="pp-note">{C.renewNote}</span>
          </form>
        </section>
      ) : null}
    </PortalShell>
  );
}
