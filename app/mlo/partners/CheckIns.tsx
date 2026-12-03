import Link from "next/link";
import type { CheckIn } from "@/lib/partners/checkins";
import { PP_CHECKIN as C } from "@/lib/content/partner-learn";
import { Icon } from "../icons";
import { snoozeCheckInAction } from "./notes/actions";

/**
 * D112: "Time to check in" — active agents the loan officer hasn't written to in 30 days. "Write to <first>" opens
 * the agent's General thread; "Remind me in 2 weeks" (one tap, bound) moves that reminder. Nothing is sent from here.
 * `home` draws Home's card rows; otherwise the /mlo/partners section's.
 */
export default function CheckIns({ due, home = false }: { due: CheckIn[]; home?: boolean }) {
  if (!due.length) return null;
  const line = (c: CheckIn) => (c.never ? C.never(c.days) : C.quiet(c.days));
  const href = (c: CheckIn) => `/mlo/partners/${encodeURIComponent(c.partnerId)}#general`;
  if (home) {
    return (
      <section id="partner-checkins" aria-labelledby="partner-checkins-h">
        <div className="cc-sechead"><h2 id="partner-checkins-h">{C.homeTitle(due.length)}</h2></div>
        <ol className="cc-list">
          {due.slice(0, 5).map((c) => (
            <li key={c.partnerId} className="cc-row" data-checkin={c.partnerId}>
              <span className="cc-row__icon"><Icon name="message" size={20} /></span>
              <span style={{ minWidth: 0 }}>
                <Link href={href(c)} className="cc-row__title" style={{ color: "inherit", textDecoration: "none" }}>{c.name}</Link>
                <div className="cc-row__why">{line(c)}</div>
              </span>
              <Link className="cc-row__go" href={href(c)} aria-label={C.write(c.first)}>{C.write(c.first)}</Link>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  return (
    <section className="mlo-section" id="check-in" aria-labelledby="pp-ci-h">
      <h2 id="pp-ci-h">{C.heading}</h2>
      <p className="mlo-note">{C.note}</p>
      <ul className="cc-checkins">
        {due.map((c) => (
          <li key={c.partnerId} className="cc-checkin" data-checkin={c.partnerId}>
            <div className="cc-checkin__main">
              <span className="cc-checkin__name">{c.name}</span>
              <span className="cc-checkin__meta">{line(c)}</span>
            </div>
            <div className="mlo-actions">
              <Link className="mlo-btn" href={href(c)}>{C.write(c.first)}</Link>
              <form action={snoozeCheckInAction.bind(null, c.partnerId, "partners")}>
                <button type="submit" className="mlo-btn mlo-btn--ghost" aria-label={`${C.later}: ${c.name}`}>{C.later}</button>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
