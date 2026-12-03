import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { AGENT_FINDER as F } from "@/lib/content/agent-finder";
import { finderBook, finderOn, readBook, syncIfStale } from "@/lib/finder/service";
import { finderMode } from "@/lib/finder/mode";
import { rankAgents, scoreAgent, type Group, type Ranked } from "@/lib/finder/rank";
import { partnerPortalReady } from "@/lib/finder/partner";
import { usStateName } from "@/lib/us-states";
import { DESTS } from "../nav";
import { FlashBox } from "../MloChrome";
import PageHead from "../PageHead";
import { TechSteps } from "../NotOnYet";
import { AskOwnerButton } from "../FixIt";
import { portalStatuses } from "@/lib/partners/health-service";
import { EveryoneElse, ExampleBanner, Headline, HiddenList, MoreToLook, RankedList, exampleView, type CardCtx, type FinderView } from "./FinderSections";
import "../mlo.css";
import "./finder.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Agent Finder", robots: { index: false, follow: false } };

const SHOWS = ["all", "partner", "reloc", "prod", "more"] as const;
type Show = (typeof SHOWS)[number];

/**
 * /mlo/finder — Agent Finder (D106): who to approach this week. The book is brought up to date on view when it's
 * more than 10 minutes old (lib/finder/service.ts `syncIfStale`), then ranked (lib/finder/rank.ts). Example mode
 * until the book has an agent or a vendor feed (lib/finder/mode.ts); example and real are never mixed.
 * Filters are plain links: `?show=` a priority, `?state=`, `?known=1` (agents you already know), `?hidden=1`.
 */
export default async function AgentFinder({ searchParams }: { searchParams: Promise<{ f?: string; show?: string; state?: string; known?: string; hidden?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const flash = decodeFlash(sp.f);
  const head = <PageHead k="agentfinder" title={F.title} sub={F.sub} how={<>{F.how.map((p) => <p key={p}>{p}</p>)}<p><Link className="cc-tap" href="/mlo/finder/data">{F.dataLink}</Link></p></>} />;

  if (!finderOn()) {
    return (
      <PageShell>
        <div className="mlo-wrap fd">
          {head}
          <section className="mlo-section">
            <p>{F.off}</p>
            <TechSteps owner={v.owner}><p>{F.offTech}</p></TechSteps>
            {v.owner ? null : <div className="mlo-actions"><AskOwnerButton what="Agent Finder" /></div>}
          </section>
        </div>
      </PageShell>
    );
  }

  const owner = v.user ? finderBook(v.user) : null;
  const now = new Date();
  if (owner) await syncIfStale(owner, now).catch(() => false);
  const book = owner ? await readBook(owner).catch(() => null) : null;
  const mode = finderMode({ agents: book?.agents ?? [], vendorConnected: !!book?.vendorConnected });
  const example = mode === "example";
  const show: Show = (SHOWS as readonly string[]).includes(sp.show ?? "") ? (sp.show as Show) : "all";
  const known = sp.known === "1";
  const states = [...new Set((book?.agents ?? []).map((a) => a.state).filter((s): s is string => !!s))].sort();
  const state = sp.state && states.includes(sp.state) ? sp.state : null;

  let view: FinderView;
  if (example || !book) view = exampleView();
  else {
    const agents = book.agents.filter((a) => (!state || a.state === state) && (!known || !!a.contactId || a.closings.length > 0));
    view = { ...rankAgents(agents, book.events, now), now };
  }
  const items: Ranked[] = show === "all" ? view.list : [...view.list, ...view.rest].filter((r) => r.groups.includes(show as Group));
  const hidden = !example && book && sp.hidden === "1" ? book.agents.filter((a) => a.hidden).map((a) => scoreAgent(a, book.events.get(a.id) ?? [], now)) : null;
  const hiddenCount = !example && book ? book.agents.filter((a) => a.hidden).length : 0;

  const qs = (o: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const all = { show: show === "all" ? null : show, state, known: known ? "1" : null, ...o };
    for (const [k, x] of Object.entries(all)) if (x) p.set(k, x);
    const s = p.toString();
    return `/mlo/finder${s ? `?${s}` : ""}`;
  };
  // D113: who is already in your Agent M8 portal (the card links to them instead of inviting again).
  const portal = !example && owner ? await portalStatuses(owner).catch(() => undefined) : undefined;
  const ctx: CardCtx = { example, now: view.now, portalReady: partnerPortalReady(DESTS), from: qs({}), portal };

  return (
    <PageShell>
      <div className="mlo-wrap fd">
        {head}
        <FlashBox flash={flash} />
        {!v.user ? <section className="mlo-section"><p className="mlo-note">{F.basicLogin} <Link href="/sign-in">Sign in</Link></p></section> : null}
        {v.user && !owner ? <section className="mlo-section"><p className="mlo-note">{F.noBook} <Link href="/mlo/team">People &amp; roles</Link></p></section> : null}
        {example ? <ExampleBanner /> : null}
        {hidden ? (
          <HiddenList items={hidden} />
        ) : (
          <>
            <Headline view={view} example={example} />
            {example ? null : (
              <nav className="fd-filters" aria-label={F.filters.label}>
                <div className="cc-tabs-inline">
                  {SHOWS.map((s) => (
                    <Link key={s} href={qs({ show: s === "all" ? null : s })} aria-current={s === show ? "page" : undefined}>{F.filters[s]}</Link>
                  ))}
                </div>
                <div className="cc-tabs-inline">
                  {states.length > 1 ? (
                    <>
                      <Link href={qs({ state: null })} aria-current={!state ? "page" : undefined}>{F.filters.anyState}</Link>
                      {states.map((s) => <Link key={s} href={qs({ state: s })} aria-current={s === state ? "page" : undefined}>{usStateName(s) ?? s}</Link>)}
                    </>
                  ) : null}
                  <Link href={qs({ known: known ? null : "1" })} aria-current={known ? "page" : undefined}>{F.filters.known}</Link>
                  {hiddenCount ? <Link href="/mlo/finder?hidden=1">{F.filters.hidden(hiddenCount)}</Link> : null}
                </div>
              </nav>
            )}
            {!example && book && !book.agents.length ? <section className="mlo-section"><p className="mlo-note">{F.empty} <Link href="/mlo/finder/data#connect">{F.example.connect}</Link></p></section> : null}
            <RankedList items={items} ctx={ctx} title={F.rankedTitle} count={F.count(items.length)} />
            {show === "all" ? <MoreToLook view={view} example={example} /> : null}
            {show === "all" ? <EveryoneElse rest={view.rest} example={example} /> : null}
          </>
        )}
        <section className="mlo-section">
          <div className="mlo-actions"><Link className="mlo-btn mlo-btn--ghost" href="/mlo/finder/data">{F.dataLink}</Link></div>
        </section>
      </div>
    </PageShell>
  );
}
