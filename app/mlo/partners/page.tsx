import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { BUYERS, PARTNERS_PAGE as L } from "@/lib/content/partner-portal";
import { HOLD_COPY } from "@/lib/content/hold";
import { invitable, partnersView, waitingRequests } from "@/lib/partners/service";
import { loPortalOn, partnerBook } from "@/lib/partners/invite";
import { portalOn } from "@/lib/partners/switch";
import { partnerCounts } from "@/lib/partners/deals";
import { buyerCounts } from "@/lib/partners/referrals";
import { checkInsFor } from "@/lib/partners/checkins";
import { PP_NOTES } from "@/lib/content/partner-learn";
import CheckIns from "./CheckIns";
import HealthSection from "./HealthSection";
import { partnerHealth } from "@/lib/partners/health-service";
import "@/app/partner/learn/learn.css";
import PageHead from "../PageHead";
import { FlashBox } from "../MloChrome";
import { ConfirmHold } from "../hold/ActionPreview";
import { Icon } from "../icons";
import { decideRequestAction, managePartnerAction, removePartnerNowAction } from "./actions";
import "../mlo.css";
import "./partners.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: L.title, robots: { index: false, follow: false } };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }) : "");

/** /mlo/partners — D107: the agents you invited to their own portal; D108: their shared deals and messages. */
export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  if (!me) {
    return (
      <PageShell>
        <div className="mlo-wrap">
          <PageHead k="partners" title={L.title} />
          <p className="mlo-note"><Link href="/sign-in">Sign in with your own account</Link> to invite agents.</p>
        </div>
      </PageShell>
    );
  }
  const book = partnerBook(me);
  const [rows, people, asks, on] = await Promise.all([partnersView(me), invitable(me), waitingRequests(me), book ? loPortalOn(book) : Promise.resolve(false)]);
  const manage = me.role !== "assistant";
  // D108: open shared deals and their unread messages, per partner.
  const counts = await partnerCounts(rows.map((r) => r.partner));
  // D109: buyers each agent sent (the loan officer's own count; the agent never sees one).
  const buyers = book ? await buyerCounts(book) : new Map<string, number>();
  // D112: agents you haven't written to in 30 days.
  const due = await checkInsFor(me).catch(() => []);
  // D113: partnership health, the loan officer's own planning view (never shown to agents).
  const health = await partnerHealth(me, new Date(), { producers: manage && on }).catch(() => null);
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead k="partners" title={L.title} sub={L.sub} how={<ul>{L.how.map((x) => <li key={x}>{x}</li>)}</ul>} />
        <FlashBox flash={decodeFlash(f)} />
        {!portalOn() ? <p className="mlo-flash mlo-flash--err" role="status">{L.platformOff}</p> : !on ? <p className="mlo-flash mlo-flash--err" role="status">{L.offLine} <Link href="/mlo/settings#agent-m8">Your settings</Link></p> : null}

        {asks.length ? (
          <section className="mlo-section" id="requests" aria-labelledby="pp-req-h">
            <h2 id="pp-req-h">{L.requestsHeading}</h2>
            <p className="mlo-note">{L.requestsNote}</p>
            <ul className="pp-list">
              {asks.map((r) => (
                <li key={r.id} className="pp-row">
                  <div className="pp-row__main">
                    <span className="pp-row__name">{r.name}</span>
                    <span className="pp-row__meta"><span>{r.email}</span>{r.brokerage ? <span>{r.brokerage}</span> : null}<span>{day(r.at)}</span></span>
                  </div>
                  {manage ? (
                    <div className="pp-row__acts">
                      <form action={decideRequestAction.bind(null, r.id, true)}><button type="submit" className="mlo-btn">{L.approve}</button></form>
                      <form action={decideRequestAction.bind(null, r.id, false)}><button type="submit" className="mlo-btn mlo-btn--ghost">{L.decline}</button></form>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <CheckIns due={due} />

        {health && portalOn() ? <HealthSection view={health} canInvite={manage && on} /> : null}

        <section className="mlo-section" id="partners" aria-labelledby="pp-list-h">
          <h2 id="pp-list-h">Your partners</h2>
          {rows.length ? (
            <ul className="pp-list">
              {rows.map(({ partner: p, contact, name, brokerage }) => {
                return (
                  <li key={p.id} className={`pp-row${p.status === "removed" ? " pp-row--removed" : ""}`} data-partner={p.id}>
                    <div className="pp-row__main">
                      <span className="pp-row__name">
                        {contact ? <Link href={`/mlo/contacts/${encodeURIComponent(contact.id)}`}>{name}</Link> : name}{" "}
                        <span className={`pp-badge pp-badge--${p.status}`}>{L.statusLabel[p.status]}</span>
                      </span>
                      <span className="pp-row__meta">
                        {brokerage ? <span>{brokerage}</span> : null}
                        <span>{p.joinedAt ? L.joinedOn(day(p.joinedAt)) : L.invitedOn(day(p.invitedAt))}</span>
                        {p.status === "active" ? <span>{L.lastSeen(p.lastSeenAt ? day(p.lastSeenAt) : null)}</span> : null}
                      </span>
                      {counts.has(p.id) ? (
                        <span className="pp-counts">
                          <span>{L.openDeals(counts.get(p.id)!.open)}</span>
                          {counts.get(p.id)!.unread ? <span className="pp-counts__new">{L.unread(counts.get(p.id)!.unread)}</span> : null}
                          {buyers.get(p.id) ? <span>{BUYERS.count(buyers.get(p.id) ?? 0)}</span> : null}
                        </span>
                      ) : null}
                    </div>
                    <div className="pp-row__acts">
                      {p.status === "active" || p.status === "paused" ? <Link className="mlo-btn" href={`/mlo/partners/${encodeURIComponent(p.id)}`} aria-label={L.openLabel(name)}>{L.open}</Link> : null}
                      {(p.status === "invited" || p.status === "removed") && contact ? <Link className="mlo-btn mlo-btn--ghost" href={`/mlo/partners/invite?agent=${encodeURIComponent(contact.id)}`}>{p.status === "removed" ? L.inviteAgain : L.resend}</Link> : null}
                      {manage && (p.status === "active" || p.status === "invited") ? (
                        <form action={managePartnerAction.bind(null, p.id, "pause")}><button type="submit" className="mlo-btn mlo-btn--ghost">{L.pause}</button></form>
                      ) : null}
                      {manage && p.status === "paused" ? (
                        <form action={managePartnerAction.bind(null, p.id, "resume")}><button type="submit" className="mlo-btn mlo-btn--ghost">{L.resume}</button></form>
                      ) : null}
                      {manage && p.status !== "removed" ? (
                        <ConfirmHold title={`${L.remove} ${name}?`} label={`${L.remove} ${name}: opens a preview`} trigger={<><Icon name="trash" size={18} /><span>{L.remove}</span></>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" hk={`partner-remove:${p.id}`} action={removePartnerNowAction.bind(null, p.id)} fallback={managePartnerAction.bind(null, p.id, "remove")} holdLabel={HOLD_COPY.label.remove} undoable>
                          <p>{L.removeWhy(name)}</p>
                        </ConfirmHold>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mlo-note">{L.empty}</p>
          )}
        </section>

        <section className="mlo-section" id="market-notes" aria-labelledby="pp-mn-h">
          <h2 id="pp-mn-h">{PP_NOTES.link}</h2>
          <p className="mlo-note">{PP_NOTES.linkNote}</p>
          <div className="mlo-actions"><Link className="mlo-btn mlo-btn--ghost" href="/mlo/partners/notes">{PP_NOTES.link}</Link></div>
        </section>

        <section className="mlo-section" id="invite" aria-labelledby="pp-inv-h">
          <h2 id="pp-inv-h">{L.inviteHeading}</h2>
          <p className="mlo-note">{people.length ? L.inviteNote : L.noneToInvite}</p>
          {people.length ? (
            <ul className="pp-list">
              {people.map((c) => (
                <li key={c.id} className="pp-row">
                  <div className="pp-row__main">
                    <span className="pp-row__name">{[c.firstName, c.lastName].filter(Boolean).join(" ") || c.email}</span>
                    <span className="pp-row__meta">{c.agent?.brokerage ? <span>{c.agent.brokerage}</span> : null}<span>{c.email}</span></span>
                  </div>
                  <div className="pp-row__acts"><Link className="mlo-btn" href={`/mlo/partners/invite?agent=${encodeURIComponent(c.id)}`}>{L.inviteOne}</Link></div>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mlo-note">{L.inviteMore} <Link href="/mlo/agents/setup#team-ask">Lists for your team</Link></p>
        </section>
      </div>
    </PageShell>
  );
}
