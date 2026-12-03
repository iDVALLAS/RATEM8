import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { BUYERS, PARTNERS_PAGE as L, PORTAL as P, PORTAL_NAME, PP_LETTER } from "@/lib/content/partner-portal";
import { answerLine, referralsForBook } from "@/lib/partners/referrals";
import { contactStore } from "@/lib/contacts/store";
import { partnerBook } from "@/lib/partners/invite";
import { otherBuyers, sharedDeals } from "@/lib/partners/deals";
import { GENERAL, MAX_MESSAGE, markRead, threadsFor } from "@/lib/partners/messages";
import { partnerStore } from "@/lib/partners/store";
import DealCard from "@/app/partner/DealCard";
import PageHead from "../../PageHead";
import { FlashBox } from "../../MloChrome";
import PortalCompose from "../PortalCompose";
import MarketingSection from "../marketing/MarketingSection";
import { HealthFactsList } from "../HealthSection";
import InfoTip from "../../InfoTip";
import { partnerHealth } from "@/lib/partners/health-service";
import { PP_HEALTH } from "@/lib/content/partner-portal";
import { sendPortalMessageAction, sendPortalMessageNowAction } from "../actions";
import "../../mlo.css";
import "../partners.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: PORTAL_NAME, robots: { index: false, follow: false } };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
const ID = /^[\w-]{1,80}$/;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

/**
 * /mlo/partners/<id> — D108: one partner, in your own book only. Their shared deals exactly as they see them, a
 * plain count of your buyers who name them without a yes, and the threads (General plus one per shared deal).
 * Opening the page marks their messages read.
 */
export default async function PartnerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const [{ id }, { f }] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const me = v.user;
  const book = me ? partnerBook(me) : null;
  const p = ID.test(id) ? await partnerStore().partner(id) : null;
  if (!me || !book || !p || p.ownerUserId !== book) notFound();
  // D113: this partner's health is read before the page marks their messages read.
  const [agent, user, deals, others, t, health] = await Promise.all([contactStore().get(p.agentContactId), p.partnerUserId ? partnerStore().user(p.partnerUserId) : null, sharedDeals(p), otherBuyers(p), threadsFor(p, "lo"), partnerHealth(me, new Date(), { partnerId: p.id }).catch(() => null)]);
  const facts = health?.rows.find((r) => r.partnerId === p.id) ?? null;
  const name = agent ? [agent.firstName, agent.lastName].filter(Boolean).join(" ") || p.email : user?.name || p.email;
  const first = agent?.firstName || (user?.name ?? "").split(/\s+/)[0] || "";
  if (t.general.unread || t.deals.some((x) => x.unread)) for (const loanId of [GENERAL, ...t.deals.filter((x) => x.unread).map((x) => x.deal.loanId)]) await markRead(p, "lo", loanId);
  const canWrite = p.status === "active";
  // D109: the buyers this agent sent (the loan officer's own list).
  const sent = (await referralsForBook(me)).filter((x) => x.referral.partnerId === p.id);
  const threads = [{ id: GENERAL, anchor: "general", title: L.generalHeading, messages: t.general.messages }, ...t.deals.map((x) => ({ id: x.deal.loanId, anchor: `deal-${x.deal.loanId}`, title: x.deal.name, messages: x.messages }))];
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead eyebrow={<Link href="/mlo/partners">← {L.back}</Link>} title={name} sub={L.detailSub(first)} />
        <FlashBox flash={decodeFlash(f)} />
        <p className="mlo-note">{L.statusLabel[p.status] ?? p.status}{agent ? <> · <Link className="cc-tap" href={`/mlo/contacts/${encodeURIComponent(agent.id)}`}>{name}</Link></> : null}</p>

        {facts ? (
          <section className="mlo-section" id="health" aria-labelledby="pp-h-h">
            <div className="pp-health__head">
              <h2 id="pp-h-h">{PP_HEALTH.heading}</h2>
              <InfoTip label={PP_HEALTH.infoLabel} title={PP_HEALTH.heading} size="sm"><p>{PP_HEALTH.info}</p></InfoTip>
            </div>
            <p className="mlo-note">{PP_HEALTH.note}</p>
            <HealthFactsList f={facts} />
          </section>
        ) : null}

        <section className="mlo-section" id="deals" aria-labelledby="pp-d-h">
          <h2 id="pp-d-h">{L.dealsHeading}</h2>
          {deals.length ? (
            <div className="pp-deals">
              {deals.map((d) => <DealCard key={d.loanId} deal={d} messageHref={`#deal-${d.loanId}`} />)}
            </div>
          ) : (
            <p className="mlo-note">{L.noDeals}</p>
          )}
          {others ? <p className="mlo-note pp-others">{L.othersLine(others, first)}</p> : null}
        </section>

        <section className="mlo-section" id="buyers" aria-labelledby="pp-b-h">
          <h2 id="pp-b-h">{BUYERS.section}</h2>
          {sent.length ? (
            <ul className="pp-list">
              {sent.map(({ referral: r }) => (
                <li key={r.id} className="pp-row" data-referral={r.id}>
                  <div className="pp-row__main">
                    <span className="pp-row__name">{r.buyerFirst} {r.buyerLast}</span>
                    <span className="pp-row__meta"><span>{day(r.at)}</span><span>{answerLine(r)}</span></span>
                  </div>
                  <div className="pp-row__acts"><Link className="mlo-btn mlo-btn--ghost" href={`/mlo/partners/buyers/${encodeURIComponent(r.id)}`}>{BUYERS.open}</Link></div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mlo-note">{BUYERS.sectionEmpty}</p>
          )}
        </section>

        <MarketingSection actor={me} partnerId={p.id} first={first} removed={p.status === "removed"} />

        {threads.map((th) => (
          <section key={th.id} className="mlo-section" id={th.anchor} aria-labelledby={`${th.anchor}-h`}>
            <h2 id={`${th.anchor}-h`}>{th.title}</h2>
            {th.messages.length ? (
              <ol className="pp-msgs">
                {th.messages.map((m) => (
                  <li key={m.id} className={`pp-msg${m.from === "lo" ? " pp-msg--mine" : ""}`}>
                    <span className="pp-msg__who">{m.from === "lo" ? P.messages.you : first || name} · {when(m.at)}</span>
                    <p className="pp-msg__body">{m.body}</p>
                    {m.letterId ? <Link className="pp-msg__file" href={`/mlo/partners/letters/${encodeURIComponent(m.letterId)}`}>{m.from === "agent" ? PP_LETTER.make : PP_LETTER.openRequest}</Link> : null}
                  </li>
                ))}
              </ol>
            ) : null}
            {canWrite ? (
              <PortalCompose formId={`ppc-${th.anchor}`} hk={`pp-msg:${p.id}:${th.id}`} title={L.messageTitle(first)} label={L.messageBox} preview={L.messagePreview} holdLabel={L.messageHold} foot={L.messageFoot(first)} max={MAX_MESSAGE} action={sendPortalMessageNowAction.bind(null, p.id, th.id)} fallback={sendPortalMessageAction.bind(null, p.id, th.id)} />
            ) : null}
          </section>
        ))}
      </div>
    </PageShell>
  );
}
