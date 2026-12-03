import type { Metadata } from "next";
import Link from "next/link";
import { PORTAL as P, REFERRAL, portalTitle } from "@/lib/content/partner-portal";
import { PP_LEARN as L } from "@/lib/content/partner-learn";
import { otherBuyers, sharedDeals, unreadFrom } from "@/lib/partners/deals";
import { noteMonth, sharedNotesFor } from "@/lib/partners/notes";
import { partnerStore } from "@/lib/partners/store";
import { ppM8On } from "@/lib/partners/switch";
import PortalShell from "./PortalShell";
import NotAvailable from "./NotAvailable";
import LoCard from "./LoCard";
import DealCard from "./DealCard";
import { requirePortal } from "./session";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home" };

/**
 * /partner — the agent's Home in one workspace (D107): their loan officer, and (D108) each shared buyer's deal
 * with its milestones, plain counts for buyers who haven't said yes, the closings calendar and Ask M8.
 */
export default async function PartnerHome() {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const [deals, others, msgs, notes] = await Promise.all([sharedDeals(ws.partner), otherBuyers(ws.partner), partnerStore().messages(ws.partner.id), sharedNotesFor(ws, 1)]);
  // D112: this month's market note leads the Learn card while it's this month's.
  const note = notes[0] && notes[0].month === noteMonth(new Date()) ? notes[0] : null;
  return (
    <PortalShell ws={v} active="home">
      <h1>{portalTitle(ws.loFirst)}</h1>
      <p className="pp-lede">{P.home.lede}</p>
      <section aria-labelledby="pp-deals-h" className="pp-home-deals">
        <h2 id="pp-deals-h" className="pp-h2">{P.home.dealsHeading}</h2>
        {deals.length ? (
          <div className="pp-deals">
            {deals.map((d) => (
              <DealCard key={d.loanId} deal={d} unread={unreadFrom(msgs, "lo", d.loanId)} messageHref={`/partner/messages?d=${encodeURIComponent(d.loanId)}#thread`} />
            ))}
          </div>
        ) : (
          <p className="pp-note">{P.deals.empty(ws.loFirst)}</p>
        )}
        {others ? <p className="pp-others">{P.deals.others(others, ws.loFirst)}</p> : null}
        <div className="mlo-actions">
          <a className="mlo-btn mlo-btn--ghost" href="/partner/closings">{P.home.closings}</a>
          <a className="mlo-btn mlo-btn--ghost" href="/partner/messages">{P.tabs.messages}{unreadFrom(msgs, "lo") ? <span className="pp-count" aria-label={P.deals.unread(unreadFrom(msgs, "lo"))}>{unreadFrom(msgs, "lo")}</span> : null}</a>
        </div>
      </section>
      <div className="pp-grid">
        <LoCard ws={ws} />
        {ppM8On() ? (
          <section className="pp-card" aria-labelledby="pp-m8-h">
            <h2 id="pp-m8-h">{P.m8.title}</h2>
            <p>{P.m8.tileNote}</p>
            <a className="mlo-btn mlo-btn--ghost" href="/partner/m8">{P.m8.tile}</a>
          </section>
        ) : null}
        <section className="pp-card" aria-labelledby="pp-send-h">
          <h2 id="pp-send-h">{P.home.sendHeading}</h2>
          <p>{REFERRAL.homeNote(ws.loFirst)}</p>
          <a className="mlo-btn mlo-btn--ghost" href="/partner/send">{REFERRAL.title}</a>
        </section>
        <section className="pp-card" aria-labelledby="pp-learn-h">
          <h2 id="pp-learn-h">{note ? L.homeNote(note.title) : L.title}</h2>
          <p>{note ? L.noteFrom(ws.loFirst, day(note.sharedAt ?? note.updatedAt)) : L.tileNote(ws.loFirst)}</p>
          <Link className="mlo-btn mlo-btn--ghost" href={note ? "/partner/learn#note" : "/partner/learn"}>{note ? L.homeRead : L.tile}</Link>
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
