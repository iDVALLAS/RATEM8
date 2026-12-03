/**
 * app/mlo/finder/FinderSections.tsx — the pieces of Agent Finder's main page (D106). Server components.
 *
 * Example mode (like D82): while a book has no agents and no vendor feed, the whole page shows invented agents
 * from lib/finder/examples.ts, each card marked EXAMPLE, buttons disabled and never links. Real and example cards
 * are never mixed: the page passes one book or the other. This is the only file that may import the examples
 * (lib/finder/finder.test.ts checks).
 */
import Link from "next/link";
import { EXAMPLE_NOW, exampleBook } from "@/lib/finder/examples";
import { GROUP_OF, headlineCounts, rankAgents, type Group, type Ranked } from "@/lib/finder/rank";
import { closingCount } from "@/lib/finder/service";
import type { FinderEvent } from "@/lib/finder/types";
import { AGENT_FINDER as F, KIND_CHIP, SOURCE_NAMES, TIER, howWeKnow, reasonLine, shortDate } from "@/lib/content/agent-finder";
import { usStateName } from "@/lib/us-states";
import { PP_HEALTH } from "@/lib/content/partner-portal";
import { addToContactsAction, draftNoteAction, hideAction, inviteToPortalAction, showAction } from "./actions";

export type CardCtx = {
  example: boolean;
  now: Date;
  /** Agent M8 (D107) is in this build: the invite is a link; else it says "coming soon". */
  portalReady: boolean;
  /** Where a button sends you back to (the list with its filters). */
  from: string;
  /** D113: agents already in your Agent M8 portal, by their contact (your book only). */
  portal?: ReadonlyMap<string, { id: string; status: string }>;
};

export type FinderView = { list: Ranked[]; rest: Ranked[]; now: Date };

/** The example book, ranked as it would be on its own day. */
export function exampleView(): FinderView {
  const { agents, events } = exampleBook();
  return { ...rankAgents(agents, events, EXAMPLE_NOW), now: EXAMPLE_NOW };
}

const initials = (r: Ranked) => `${r.agent.firstName[0] ?? ""}${r.agent.lastName[0] ?? ""}`.toUpperCase() || "?";
const place = (r: Ranked) => [r.agent.firm, r.agent.city ? `${r.agent.city}${r.agent.state ? `, ${usStateName(r.agent.state) ?? r.agent.state}` : ""}` : r.agent.state ? usStateName(r.agent.state) ?? r.agent.state : null].filter(Boolean).join(" · ");
const name = (r: Ranked) => `${r.agent.firstName} ${r.agent.lastName}`.trim();
/** The label for the change that put this agent in this priority (not always the card's lead reason). */
const chipFor = (r: Ranked, g: Group) => {
  const e = r.events.find((x) => GROUP_OF[x.kind] === g) ?? r.top;
  return e ? KIND_CHIP[e.kind] : "";
};

export function ExampleBanner() {
  return (
    <section className="mlo-section fd-example" aria-label={F.example.tag}>
      <p><span className="fd-tag">{F.example.tag}</span> {F.example.banner}</p>
      <div className="mlo-actions">
        <Link className="mlo-btn" href="/mlo/finder/data#connect">{F.example.connect}</Link>
        <Link className="mlo-btn mlo-btn--ghost" href="/mlo/contacts/import">{F.example.import}</Link>
        <Link className="mlo-btn mlo-btn--ghost" href="/mlo/finder/data">{F.example.start}</Link>
      </div>
    </section>
  );
}

/** The three priorities at the top (and how many each holds), each a way into the list. */
export function Headline({ view, example }: { view: FinderView; example: boolean }) {
  const all = [...view.list, ...view.rest];
  const c = headlineCounts(all);
  const top = (g: Group) => all.filter((r) => r.groups.includes(g)).slice(0, 3);
  const card = (g: "partner" | "reloc" | "prod", n: number) => {
    const h = F.heads[g];
    return (
      <article className="fd-prio" aria-labelledby={`fd-prio-${g}`}>
        <p className="fd-prio__k">{h.prio}</p>
        <h2 id={`fd-prio-${g}`} className="fd-prio__title"><span className="fd-prio__n">{n}</span> {h.title}</h2>
        <p className="fd-prio__lead">{h.lead}</p>
        {g === "prod" && c.pairing ? <p className="fd-prio__pair">{F.heads.pairing(c.pairing)}</p> : null}
        {top(g).length ? (
          <ul className="fd-prio__list">
            {top(g).map((r) => (
              <li key={r.agent.id}>
                <span className="fd-prio__who">{name(r)}</span>
                <span className="fd-prio__why">{g === "prod" && r.tier ? TIER[r.tier] : chipFor(r, g)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mlo-note">{F.heads.none}</p>
        )}
        {example || !n ? (
          <span className="mlo-btn mlo-btn--ghost fd-prio__go" aria-disabled="true">{F.heads.see(n)}</span>
        ) : (
          <Link className="mlo-btn mlo-btn--ghost fd-prio__go" href={`/mlo/finder?show=${g}#ranked`}>{F.heads.see(n)}</Link>
        )}
      </article>
    );
  };
  return (
    <section className="fd-prios" aria-label="This week's priorities">
      {card("partner", c.partner)}
      {card("reloc", c.reloc)}
      {card("prod", c.prod)}
    </section>
  );
}

function Stats({ r }: { r: Ranked }) {
  const v = r.agent.vendor;
  const n = closingCount(r.agent);
  const items: string[] = [];
  if (v?.buyerUnits !== null && v?.buyerUnits !== undefined) items.push(F.card.deals(v.buyerUnits), F.card.months12);
  if (v?.buyerVolume) items.push(F.card.volume(v.buyerVolume / 1e6));
  if (n) items.push(F.card.closed(n));
  if (!items.length && !r.tier && !r.pairing) return null;
  return (
    <p className="fd-stats">
      {items.map((x) => <span key={x}>{x}</span>)}
      {r.tier ? <span className="fd-pill">{TIER[r.tier]}</span> : null}
      {r.pairing ? <span className="fd-pill fd-pill--hi">{F.card.pairing}</span> : null}
    </p>
  );
}

function Reason({ e, now }: { e: FinderEvent; now: Date }) {
  return (
    <div className="fd-reason">
      <p className="fd-reason__chip">{KIND_CHIP[e.kind]}</p>
      <p className="fd-reason__line">{reasonLine(e, now)}</p>
      <p className="fd-reason__how"><span>{F.card.how}:</span> {howWeKnow(e, now)}</p>
    </div>
  );
}

/** One agent: why now, how we know, the sources, and what you can do (nothing sends from here). */
export function AgentCard({ r, rank, ctx }: { r: Ranked; rank: number; ctx: CardCtx }) {
  const n = name(r);
  const id = r.agent.id;
  const others = r.events.filter((e) => e !== r.top && e.kind !== "status_change" && e.kind !== "disappeared").slice(0, 2);
  const off = ctx.example;
  const pp = !off && r.agent.contactId ? ctx.portal?.get(r.agent.contactId) : undefined;
  return (
    <li className="fd-card" data-agent={off ? undefined : id}>
      <div className="fd-card__top">
        <span className="fd-av" aria-hidden="true">{initials(r)}</span>
        <div className="fd-card__who">
          <p className="fd-card__rank">{F.card.rank(rank)}{off ? <span className="fd-tag">{F.example.tag}</span> : null}</p>
          <h3 className="fd-card__name">{off ? n : <Link href={`/mlo/finder/${encodeURIComponent(id)}`} aria-label={F.card.profile(n)}>{n}</Link>}</h3>
          <p className="fd-card__place">{place(r)}</p>
          {off ? <p className="fd-card__ex">{F.example.line}</p> : null}
        </div>
        <p className="fd-fit"><strong>{r.score}</strong><span>{F.card.fit}</span></p>
      </div>
      {r.top ? <Reason e={r.top} now={ctx.now} /> : r.tier ? <div className="fd-reason"><p className="fd-reason__chip">{TIER[r.tier]}</p><p className="fd-reason__line">{F.heads.prod.lead}</p><p className="fd-reason__how"><span>{F.card.how}:</span> {r.agent.vendor ? howWeKnowVendor(r, ctx.now) : ""}</p></div> : null}
      <Stats r={r} />
      {others.length ? (
        <ul className="fd-more">
          {others.map((e) => <li key={e.id}>{reasonLine(e, ctx.now)}</li>)}
        </ul>
      ) : null}
      <ul className="fd-srcs" aria-label="Where we found them">
        {r.agent.sources.map((s) => <li key={s}>{SOURCE_NAMES[s].badge}</li>)}
        {[...new Set(r.events.map((e) => e.source))].filter((s) => !r.agent.sources.includes(s)).map((s) => <li key={`e-${s}`}>{SOURCE_NAMES[s].badge}</li>)}
      </ul>
      <div className="mlo-actions fd-acts">
        {off ? (
          <>
            <button type="button" className="mlo-btn" disabled>{F.card.draft}</button>
            <button type="button" className="mlo-btn mlo-btn--ghost" disabled>{F.card.add}</button>
            <button type="button" className="mlo-btn mlo-btn--ghost" disabled>{F.card.notFit}</button>
          </>
        ) : (
          <>
            <form action={draftNoteAction.bind(null, id)}><button type="submit" className="mlo-btn">{F.card.draft}</button></form>
            {r.agent.contactId ? (
              <Link className="mlo-btn mlo-btn--ghost" href={`/mlo/contacts/${encodeURIComponent(r.agent.contactId)}`}>{F.card.open}</Link>
            ) : (
              <form action={addToContactsAction.bind(null, id, ctx.from)}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.add}</button></form>
            )}
            <form action={hideAction.bind(null, id, ctx.from)}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.notFit}</button></form>
            {pp && pp.status !== "removed" ? (
              <Link className="mlo-btn mlo-btn--ghost" href={`/mlo/partners/${encodeURIComponent(pp.id)}`} aria-label={`${PP_HEALTH.portal.open}: ${n}`}>{PP_HEALTH.portal[pp.status] ?? PP_HEALTH.portal.active}</Link>
            ) : ctx.portalReady ? <form action={inviteToPortalAction.bind(null, id)}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.invite}</button></form> : <span className="fd-soon">{F.card.inviteSoon}</span>}
          </>
        )}
      </div>
    </li>
  );
}

function howWeKnowVendor(r: Ranked, now: Date) {
  const v = r.agent.vendor!;
  return `Your ${v.vendor.toUpperCase() === "MODEX" ? "Modex" : v.vendor.toUpperCase()} feed, ${shortDate(v.at.slice(0, 10), now)}: ${v.buyerUnits ?? 0} buyer deals in 12 months.`;
}

export function RankedList({ items, ctx, title, count }: { items: Ranked[]; ctx: CardCtx; title: string; count: string }) {
  return (
    <section className="mlo-section" id="ranked" aria-labelledby="fd-ranked">
      <h2 id="fd-ranked">{title}</h2>
      <p className="mlo-note">{count}</p>
      {items.length ? (
        <ol className="fd-cards">
          {items.map((r, i) => <AgentCard key={r.agent.id} r={r} rank={i + 1} ctx={ctx} />)}
        </ol>
      ) : (
        <p className="mlo-note">{F.heads.none}</p>
      )}
    </section>
  );
}

/** Quiet partners, new partners and new licensees: worth a look, below the three priorities. */
export function MoreToLook({ view, example }: { view: FinderView; example: boolean }) {
  const all = [...view.list, ...view.rest];
  const c = headlineCounts(all);
  const tile = (k: "dormant" | "newPartner" | "newLicensee", n: number, kind: string) => {
    const m = F.more[k];
    const who = all.filter((r) => r.events.some((e) => e.kind === kind)).slice(0, 4);
    return (
      <article className="fd-tile" key={k}>
        <h3><span className="fd-prio__n">{n}</span> {m.title}</h3>
        <p className="mlo-note">{m.why}</p>
        {who.length ? <p className="fd-tile__who">{who.map((r) => name(r)).join(" · ")}</p> : null}
        {example || !n ? <span className="mlo-btn mlo-btn--ghost" aria-disabled="true">{F.heads.see(n)}</span> : <Link className="mlo-btn mlo-btn--ghost" href={`/mlo/finder?show=more#ranked`}>{F.heads.see(n)}</Link>}
      </article>
    );
  };
  return (
    <section className="mlo-section" aria-labelledby="fd-more">
      <h2 id="fd-more">{F.moreTitle}</h2>
      <div className="fd-tiles">
        {tile("dormant", c.dormant, "dormant_partner")}
        {tile("newPartner", c.newPartner, "new_partner")}
        {tile("newLicensee", c.newLicensee, "new_licensee")}
      </div>
    </section>
  );
}

/** Everyone with nothing new, folded, by name (the first 50). */
export function EveryoneElse({ rest, example }: { rest: Ranked[]; example: boolean }) {
  if (!rest.length) return null;
  const shown = [...rest].sort((a, b) => `${a.agent.lastName} ${a.agent.firstName}`.localeCompare(`${b.agent.lastName} ${b.agent.firstName}`)).slice(0, F.rest.shown);
  return (
    <section className="mlo-section">
      <details className="fd-rest">
        <summary>{F.rest.title} <span className="mlo-note">· {F.rest.note(rest.length)}</span></summary>
        <ul className="fd-rest__list">
          {shown.map((r) => (
            <li key={r.agent.id}>
              {example ? <span>{name(r)}</span> : <Link href={`/mlo/finder/${encodeURIComponent(r.agent.id)}`}>{name(r)}</Link>}
              <span className="mlo-note">{place(r)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/** "Not a fit": the hidden agents, each with Show again. */
export function HiddenList({ items }: { items: Ranked[] }) {
  return (
    <section className="mlo-section" id="ranked" aria-labelledby="fd-hidden">
      <h2 id="fd-hidden">{F.filters.hidden(items.length)}</h2>
      <p><Link href="/mlo/finder">{F.filters.back}</Link></p>
      {items.length ? (
        <ul className="fd-rest__list">
          {items.map((r) => (
            <li key={r.agent.id} className="fd-hidden-row">
              <Link href={`/mlo/finder/${encodeURIComponent(r.agent.id)}`}>{name(r)}</Link>
              <span className="mlo-note">{place(r)}</span>
              <form action={showAction.bind(null, r.agent.id, undefined)}><button type="submit" className="mlo-btn mlo-btn--ghost">{F.card.showAgain}</button></form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mlo-note">{F.heads.none}</p>
      )}
    </section>
  );
}
