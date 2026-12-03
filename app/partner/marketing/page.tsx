import type { Metadata } from "next";
import Link from "next/link";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import { dollars, piecesForAgent } from "@/lib/partners/comarketing";
import { splitOf } from "@/lib/partners/respa";
import { COMARKETING_KINDS } from "@/lib/partners/store";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";
import { suggestPieceAction } from "./actions";
import "./marketing.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: M.title };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

/**
 * /partner/marketing — D111: the agent's co-marketing with this loan officer: the plans sent to them (agree on each
 * plan's own page) and the ideas, each with "Suggest it" (a fixed line in Messages; the loan officer starts the plan).
 */
export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  const ws = v.current;
  if (!ws) return <NotAvailable signedIn />;
  const { ok, err } = await searchParams;
  const plans = await piecesForAgent(ws.partner);
  return (
    <PortalShell ws={v} active="more">
      <h1>{M.title}</h1>
      <p className="pp-lede">{M.agentLede(ws.loFirst)}</p>
      {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{ok.slice(0, 200)}</div> : null}
      {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
      <section className="pp-card" aria-labelledby="pp-cm-plans-h">
        <h2 id="pp-cm-plans-h">{M.agentPlans}</h2>
        {plans.length ? (
          <ul className="pp-plans">
            {plans.map((x) => {
              const s = splitOf(x);
              return (
                <li key={x.id} className="pp-plan" data-plan={x.id} data-status={x.status}>
                  <div className="pp-plan__main">
                    <span className="pp-plan__name">{x.title}</span>
                    <span className="pp-plan__meta">{M.statusAgentView[x.status]} · {day(x.updatedAt)}{s.totalCents ? ` · ${M.totalsAgentView(dollars(s.totalCents), dollars(s.agentCents), dollars(s.loCents))}` : ""}</span>
                  </div>
                  <Link className="pp-plan__go" href={`/partner/marketing/${encodeURIComponent(x.id)}`}>{M.open}</Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="pp-note">{M.agentNone}</p>
        )}
      </section>
      <section aria-labelledby="pp-cm-ideas-h" className="pp-card">
        <h2 id="pp-cm-ideas-h">{M.ideasHeading}</h2>
        <p className="pp-note">{M.rule}</p>
        <ul className="pp-ideas">
          {COMARKETING_KINDS.map((k) => (
            <li key={k} className="pp-idea" data-idea={k}>
              <p className="pp-idea__name">{M.kinds[k].label}</p>
              <p className="pp-idea__what">{M.kinds[k].what}</p>
              <form action={suggestPieceAction.bind(null, k)}>
                <button type="submit" className="mlo-btn mlo-btn--ghost" aria-label={`${M.suggest(ws.loFirst)}: ${M.kinds[k].label}`}>{M.suggest(ws.loFirst)}</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </PortalShell>
  );
}
