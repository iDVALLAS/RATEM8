import type { Metadata } from "next";
import { PORTAL as P, portalTitle } from "@/lib/content/partner-portal";
import PortalShell from "./PortalShell";
import NotAvailable from "./NotAvailable";
import LoCard from "./LoCard";
import { requirePortal } from "./session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home" };

/** /partner — D107: the agent's Home in one workspace: their loan officer, and what the portal holds. */
export default async function PartnerHome() {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  return (
    <PortalShell ws={v} active="home">
      <h1>{portalTitle(ws.loFirst)}</h1>
      <p className="pp-lede">{P.home.lede}</p>
      <div className="pp-grid">
        <LoCard ws={ws} />
        <section className="pp-card" aria-labelledby="pp-deals-h">
          <h2 id="pp-deals-h">{P.home.dealsHeading}</h2>
          <p>{P.coming.deals.body}</p>
          <a className="mlo-btn mlo-btn--ghost" href="/partner/deals">{P.tabs.deals}</a>
        </section>
        <section className="pp-card" aria-labelledby="pp-send-h">
          <h2 id="pp-send-h">{P.home.sendHeading} <span className="pp-soon">Coming soon</span></h2>
          <p>{P.coming.send.body}</p>
        </section>
        <section className="pp-card" aria-labelledby="pp-inv-h">
          <h2 id="pp-inv-h">{P.home.inviteHeading}</h2>
          <p>{P.home.inviteNote}</p>
          <a className="mlo-btn mlo-btn--ghost" href="/partner/invite">{P.home.inviteGo}</a>
        </section>
      </div>
    </PortalShell>
  );
}
