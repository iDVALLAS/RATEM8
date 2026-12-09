import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { CONFIG, mloById } from "@/lib/config";
import { companyOfMlo, singleCompany } from "@/lib/accounts/company";
import { textSender } from "@/lib/texting/service";
import { firstDay, liveStatus, pilotOn, refOf, reportsFor } from "@/lib/pilot/service";
import { REPORT_KINDS, REPORT_STATUS } from "@/lib/pilot/store";
import FirstDay from "../FirstDay";
import { ReportForm } from "../ReportProblem";
import { firstDayAction } from "../pilot-actions";
import { companyDetails } from "@/lib/accounts/company";
import { decodeFlash } from "@/lib/mlo/flash";
import { FlashBox } from "../MloChrome";
import PageHead from "../PageHead";
import { words } from "@/lib/content/cc-pages";
import { myLinks } from "@/lib/registry/links";
import { MY_LINKS as L } from "@/lib/content/my-links";
import { FIX, LIVE_FIX } from "@/lib/content/status-fixes";
import { TechSteps } from "../NotOnYet";
import { AskOwnerButton } from "../FixIt";
import LinkRow from "./LinkRow";
import { myTier } from "@/lib/membership/tiers";
import { TIERS } from "@/lib/content/membership-tiers";
import "../mlo.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Getting started", robots: { index: false, follow: false } };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });

/** /mlo/welcome — the first-day guide for a new loan officer (D44). */
export default async function Welcome({ searchParams }: { searchParams: Promise<{ f?: string; l?: string }> }) {
  const { f, l } = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  if (!me) {
    return (
      <PageShell>
        <div className="mlo-wrap"><h1 className="tagline text-4xl">Getting started</h1><p className="mlo-note"><Link href="/sign-in">Sign in with your email</Link> to see your first-day steps.</p></div>
      </PageShell>
    );
  }
  const pilot = pilotOn();
  const [first, mine] = await Promise.all([firstDay(me), reportsFor(me)]);
  const own = mine.filter((r) => r.userId === me.id);
  const mlo = mloById(me.mloId);
  const links = await myLinks(me);
  // D105: their own Pilot or Paid line (read-only; assistants and people with no membership record see nothing new).
  const tier = await myTier(me).catch(() => null);
  const owner = me.role === "owner";
  const routing = CONFIG.pricing.mloRouting;
  const live = liveStatus(me, !!(await textSender(companyOfMlo(me.mloId), singleCompany())));
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead k="welcome" title={pilot ? "Welcome to the pilot" : "Getting started"} />
        <FlashBox flash={decodeFlash(f)} />
        <section className="mlo-section">
          <p className="mlo-note">
            {pilot
              ? "You're one of the first loan officers using Command Center with your real book. Some things will change because of what you tell us, so if anything is broken, confusing or missing, say so with Report a problem. It's at the bottom right of every page, under your initials, and in More on a phone."
              : `${words(first.steps.length)} steps get you working. Each one checks itself off when it's done.`}
          </p>
        </section>

        <FirstDay steps={first.steps} done={first.done} pilot={pilot} canHide={false} />
        {first.hidden ? (
          <form action={firstDayAction.bind(null, false)} style={{ marginTop: 10 }}>
            <button type="submit" className="mlo-btn mlo-btn--ghost">Show it on Home again</button>
          </form>
        ) : null}

        <section className="mlo-section" id="details">
          <h2>Your details</h2>
          {!mlo ? (
            <>
              <p className="mlo-note">Your account isn&apos;t linked to a loan officer record yet, so nothing can be sent in your name. Ask the owner to link it; until then you can look around and import your contacts.</p>
              {/* D100: the fix beside it: the owner links accounts on People & roles; anyone else asks them from here. */}
              <div className="mlo-actions">{owner ? <Link className="mlo-btn" href="/mlo/team">{FIX.fixThis}</Link> : <AskOwnerButton what="a link from my account to my loan officer record" />}</div>
            </>
          ) : (
            <>
              <p className="mlo-note">These go on every email and text you send{mlo.source === "signup" ? `, with ${companyDetails(mlo).name} and its address in every email footer` : ""}. {links?.canEdit ? L.intro : L.assistant}</p>
              <FlashBox flash={decodeFlash(l)} />
              <table className="mlo-table cc-details" style={{ marginTop: 10 }}>
                <tbody>
                  <tr><th scope="row">Name</th><td>{mlo.name}</td></tr>
                  <tr><th scope="row">NMLS</th><td>{mlo.nmls}</td></tr>
                  {tier ? <tr data-tier={tier.status}><th scope="row">{TIERS.mineLabel}</th><td>{tier.status === "pilot" ? <>{TIERS.minePilot(tier.pilotEnds, tier.ended)}<br /><span className="mlo-note">{TIERS.minePilotPlan(tier.planLabel, tier.planPriceCents)}</span></> : TIERS.minePaid(tier.planLabel, tier.feeCents, tier.from)}</td></tr> : null}
                  {mlo.licenses.map((x) => (
                    <tr key={x.state}><th scope="row">{x.state} license</th><td>{x.license} · sponsored by {x.sponsor.name} ({x.sponsor.idLabel} {x.sponsor.idNumber})</td></tr>
                  ))}
                  {links ? (
                    <>
                      <LinkRow field="calendly" value={links.calendly} saved={links.saved.calendly} canEdit={links.canEdit} />
                      <LinkRow field="applicationUrl" value={links.applicationUrl} saved={links.saved.applicationUrl} canEdit={links.canEdit} />
                      <LinkRow field="phone" value={links.phone} saved={links.saved.phone} canEdit={links.canEdit} />
                    </>
                  ) : null}
                </tbody>
              </table>
              <p className="mlo-note" style={{ marginTop: 10 }}>{routing ? L.publicLive : L.publicLater}</p>
              {!routing ? <TechSteps owner={owner}><p className="mlo-note">{L.ownerRouting}</p></TechSteps> : null}
              <p className="mlo-note"><a href="#report" className="cc-tap">{L.reportWrong}</a></p>
            </>
          )}
        </section>

        <section className="mlo-section">
          <h2>What works right now</h2>
          <ul className="cc-live">
            {live.map((x) => (
              <li key={x.label}>
                <span className={`cc-live__state ${x.on ? "cc-live__state--on" : "cc-live__state--off"}`}>{x.on ? "On" : "Not yet"}</span>
                <span>
                  <strong>{x.label}.</strong> {x.on ? x.onText : x.offText}
                  {/* D100: the fix right beside what's off: a link where the loan officer can do it, else the owner's steps or an ask. */}
                  {!x.on ? <LiveFix k={x.key} owner={owner} /> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mlo-section">
          <h2>Who sees your work</h2>
          <ul className="mlo-note" style={{ paddingLeft: 18, display: "grid", gap: 6 }}>
            <li>Your contacts, loans and messages: you, and an assistant if you&apos;re paired with one.{singleCompany() ? " The platform owner can also see them while every loan officer is under one sponsoring company." : " Loan officers at other sponsoring companies never see them, and neither does the owner."} Other loan officers never see your book.</li>
            <li>Your expenses: only you.</li>
            <li>Nothing is ever sent without you. Every text and email the Concierge drafts waits for your OK, and each one is re-checked against your contact rules when you approve it.</li>
            <li>Reports you send here go to the owner, with phone numbers, other people&apos;s emails and anything like an SSN, date of birth or account number masked first.</li>
          </ul>
        </section>

        <section className="mlo-section" id="report" data-land>
          <h2>Report a problem</h2>
          <ReportForm />
        </section>

        <section className="mlo-section" id="reports">
          <h2>What you&apos;ve reported ({own.length})</h2>
          {own.length === 0 ? <p className="mlo-note">Nothing yet.</p> : (
            <table className="mlo-table">
              <thead><tr><th>Sent</th><th>What</th><th>Status</th></tr></thead>
              <tbody>
                {own.map((r) => (
                  <tr key={r.id}>
                    <td>{when(r.at)}<br /><span className="mlo-note">{refOf(r.id)}</span></td>
                    <td>{REPORT_KINDS[r.kind]} · <span className="mlo-note">{r.path}</span><br />{r.message.length > 160 ? `${r.message.slice(0, 160)}…` : r.message}</td>
                    <td>{REPORT_STATUS[r.status]}{r.note ? <><br /><span className="mlo-note">{r.note}</span></> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </PageShell>
  );
}

/** D100: an off line's fix on "What works right now". */
function LiveFix({ k, owner }: { k: keyof typeof LIVE_FIX; owner: boolean }) {
  const fix = LIVE_FIX[k];
  return (
    <span className="cc-live__fix">
      {fix.href ? <Link className="mlo-btn mlo-btn--ghost" href={fix.href}>{fix.label ?? FIX.setUp}</Link> : null}
      {!fix.href && !owner ? <AskOwnerButton what={fix.what} /> : null}
      {owner && fix.ownerSteps ? (
        <TechSteps owner={owner}>
          <ol className="mlo-list">{fix.ownerSteps.map((t) => <li key={t}>{t}</li>)}</ol>
        </TechSteps>
      ) : null}
    </span>
  );
}
