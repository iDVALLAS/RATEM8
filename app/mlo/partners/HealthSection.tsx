import Link from "next/link";
import { PP_HEALTH as H } from "@/lib/content/partner-portal";
import { AGENT_FINDER, TIER } from "@/lib/content/agent-finder";
import { HEALTH_NEEDS, needCount, type HealthFacts } from "@/lib/partners/health";
import type { HealthView } from "@/lib/partners/health-service";
import InfoTip from "../InfoTip";
import { inviteToPortalAction } from "../finder/actions";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }) : "");
const partnerHref = (id: string, anchor?: string) => `/mlo/partners/${encodeURIComponent(id)}${anchor ? `#${anchor}` : ""}`;

/** D113: one partner's planning facts (the list on /mlo/partners and the partner's own page). Never shown to the agent. */
export function HealthFactsList({ f }: { f: HealthFacts }) {
  return (
    <dl className="pp-facts pp-health__facts">
      <div><dt>{H.facts.shared}</dt><dd>{f.sharedOpen}</dd></div>
      <div><dt>{H.facts.buyers}</dt><dd>{H.facts.buyersLine(f.buyersSent, f.buyersYes)}</dd></div>
      <div><dt>{H.facts.closed}</dt><dd>{H.facts.closedLine(f.closedTogether)}</dd></div>
      <div><dt>{H.facts.lastContact}</dt><dd>{f.lastContact ? day(f.lastContact) : H.facts.never}</dd></div>
      <div><dt>{H.facts.lastSeen}</dt><dd>{f.lastSeenAt ? day(f.lastSeenAt) : H.facts.notSignedIn}</dd></div>
      {f.moved || f.quiet ? (
        <div>
          <dt>{H.facts.finder}</dt>
          <dd>
            {[f.moved, f.quiet].filter(Boolean).map((n) => (
              <p key={n!.line} className="pp-health__finder">{n!.line}<span className="pp-health__how">{n!.how}</span></p>
            ))}
            {f.finderAgentId ? <Link className="cc-tap" href={`/mlo/finder/${encodeURIComponent(f.finderAgentId)}`}>{H.facts.openFinder}</Link> : null}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * D113: /mlo/partners#health — what needs you (counts and names, each a link to the place to act), each partner's
 * facts in alphabetical order, and Agent Finder's producers who aren't in the portal yet. The loan officer's only.
 */
export default function HealthSection({ view, canInvite }: { view: HealthView; canInvite: boolean }) {
  const rows = view.rows.filter((r) => r.status === "active" || r.status === "paused");
  const n = needCount(view.needs);
  return (
    <section className="mlo-section" id="health" aria-labelledby="pp-health-h">
      <div className="pp-health__head">
        <h2 id="pp-health-h">{H.heading}</h2>
        <InfoTip label={H.infoLabel} title={H.heading} size="sm"><p>{H.info}</p></InfoTip>
      </div>
      <p className="mlo-note">{H.note}</p>

      <h3 className="pp-health__sub">{H.needsHeading}</h3>
      {n ? (
        <ul className="pp-needs">
          {HEALTH_NEEDS.filter((k) => view.needs[k].length).map((k) => (
            <li key={k} className="pp-need" data-need={k}>
              <span className="pp-need__label">{H.need[k]} <span className="pp-need__n">({view.needs[k].length})</span></span>
              <span className="pp-need__who">
                {view.needs[k].map((r) => (
                  <Link key={r.partnerId} className="cc-tap" href={partnerHref(r.partnerId, H.needAnchor[k])}>{r.name}</Link>
                ))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mlo-note">{H.allClear}</p>
      )}

      <h3 className="pp-health__sub">{H.eachHeading}</h3>
      {rows.length ? (
        <>
          <p className="mlo-note">{H.eachNote}</p>
          <ul className="pp-list">
            {rows.map((f) => (
              <li key={f.partnerId} className="pp-row pp-row--health" data-health={f.partnerId}>
                <div className="pp-row__main">
                  <span className="pp-row__name"><Link className="cc-tap" href={partnerHref(f.partnerId)}>{f.name}</Link></span>
                  <HealthFactsList f={f} />
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mlo-note">{H.noPartners}</p>
      )}

      {canInvite && view.producers.length ? (
        <>
          <h3 className="pp-health__sub" id="producers">{H.producersHeading}</h3>
          <p className="mlo-note">{H.producersNote}</p>
          <ul className="pp-list">
            {view.producers.map((a) => (
              <li key={a.agentId} className="pp-row" data-producer={a.agentId}>
                <div className="pp-row__main">
                  <span className="pp-row__name"><Link className="cc-tap" href={`/mlo/finder/${encodeURIComponent(a.agentId)}`}>{a.name}</Link></span>
                  <span className="pp-row__meta"><span>{TIER[a.tier]}</span>{a.firm ? <span>{a.firm}</span> : null}</span>
                </div>
                <div className="pp-row__acts">
                  <form action={inviteToPortalAction.bind(null, a.agentId)}>
                    <button type="submit" className="mlo-btn" aria-label={`${AGENT_FINDER.card.invite}: ${a.name}`}>{AGENT_FINDER.card.invite}</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
          <p className="mlo-note"><Link className="cc-tap" href="/mlo/finder">{H.producersMore}</Link></p>
        </>
      ) : null}
    </section>
  );
}
