import type { SharedDeal } from "@/lib/partners/deals";
import { PORTAL as P } from "@/lib/content/partner-portal";
import "./deal.css";

/** "2026-12-15" → "Dec 15, 2026" (a calendar date, read the same everywhere). */
export const fmtDay = (ymd: string | null | undefined) => (ymd && /^\d{4}-\d{2}-\d{2}/.test(ymd) ? new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");

/**
 * D108: one shared deal as the agent sees it (and as the loan officer previews it): first name and last initial,
 * the milestones with their dates, the next step and the closing date. Nothing else about the loan.
 */
export default function DealCard({ deal, unread = 0, messageHref, compact = false, id, extra }: { deal: SharedDeal; unread?: number; messageHref?: string | null; compact?: boolean; id?: string; extra?: React.ReactNode }) {
  const D = P.deals;
  const h = `deal-h-${deal.loanId}`;
  return (
    <section className="pp-card pp-deal" aria-labelledby={h} id={id}>
      <div className="pp-deal__head">
        <h2 id={h}>{deal.name}</h2>
        {deal.closed ? <span className="pp-deal__badge pp-deal__badge--done">{P.deals.closedOn(fmtDay(deal.milestones.find((m) => m.key === "closed")?.at) || "").replace(/ $/, "")}</span> : deal.closingOn ? <span className="pp-deal__badge">{D.closing(fmtDay(deal.closingOn))}</span> : null}
      </div>
      {deal.next ? <p className="pp-deal__next">{deal.next}</p> : null}
      {compact ? null : (
        <ol className="pp-steps" aria-label={D.timeline}>
          {deal.milestones.map((m) => (
            <li key={m.key} className={`pp-step pp-step--${m.state}`} aria-current={m.state === "now" ? "step" : undefined}>
              <span className="pp-step__dot" aria-hidden="true" />
              <span className="pp-step__label">{m.label}</span>
              <span className="pp-step__at">{m.state === "next" ? D.notYet : fmtDay(m.at)}</span>
            </li>
          ))}
        </ol>
      )}
      {messageHref || extra ? (
        <div className="mlo-actions">
          {messageHref ? (
            <a className="mlo-btn mlo-btn--ghost" href={messageHref}>
              {D.message}
              {unread ? <span className="pp-count" aria-label={D.unread(unread)}>{unread}</span> : null}
            </a>
          ) : null}
          {extra}
        </div>
      ) : null}
    </section>
  );
}
