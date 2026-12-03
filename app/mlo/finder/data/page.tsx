import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { AGENT_FINDER as F, SOURCE_NAMES, shortDate } from "@/lib/content/agent-finder";
import { HOLD_COPY } from "@/lib/content/hold";
import { canManageFinder, finderBook, finderOn, licensedStates } from "@/lib/finder/service";
import { SOURCES, STATE_FILES, sourceSwitchOn, type Source } from "@/lib/finder/sources";
import { coverageMap, LO_FILE_STATES, type StateCoverage } from "@/lib/finder/coverage";
import { finderStore } from "@/lib/finder/store";
import { fileStatus } from "@/lib/finder/state-run";
import { usStateName } from "@/lib/us-states";
import { FlashBox } from "../../MloChrome";
import PageHead from "../../PageHead";
import { TechSteps } from "../../NotOnYet";
import { AskOwnerButton } from "../../FixIt";
import { ConfirmHold } from "../../hold/ActionPreview";
import { Icon } from "../../icons";
import FinderKeyMaker from "./FinderKeyMaker";
import { removeKeyAction, removeKeyNowAction, reviewRemovalAction } from "../actions";
import "../../mlo.css";
import "../finder.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Where Agent Finder's data comes from", robots: { index: false, follow: false } };

const D = F.data;
const FILES = D.files;

/**
 * /mlo/finder/data — "Where the data comes from" (D106): every source with what it keeps, how often and what it
 * costs; coverage for the loan officer's states (and all 51, folded), never blank; the connection link for their
 * own RETR, MMI or Modex (#connect); how agents can ask to be removed, with the owner's review (#removals); how
 * agents can be reached; and what Agent Finder never does. Technical names sit in the owner's TechSteps.
 * D106.1: the public state files have their own section (#files): on/off, last read, people on it, the terms
 * summary and what the state says, with the owner's steps for each switch.
 */
export default async function FinderData({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const on = finderOn();
  const owner = v.user ? finderBook(v.user) : null;
  const manage = !!v.user && canManageFinder(v.user) && !!owner;
  const keys = owner ? await finderStore().keys(owner).catch(() => []) : [];
  const vendorConnected = keys.length > 0;
  const states = owner ? await licensedStates(owner).catch(() => []) : [];
  const mine = coverageMap(states.length ? states : "all", { vendorConnected });
  const all = coverageMap("all", { vendorConnected });
  const removals = v.owner ? (await finderStore().removals().catch(() => [])).filter((r) => r.status === "review") : [];
  const fileList = SOURCES.filter((s) => s.kind === "state_file");
  const statuses = new Map(await Promise.all(STATE_FILES.map(async (s) => [s.id, await fileStatus(s.id).catch(() => null)] as const)));
  const now = new Date();

  const status = (s: Source) => {
    if (s.kind === "vendor_feed") return keys.some((k) => `vendor_${k.vendor}` === s.id) ? D.status.connected : D.status.connect;
    if (s.reserved) return D.status.coming;
    if (s.envSwitch) return sourceSwitchOn(s) ? D.status.on : D.status.off;
    return D.status.on;
  };
  const row = (c: StateCoverage) => (
    <tr key={c.state}>
      <th scope="row">{usStateName(c.state) ?? c.state}</th>
      <td>{c.rosterOn ? D.ownOn : c.rosterReady ? <Link href="#files">{D.rosterReady}</Link> : D.roster[c.roster]}</td>
      <td>{c.loFileOn ? D.loList.on : c.loReady ? <Link href="#files">{D.loList.ready}</Link> : (LO_FILE_STATES as readonly string[]).includes(c.state) ? D.loList.later : D.loList.none}</td>
      <td>{c.vendor ? D.vendor.on : <Link href="#connect">{D.vendor.off}</Link>}</td>
      <td>{D.ownOn}</td>
      <td><span className={`fd-level fd-level--${c.level}`}>{D.level[c.level]}</span></td>
    </tr>
  );
  const table = (rows: StateCoverage[], caption: string) => (
    <div className="fd-scroll" role="region" aria-label={caption} tabIndex={0}>
      <table className="mlo-table fd-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{D.cols.state}</th>
            <th scope="col">{D.cols.list}</th>
            <th scope="col">{D.cols.lo}</th>
            <th scope="col">{D.cols.vendor}</th>
            <th scope="col">{D.cols.own}</th>
            <th scope="col">{D.cols.level}</th>
          </tr>
        </thead>
        <tbody>{rows.map(row)}</tbody>
      </table>
    </div>
  );

  return (
    <PageShell>
      <div className="mlo-wrap fd">
        <PageHead eyebrow={<Link href="/mlo/finder">{F.profile.back}</Link>} title={D.title} sub={D.sub} />
        <FlashBox flash={decodeFlash(sp.f)} />
        {!on ? (
          <section className="mlo-section">
            <p>{F.off}</p>
            <TechSteps owner={v.owner}><p>{F.offTech}</p></TechSteps>
            {v.owner ? null : <div className="mlo-actions"><AskOwnerButton what="Agent Finder" /></div>}
          </section>
        ) : null}

        <section className="mlo-section" aria-labelledby="fd-src">
          <h2 id="fd-src">{D.sourcesTitle}</h2>
          <ul className="fd-sources">
            {SOURCES.filter((s) => s.kind !== "state_file").map((s) => (
              <li key={s.id} className="fd-source">
                <div className="fd-source__head">
                  <h3>{SOURCE_NAMES[s.id].name}</h3>
                  <span className={`fd-state${status(s) === D.status.on || status(s) === D.status.connected ? " fd-state--on" : ""}`}>{status(s)}</span>
                </div>
                <p>{SOURCE_NAMES[s.id].what}</p>
                <dl className="fd-dl fd-dl--inline">
                  <div className="fd-dl__row"><dt>{D.keeps}</dt><dd>{s.terms.contactFields}</dd></div>
                  <div className="fd-dl__row"><dt>{D.refresh}</dt><dd>{s.terms.refresh}</dd></div>
                  <div className="fd-dl__row"><dt>{D.cost}</dt><dd>{s.terms.cost}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        </section>

        <section className="mlo-section" id="files" aria-labelledby="fd-files">
          <h2 id="fd-files">{FILES.title}</h2>
          <p className="mlo-note">{FILES.sub}</p>
          <ul className="fd-sources">
            {fileList.map((s) => {
              const st = statuses.get(s.id) ?? null;
              const label = status(s);
              return (
                <li key={s.id} className="fd-source" id={`file-${s.id}`}>
                  <div className="fd-source__head">
                    <h3>{SOURCE_NAMES[s.id].name}</h3>
                    <span className={`fd-state${label === D.status.on ? " fd-state--on" : ""}`}>{label}</span>
                  </div>
                  <p>{SOURCE_NAMES[s.id].what}</p>
                  {s.reserved && s.file ? <p className="mlo-note">{FILES.reserved}</p> : null}
                  {s.file && !s.reserved ? (
                    <p className="mlo-note">
                      {st?.checked ? FILES.read(shortDate(st.checked.slice(0, 10), now)) : FILES.notRead}
                      {st?.checked && st.rows !== null ? ` · ${FILES.people(st.rows)}` : ""}
                    </p>
                  ) : null}
                  {st?.status && FILES.lastTry[st.status] ? <p className="mlo-note">{FILES.lastTry[st.status]}</p> : null}
                  <dl className="fd-dl fd-dl--inline">
                    <div className="fd-dl__row"><dt>{D.keeps}</dt><dd>{s.terms.contactFields}</dd></div>
                    <div className="fd-dl__row"><dt>{D.refresh}</dt><dd>{s.terms.refresh}</dd></div>
                    <div className="fd-dl__row"><dt>{D.cost}</dt><dd>{s.terms.cost}</dd></div>
                    {s.terms.stated ? <div className="fd-dl__row"><dt>{FILES.stated}</dt><dd>{s.terms.stated}</dd></div> : null}
                    {s.file ? (
                      <div className="fd-dl__row">
                        <dt>{FILES.publisher}</dt>
                        <dd>
                          <a href={s.file.page} rel="noopener noreferrer" target="_blank">{s.file.publisher}</a> · {FILES.format}: {s.file.format}. {FILES.layout[s.file.layout]}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  {s.envSwitch && s.file && !s.reserved ? (
                    <TechSteps owner={v.owner}>
                      <p>{FILES.tech(s.envSwitch, s.file.everyDays)}</p>
                      <p><code>{s.envSwitch}=&quot;true&quot;</code></p>
                    </TechSteps>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mlo-section" aria-labelledby="fd-states">
          <h2 id="fd-states">{D.statesTitle}</h2>
          <p className="mlo-note">{D.statesNote}</p>
          {!states.length ? <p className="mlo-note">{D.noStates} <Link href="/mlo/welcome">Getting started</Link></p> : null}
          {table(mine, D.statesTitle)}
          <p className="mlo-note">{D.waNote}</p>
          {states.length ? (
            <details className="fd-rest">
              <summary>{D.allStates}</summary>
              {table(all, D.allStates)}
            </details>
          ) : null}
        </section>

        <section className="mlo-section" id="connect" aria-labelledby="fd-connect">
          <h2 id="fd-connect">{D.connectTitle}</h2>
          <p>{D.connectSub}</p>
          {on && manage ? <FinderKeyMaker owner={v.owner} /> : <p className="mlo-note">{owner ? D.assistant : F.basicLogin}</p>}
          <h3>{D.links}</h3>
          {keys.length ? (
            <ul className="fd-rest__list">
              {keys.map((k) => (
                <li key={k.hash} className="fd-hidden-row">
                  <span>{k.label}</span>
                  <span className="mlo-note">{D.lastUsed(k.lastUsedAt ? shortDate(k.lastUsedAt.slice(0, 10), now) : null)}</span>
                  {manage ? (
                    <ConfirmHold title={D.removeLinkTitle(k.label)} label={`${D.removeLink} ${k.label}: opens a preview`} trigger={<><Icon name="trash" size={18} /><span>{D.removeLink}</span></>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" hk={`finder-key:${k.hash.slice(0, 16)}`} action={removeKeyNowAction.bind(null, k.hash)} fallback={removeKeyAction.bind(null, k.hash)} holdLabel={HOLD_COPY.label.remove}>
                      <p>{D.removeLinkBody}</p>
                    </ConfirmHold>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mlo-note">{D.noLinks}</p>
          )}
        </section>

        <section className="mlo-section" id="removals" aria-labelledby="fd-removals">
          <h2 id="fd-removals">{D.removalTitle}</h2>
          <p>{D.removalBody}</p>
          <p><Link href="/agents/remove">{D.removalLink}</Link></p>
          {v.owner ? (
            <>
              <h3>{D.reviewTitle}</h3>
              {removals.length ? (
                <ul className="fd-rest__list">
                  {removals.map((r) => (
                    <li key={r.id} className="fd-hidden-row">
                      <span>{D.reviewRow(usStateName(r.state) ?? r.state, r.licenseHint, shortDate(r.createdAt.slice(0, 10), now))}</span>
                      <form action={reviewRemovalAction.bind(null, r.id, "confirmed")}><button type="submit" className="mlo-btn">{D.reviewKeep}</button></form>
                      <form action={reviewRemovalAction.bind(null, r.id, "rejected")}><button type="submit" className="mlo-btn mlo-btn--ghost">{D.reviewBack}</button></form>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mlo-note">{D.reviewNone}</p>
              )}
            </>
          ) : null}
        </section>

        <section className="mlo-section" aria-labelledby="fd-reach">
          <h2 id="fd-reach">{D.reach.title}</h2>
          <ul className="fd-list">{D.reach.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          <p><Link href="/mlo/rules">Contact rules</Link></p>
        </section>

        <section className="mlo-section" aria-labelledby="fd-never">
          <h2 id="fd-never">{D.neverTitle}</h2>
          <ul className="fd-list">{D.never.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      </div>
    </PageShell>
  );
}
