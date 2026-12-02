import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { teamStore, type Move } from "@/lib/agents/store";
import { AGENTS, AGENT_KEYS } from "@/lib/agents/team";
import { scorecard } from "@/lib/agents/service";
import { snapshot, SET_ASIDE } from "@/lib/agents/business";
import { COACH_SCENARIOS, scenarioById } from "@/lib/agents/practice";
import { Practice } from "../academy/Client";
import { GIFT_RULES } from "@/lib/agents/runner";
import { FlashBox } from "../MloChrome";
import { giftAction, moveDismissAction, moveDoneAction, runNowAction, sendDraftAction } from "./actions";
import { moveModel } from "@/lib/hold/models";
import { moveDismissNowAction, moveSendNowAction } from "../hold-actions";
import PreviewSheet from "../hold/PreviewSheet";
import SendPreview from "../hold/SendPreview";
import HoldInfo from "../hold/HoldInfo";
import type { SendModel } from "../hold/types";
import PageHead from "../PageHead";
import { Icon } from "../icons";
import { AGENTS_HUB, LEADS, SUBS } from "@/lib/content/cc-pages";
import { scoreUsd } from "@/lib/leads/scorecard";
import { conciergeStore } from "@/lib/concierge/store";
import { autonomyOf } from "@/lib/loa/service";
import { loaAutoOn } from "@/lib/loa/autonomy";
import "../mlo.css";
import "./agents.css";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const metadata: Metadata = { title: "AI assistants", robots: { index: false, follow: false } };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }) : "not yet");

function MoveCard({ m, top, model }: { m: Move; top?: boolean; model?: SendModel | null }) {
  const a = AGENTS[m.agent];
  const link = m.loanId ? `/mlo/pipeline/${m.loanId}` : m.contactId ? `/mlo/contacts/${m.contactId}` : m.href ?? null;
  return (
    <li className={`ag-move ag-move--${m.kind} ${top ? "is-top" : ""}`}>
      <div className="ag-move__head">
        <span className={`ag-badge ag-badge--${m.agent}`}>{a.name}</span>
        {m.kind === "send" ? <span className="ag-tag">Sends on its own</span> : m.kind === "draft" ? <span className="ag-tag">Needs your OK</span> : m.kind === "spend" ? <span className="ag-tag">Needs your yes</span> : null}
      </div>
      <p className="ag-move__title">{link ? <Link href={link}>{m.title}</Link> : m.title}</p>
      <p className="ag-move__why">{m.why}</p>
      {m.body && !model ? (
        <details className="ag-msg">
          <summary>{m.channel === "email" ? "The email" : "The text"}{m.subject ? `: ${m.subject}` : ""}</summary>
          <pre>{m.body}</pre>
        </details>
      ) : null}
      {m.note ? <p className="ag-move__note">{m.note}</p> : null}
      <div className="mlo-row-form ag-move__acts">
        {m.agent === "loa" && m.kind === "draft" && m.href ? <Link href={m.href} className="mlo-btn">Review and approve</Link> : null}
        {((m.kind === "draft" && m.agent !== "loa") || m.kind === "send") && model ? (
          // D104: the message opens in a preview (its words, who it goes to, the contact rules' answer); hold to send.
          <PreviewSheet title={model.title} sub={model.sub} label={`${m.kind === "send" ? "Send now" : "Send"}: ${m.title}`} trigger={<><Icon name="send" size={18} /><span>{m.kind === "send" ? "Send now" : "Send"}</span></>} triggerClassName="mlo-btn cc-pv-btn" dataKey={`move:${m.id}`}>
            <SendPreview model={model} action={moveSendNowAction.bind(null, m.id)} fallback={sendDraftAction.bind(null, m.id)} skip={{ action: moveDismissNowAction.bind(null, m.id), fallback: moveDismissAction.bind(null, m.id), label: "Not now" }} />
            <p className="mlo-note"><Link href="/mlo/agents/setup#playbooks">Change the playbook&apos;s words</Link></p>
          </PreviewSheet>
        ) : (m.kind === "draft" && m.agent !== "loa") || m.kind === "send" ? <form action={sendDraftAction.bind(null, m.id)}><button type="submit" className="mlo-btn">{m.kind === "send" ? "Send now" : "Send"}</button></form> : null}
        {m.kind === "spend" && m.gift ? (
          <form action={giftAction.bind(null, m.id)} className="ag-gift">
            <input name="what" className="mlo-input" placeholder={m.gift === "lunch" ? "Where (e.g. lunch at a café)" : "What (e.g. a gift basket)"} aria-label="What it was" required maxLength={80} />
            <input name="dollars" className="mlo-input" inputMode="decimal" placeholder="$" aria-label="What it cost" required />
            <button type="submit" className="mlo-btn">Yes, log it</button>
          </form>
        ) : null}
        {m.kind === "spend" && !m.gift && m.href ? <Link href={m.href} className="mlo-btn">Open and price it</Link> : null}
        {m.kind === "task" || m.kind === "plan" || (m.kind === "spend" && !m.gift) ? <form action={moveDoneAction.bind(null, m.id)}><button type="submit" className="mlo-btn">Done</button></form> : null}
        <form action={moveDismissAction.bind(null, m.id)}><button type="submit" className="mlo-btn mlo-btn--ghost">Not now</button></form>
        {m.kind === "draft" && m.agent !== "loa" ? <Link href="/mlo/agents/setup#playbooks" className="mlo-note">Let it send on its own</Link> : null}
      </div>
    </li>
  );
}

/** /mlo/agents — the Concierge team (D54): the plan, what waits for you, what was sent, and the Coach. */
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ f?: string; practice?: string }> }) {
  const { f, practice } = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  if (!me) {
    return (
      <PageShell>
        <div className="mlo-wrap"><h1 className="tagline text-4xl">{AGENTS_HUB.title}</h1><p className="mlo-note"><Link href="/sign-in">Sign in with your email</Link> to see your AI assistants.</p></div>
      </PageShell>
    );
  }
  const s = await teamStore().settings(me.id);
  const open = await teamStore().moves(me.id, { status: "open", limit: 300 });
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const sent = await teamStore().moves(me.id, { status: "sent", since: weekAgo, limit: 200 });
  const [card, biz] = await Promise.all([scorecard(me), snapshot(me)]);
  const scene = practice ? scenarioById(practice) : null;
  const usd = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
  const top = open.filter((m) => m.kind !== "send").slice(0, 3);
  const rest = open.filter((m) => !top.includes(m));
  const byAgent = (k: string) => open.filter((m) => m.agent === k).length;
  const p = card.plan;
  // D104: each message's preview, with the contact rules' answer for its playbook's purpose.
  const sendable = [...top, ...rest.slice(0, 60)].filter((m) => ((m.kind === "draft" && m.agent !== "loa") || m.kind === "send") && m.body && m.contactId);
  const models = new Map(await Promise.all(sendable.map(async (m) => [m.id, await moveModel(me, m).catch(() => null)] as const)));
  // D76: the hub: each assistant with its on or off.
  const [cs, loa] = await Promise.all([conciergeStore().settings(me.id).catch(() => null), autonomyOf(me.id).catch(() => null)]);
  const loaPaused = !!loa?.pausedUntil && Date.parse(loa.pausedUntil) > Date.now();
  const hub = [
    { key: "concierge", icon: "spark" as const, ...AGENTS_HUB.concierge, on: !!cs?.enabled, state: cs?.enabled ? AGENTS_HUB.on : AGENTS_HUB.off, href: "/mlo/concierge", go: AGENTS_HUB.open },
    { key: "loa", icon: "pipeline" as const, ...AGENTS_HUB.loa, on: !loaPaused, state: loaPaused || !loaAutoOn() ? AGENTS_HUB.paused : AGENTS_HUB.on, href: "/mlo/loa", go: AGENTS_HUB.open },
    { key: "team", icon: "users" as const, ...AGENTS_HUB.team, on: s.enabled, state: s.enabled ? AGENTS_HUB.on : AGENTS_HUB.off, href: s.enabled ? "#team-h" : "/mlo/agents/setup", go: s.enabled ? AGENTS_HUB.open : AGENTS_HUB.setUp },
  ];

  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead k="agents" title={AGENTS_HUB.title} sub={SUBS.agents} />
        <ul className="cc-hub">
          {hub.map((h) => (
            <li key={h.key} className="cc-hub__item">
              <span className="cc-hub__icon" aria-hidden="true"><Icon name={h.icon} size={20} /></span>
              <span className="cc-hub__text">
                <span className="cc-hub__name">{h.name} <span className={`cc-state ${h.on && h.state === AGENTS_HUB.on ? "is-on" : ""}`}>{h.state}</span></span>
                <span className="mlo-note">{h.what}</span>
              </span>
              <Link className="mlo-btn mlo-btn--ghost" href={h.href}>{h.go}</Link>
            </li>
          ))}
        </ul>
        <div className="ag-head">
          <div>
            <h2 className="cc-hub__team" id="team">{AGENTS_HUB.teamHead}</h2>
            <p className="mlo-note">{s.enabled ? `On · last run ${when(s.lastRunAt)} · ${open.length} waiting for you · ${sent.length} sent this week` : "Off. Turn it on in Set up; nothing runs until you do."}</p>
          </div>
          <div className="mlo-row-form">
            {s.enabled ? <form action={runNowAction}><button type="submit" className="mlo-btn">Run now</button></form> : null}
            <Link href="/mlo/agents/setup" className="mlo-btn mlo-btn--ghost">Set up</Link>
          </div>
        </div>
        <FlashBox flash={decodeFlash(f)} />

        {s.enabled ? (
          <>
            <section className="mlo-section" aria-labelledby="top-h">
              <h2 id="top-h" className="text-xl">Today&apos;s top three</h2>
              <p className="mlo-note">From your Chief of Staff and Coach: the three things that most move your business today.</p>
              {top.length ? <ol className="ag-moves">{top.map((m) => <MoveCard key={m.id} m={m} top model={models.get(m.id)} />)}</ol> : <p className="mlo-note" style={{ marginTop: 8 }}>Nothing urgent. Run the team, or add a list in Set up so it can find more business.</p>}
            </section>

            {rest.length ? (
              <section className="mlo-section" aria-labelledby="wait-h">
                <div className="cc-sechead"><h2 id="wait-h" className="text-xl">Waiting for you <span className="mlo-note">· {rest.length}</span></h2><HoldInfo k="moves" size="sm" /></div>
                <ul className="ag-moves">{rest.slice(0, 60).map((m) => <MoveCard key={m.id} m={m} model={models.get(m.id)} />)}</ul>
                {rest.length > 60 ? <p className="mlo-note">And {rest.length - 60} more; finish these first.</p> : null}
              </section>
            ) : null}

            <section className="mlo-section" aria-labelledby="coach-h">
              <h2 id="coach-h" className="text-xl">Your Coach</h2>
              <div className="ag-score">
                <div><strong>{card.talks}</strong><span>conversations{p ? ` of ${p.talksPerWeek}` : ""}</span></div>
                <div><strong>{card.apps}</strong><span>applications{p ? ` of ${p.appsPerWeek}` : ""}</span></div>
                <div><strong>{card.closed}</strong><span>loans closed{p ? ` of ${p.loansPerWeek}` : ""}</span></div>
                <div><strong>{card.partnerTouches}</strong><span>partner touches of {s.goals.partnerTouchesPerWeek}</span></div>
                <div><strong>{card.sentByTeam}</strong><span>sent by your team</span></div>
              </div>
              <p className="mlo-note" style={{ marginTop: 8 }}>The last 7 days. {p ? `Your goal works out to about ${p.loansPerYear} loans a year: ${p.loansPerWeek} closing${p.loansPerWeek === 1 ? "" : "s"}, ${p.appsPerWeek} applications and ${p.talksPerWeek} conversations a week.` : <>Set your income goal in <Link href="/mlo/agents/setup#goals">Set up</Link> and your Coach works it back to weekly numbers.</>}</p>
              <h3 className="ag-sub" id="practice">Practice a call with M8</h3>
              <div className="mlo-row-form">
                {COACH_SCENARIOS.map((x) => <Link key={x.id} href={`/mlo/agents?practice=${x.id}#practice`} className={`mlo-btn ${scene?.id === x.id ? "" : "mlo-btn--ghost"}`}>{x.title}</Link>)}
                <Link href="/mlo/academy" className="mlo-btn mlo-btn--ghost">Next CORE lesson</Link>
              </div>
              {scene ? (
                <div style={{ marginTop: 12 }}>
                  <p className="mlo-note">M8 plays {scene.practice.persona}. Your goal: {scene.practice.tryTo} When you&apos;re done, ask the Coach for feedback.</p>
                  <Practice key={scene.id} sessionId={scene.id} opening={scene.practice.opening} tryTo={scene.practice.tryTo} />
                </div>
              ) : null}
            </section>

            <section className="mlo-section" aria-labelledby="biz-h">
              <h2 id="biz-h" className="text-xl">Your Business Manager · {biz.year} so far</h2>
              <div className="ag-score">
                <div><strong>{usd(biz.incomeCents)}</strong><span>income recorded</span></div>
                <div><strong>{usd(biz.expenseCents)}</strong><span>business expenses</span></div>
                <div><strong>{usd(biz.profitCents)}</strong><span>profit</span></div>
                <div><strong>{usd(biz.setAsideCents)}</strong><span>to set aside for taxes ({Math.round(SET_ASIDE * 100)}%)</span></div>
                <div><strong>{biz.costPerLoanCents === null ? "–" : usd(biz.costPerLoanCents)}</strong><span>cost per closed loan ({biz.loansClosed} closed)</span></div>
              </div>
              <p className="mlo-note" style={{ marginTop: 8 }}>From your <Link href="/mlo/expenses">Expenses</Link> (confirmed entries only{biz.drafts ? `; ${biz.drafts} drafts waiting` : ""}) and your loans. {Math.round(SET_ASIDE * 100)}% of profit is a common starting point for self-employed set-asides, not tax advice: your CPA sets the real number.</p>
              {biz.sources.length ? (
                <div style={{ overflowX: "auto", marginTop: 8 }}>
                  {/* D84: the Lead sources scorecard for the last 90 days (the same numbers as the page). */}
                  <table className="mlo-table">
                    <caption className="sr-only">{AGENTS_HUB.sourcesCaption}</caption>
                    <thead><tr><th scope="col">Lead source</th><th scope="col">Spent</th><th scope="col">Leads</th><th scope="col">You can call</th><th scope="col">Loans closed</th><th scope="col">Per loan</th><th scope="col">Concierge says</th></tr></thead>
                    <tbody>{biz.sources.map((x) => <tr key={x.key}><th scope="row">{x.source}</th><td>{scoreUsd(x.spendCents)}</td><td>{x.leads}</td><td>{x.canCall}{x.sharePct === null ? "" : ` (${x.sharePct}%)`}</td><td>{x.loans}</td><td>{scoreUsd(x.perLoanCents)}</td><td>{x.badge ? LEADS.score.badges[x.badge] : ""}</td></tr>)}</tbody>
                  </table>
                  <p className="mlo-note">{AGENTS_HUB.sourcesNote} <Link href="/mlo/leads">{AGENTS_HUB.sourcesLink}</Link></p>
                </div>
              ) : null}
            </section>

            <section className="mlo-section" aria-labelledby="sent-h">
              <h2 id="sent-h" className="text-xl">Sent by your team this week</h2>
              {sent.length ? (
                <ul className="mlo-list">{sent.slice(0, 40).map((m) => <li key={m.id}><span className={`ag-badge ag-badge--${m.agent}`}>{AGENTS[m.agent].name}</span> {m.contactId ? <Link href={`/mlo/contacts/${m.contactId}`}>{m.title}</Link> : m.title} <span className="mlo-note">· {when(m.updatedAt)}</span></li>)}</ul>
              ) : <p className="mlo-note">Nothing yet. Only playbooks you approve send on their own; everything else waits above.</p>}
            </section>
          </>
        ) : null}

        <section className="mlo-section" aria-labelledby="team-h">
          <h2 id="team-h" className="text-xl">The team</h2>
          <ul className="ag-team">
            {AGENT_KEYS.map((k) => {
              const a = AGENTS[k];
              return (
                <li key={k} className={`ag-agent ${a.ready ? "" : "is-next"}`}>
                  <span className={`ag-badge ag-badge--${k}`}>{a.name}</span>
                  <p className="ag-agent__role">{a.role}{a.ready ? (byAgent(k) ? ` · ${byAgent(k)} waiting` : "") : " · coming next"}</p>
                  <ul>{a.does.map((d) => <li key={d}>{d}</li>)}</ul>
                </li>
              );
            })}
          </ul>
          <p className="mlo-note" style={{ marginTop: 10 }}>Gifts and lunches are your call: each one waits for your yes and is logged. {GIFT_RULES.holiday.split(":")[0]}.</p>
        </section>
      </div>
    </PageShell>
  );
}
