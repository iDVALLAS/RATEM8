import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { AGENT_FINDER as F, SOURCE_NAMES, TIER, VENDOR_NAMES, howWeKnow, reasonLine, shortDate } from "@/lib/content/agent-finder";
import { HOLD_COPY } from "@/lib/content/hold";
import { canManageFinder, closingCount, detailsOf, finderBook, finderOn, fromStateFile, fromVendor, readAgent } from "@/lib/finder/service";
import { producerTier } from "@/lib/finder/signals";
import { partnerInviteHref, partnerPortalReady } from "@/lib/finder/partner";
import { portalStatusFor } from "@/lib/partners/health-service";
import { PARTNERS_PAGE, PP_HEALTH } from "@/lib/content/partner-portal";
import type { DetailField } from "@/lib/finder/types";
import { usStateName } from "@/lib/us-states";
import { formatPhone } from "@/lib/contacts/normalize";
import { DESTS } from "../../nav";
import { FlashBox } from "../../MloChrome";
import PageHead from "../../PageHead";
import { ConfirmHold } from "../../hold/ActionPreview";
import { Icon } from "../../icons";
import { addToContactsAction, draftNoteAction, inviteToPortalAction, hideAction, removeAgentAction, removeAgentNowAction, removeDetailAction, showAction } from "../actions";
import "../../mlo.css";
import "../finder.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Agent", robots: { index: false, follow: false } };

const FIELDS: DetailField[] = ["firm", "license", "email", "phone", "city"];
const P = F.profile;
const money = (n: number) => `$${(n / 1e6).toFixed(1)}M`;

/**
 * /mlo/finder/<id> — one agent (D106): what changed, production (from the loan officer's own feed), who they close
 * with (your own loans: "a client of yours", never a name), your connection, and their business contact details,
 * each with its source and date and "Wrong? Remove". Only agents in the viewer's book (an assistant's loan officer's).
 */
export default async function AgentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const owner = v.user ? finderBook(v.user) : null;
  if (!finderOn() || !owner || !/^fa_[A-Za-z0-9_-]{6,40}$/.test(id)) notFound();
  const hit = await readAgent(owner, id).catch(() => null);
  if (!hit) notFound();
  const { agent: a, events } = hit;
  const now = new Date();
  const name = `${a.firstName} ${a.lastName}`.trim();
  const manage = !!v.user && canManageFinder(v.user);
  const tier = producerTier(a);
  const vs = a.vendor;
  const prev = a.vendorPrev;
  const n = closingCount(a);
  const last = [...a.closings].sort((x, y) => y.closedOn.localeCompare(x.closedOn))[0];
  // D113: is this agent in your Agent M8 portal (your book only)?
  const portal = await portalStatusFor(owner, a.contactId).catch(() => null);
  const place = [a.firm, a.city ? `${a.city}${a.state ? `, ${usStateName(a.state) ?? a.state}` : ""}` : a.state ? usStateName(a.state) ?? a.state : null].filter(Boolean).join(" · ");

  return (
    <PageShell>
      <div className="mlo-wrap fd">
        <PageHead eyebrow={<Link href="/mlo/finder">{P.back}</Link>} title={name} sub={place} />
        <FlashBox flash={decodeFlash(sp.f)} />
        <section className="mlo-section">
          <div className="mlo-actions">
            <form action={draftNoteAction.bind(null, a.id)}><button type="submit" className="mlo-btn">{F.card.draft}</button></form>
            {a.contactId ? <Link className="mlo-btn mlo-btn--ghost" href={`/mlo/contacts/${encodeURIComponent(a.contactId)}`}>{F.card.open}</Link> : <form action={addToContactsAction.bind(null, a.id, "profile")}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.add}</button></form>}
            {a.hidden ? <form action={showAction.bind(null, a.id, "profile")}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.showAgain}</button></form> : <form action={hideAction.bind(null, a.id, "profile")}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.notFit}</button></form>}
            {portal && portal.status !== "removed" ? (
              <Link className="mlo-btn mlo-btn--ghost" href={portal.status === "invited" ? partnerInviteHref(a.contactId!) : `/mlo/partners/${encodeURIComponent(portal.id)}`}>{portal.status === "invited" ? PARTNERS_PAGE.resend : PP_HEALTH.portal.open}</Link>
            ) : partnerPortalReady(DESTS) ? <form action={inviteToPortalAction.bind(null, a.id)}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.invite}</button></form> : <span className="fd-soon">{F.card.inviteSoon}</span>}
          </div>
          {fromVendor(a) ? <p className="mlo-note">{P.vendorNote}</p> : fromStateFile(a) ? <p className="mlo-note">{P.stateNote}</p> : null}
        </section>

        <section className="mlo-section" aria-labelledby="fd-changed">
          <h2 id="fd-changed">{P.changed}</h2>
          {events.length ? (
            <>
              <p className="mlo-note">{P.newestFirst}</p>
              <ul className="fd-events">
                {events.map((e) => (
                  <li key={e.id}>
                    <p className="fd-reason__line">{reasonLine(e, now)}</p>
                    <p className="fd-reason__how"><span>{F.card.how}:</span> {howWeKnow(e, now)}</p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mlo-note">{P.nothingChanged}</p>
          )}
        </section>

        <section className="mlo-section" aria-labelledby="fd-prod">
          <h2 id="fd-prod">{P.production}{tier ? <span className="fd-pill">{TIER[tier]}</span> : null}</h2>
          {vs ? (
            <>
              <dl className="fd-dl">
                {vs.buyerUnits !== null ? <><dt>{P.buyer}</dt><dd>{vs.buyerUnits}{prev?.buyerUnits !== null && prev?.buyerUnits !== undefined ? <span className="mlo-note"> (was {prev.buyerUnits})</span> : null}</dd></> : null}
                {vs.sellerUnits !== null ? <><dt>{P.seller}</dt><dd>{vs.sellerUnits}</dd></> : null}
                {vs.buyerVolume ? <><dt>{P.buyerVol}</dt><dd>{money(vs.buyerVolume)}</dd></> : null}
                {vs.sellerVolume ? <><dt>{P.sellerVol}</dt><dd>{money(vs.sellerVolume)}</dd></> : null}
                {Object.keys(vs.loansByType).length ? <><dt>{P.byType}</dt><dd>{Object.entries(vs.loansByType).map(([k, x]) => `${k.length <= 3 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)} ${x}`).join(" · ")}</dd></> : null}
              </dl>
              <p className="mlo-note">{P.from(`your ${VENDOR_NAMES[vs.vendor]} feed`, shortDate(vs.at.slice(0, 10), now))}</p>
            </>
          ) : (
            <p className="mlo-note">{P.productionNone}</p>
          )}
        </section>

        <section className="mlo-section" aria-labelledby="fd-with">
          <h2 id="fd-with">{P.closeWith}</h2>
          <p className="mlo-note">{P.closeWithNote}</p>
          <p><strong>{P.withYou(n)}</strong>{last ? <> · {P.lastWithYou(shortDate(last.closedOn, now))}</> : null}</p>
          <h3>{P.partners}</h3>
          {vs?.partnerLos.length ? (
            <ul className="fd-rest__list">
              {vs.partnerLos.map((l) => <li key={`${l.name}|${l.company}`}><span>{l.name}{l.company ? ` · ${l.company}` : ""}</span><span className="mlo-note">{P.loans(l.loans)}</span></li>)}
            </ul>
          ) : (
            <p className="mlo-note">{P.noPartners}</p>
          )}
        </section>

        <section className="mlo-section" aria-labelledby="fd-conn">
          <h2 id="fd-conn">{P.connection}</h2>
          <p>{a.contactId ? <Link className="cc-tap" href={`/mlo/contacts/${encodeURIComponent(a.contactId)}`}>{P.inContacts}</Link> : P.notInContacts}</p>
          {/* D113: their Agent M8 status, from your own portal. */}
          <p className="fd-portal" data-portal={portal?.status ?? "none"}>
            {PP_HEALTH.portal[portal?.status ?? "none"]}
            {portal && portal.status !== "removed" && portal.status !== "invited" ? <> · <Link className="cc-tap" href={`/mlo/partners/${encodeURIComponent(portal.id)}`}>{PP_HEALTH.portal.open}</Link></> : null}
          </p>
          <h3>{P.sources}</h3>
          <ul className="fd-events">
            {a.sources.map((s) => <li key={s}><p className="fd-reason__line">{SOURCE_NAMES[s].name}</p><p className="fd-reason__how">{SOURCE_NAMES[s].what}</p></li>)}
          </ul>
        </section>

        <section className="mlo-section" id="contact" aria-labelledby="fd-contact">
          <h2 id="fd-contact">{P.contact}</h2>
          <p className="mlo-note">{P.contactNote}</p>
          <ul className="fd-details">
            {FIELDS.flatMap((f) =>
              detailsOf(a, f).map((d) => (
                <li key={`${f}|${d.value}|${d.source}`}>
                  <span className="fd-details__k">{P.fields[f]}</span>
                  <span className="fd-details__v">{f === "phone" && /^\+1\d{10}$/.test(d.value) ? formatPhone(d.value) : d.value}</span>
                  <span className="mlo-note">{SOURCE_NAMES[d.source].badge} · {shortDate(d.at.slice(0, 10), now)}</span>
                  <form action={removeDetailAction.bind(null, a.id, f, d.value)}><button type="submit" className="mlo-btn mlo-btn--ghost" aria-label={P.wrongLabel(d.value)}>{P.wrong}</button></form>
                </li>
              )),
            )}
          </ul>
          {a.vendorRaw ? (
            <details className="fd-rest">
              <summary>{P.raw}</summary>
              <p className="mlo-note">{P.rawNote}</p>
              <dl className="fd-dl">
                {Object.entries(a.vendorRaw).map(([k, x]) => <div key={k} className="fd-dl__row"><dt>{k}</dt><dd>{x}</dd></div>)}
              </dl>
            </details>
          ) : null}
        </section>

        {manage ? (
          <section className="mlo-section">
            <div className="mlo-row-form">
              <ConfirmHold title={P.removeTitle(name)} label={P.removeLabel(name)} trigger={<><Icon name="trash" size={18} /><span>{P.remove}</span></>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" hk={`finder-remove:${a.id}`} action={removeAgentNowAction.bind(null, a.id)} fallback={removeAgentAction.bind(null, a.id)} holdLabel={HOLD_COPY.label.remove}>
                <p>{P.removeBody}</p>
              </ConfirmHold>
            </div>
          </section>
        ) : null}
      </div>
    </PageShell>
  );
}
