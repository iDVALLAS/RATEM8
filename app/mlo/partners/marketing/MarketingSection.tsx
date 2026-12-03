import Link from "next/link";
import type { User } from "@/lib/accounts/store";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import { dollars, piecesFor } from "@/lib/partners/comarketing";
import { splitOf } from "@/lib/partners/respa";
import { COMARKETING_KINDS } from "@/lib/partners/store";
import { startPieceAction } from "./actions";
import "@/app/partner/marketing/marketing.css";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

/**
 * D111: the #marketing section on a partner's page: the ideas (one tap starts a draft with the kind's lines and
 * words; nothing reaches the agent) and every plan with them. Assistants see the plans only.
 */
export default async function MarketingSection({ actor, partnerId, first, removed }: { actor: User; partnerId: string; first: string; removed: boolean }) {
  const plans = await piecesFor(actor, partnerId);
  const mayStart = actor.role !== "assistant" && !removed;
  return (
    <section className="mlo-section" id="marketing" aria-labelledby="pp-cm-h">
      <h2 id="pp-cm-h">{M.title}</h2>
      <p className="mlo-note">{M.sectionNote(first)}</p>
      {plans.length ? (
        <>
          <h3 className="pp-sub">{M.planned}</h3>
          <ul className="pp-plans">
            {plans.map((x) => {
              const s = splitOf(x);
              return (
                <li key={x.id} className="pp-plan" data-plan={x.id} data-status={x.status}>
                  <div className="pp-plan__main">
                    <span className="pp-plan__name">{x.title}</span>
                    <span className="pp-plan__meta">{M.status[x.status]} · {day(x.updatedAt)}{s.totalCents ? ` · ${M.totals(dollars(s.totalCents), dollars(s.loCents), dollars(s.agentCents))}` : ""}</span>
                  </div>
                  <Link className="pp-plan__go" href={`/mlo/partners/marketing/${encodeURIComponent(x.id)}`}>{M.open}</Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="mlo-note">{M.none}</p>
      )}
      {mayStart ? (
        <>
          <h3 className="pp-sub">{M.ideasHeading}</h3>
          <p className="mlo-note">{M.ideasNote}</p>
          <ul className="pp-ideas">
            {COMARKETING_KINDS.map((k) => (
              <li key={k} className="pp-idea" data-idea={k}>
                <p className="pp-idea__name">{M.kinds[k].label}</p>
                <p className="pp-idea__what">{M.kinds[k].what}</p>
                <form action={startPieceAction.bind(null, partnerId, k)}>
                  <button type="submit" className="mlo-btn mlo-btn--ghost" aria-label={`${M.plan}: ${M.kinds[k].label}`}>{M.plan}</button>
                </form>
              </li>
            ))}
          </ul>
        </>
      ) : actor.role === "assistant" ? (
        <p className="mlo-note">{M.assistant}</p>
      ) : null}
    </section>
  );
}
