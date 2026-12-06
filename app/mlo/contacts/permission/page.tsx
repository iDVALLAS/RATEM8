import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { decodeFlash } from "@/lib/mlo/flash";
import { listTenants } from "@/lib/pricing/tenants";
import { requireViewer } from "@/lib/mlo/page-auth";
import { previewOf, whoPeople, type Who } from "@/lib/contacts/bulk-consent";
import { dncNeeded, LINE_BATCH, linesNeeded, rndNeeded } from "@/lib/messaging/service";
import { lookupPriceUsd, twilioConfig } from "@/lib/messaging/twilio";
import { checkScope } from "@/lib/contacts/scope";
import { importCheckCopy as kc } from "@/lib/content/import-check";
import { recordPermissionCopy as R } from "@/lib/content/record-permission";
import { FlashBox, MloNav } from "../../MloChrome";
import { dncBulkAction, lineCheckImportAction, lineCheckScopeAction, recordPickedAction, recordPickedNowAction, rndBulkAction } from "./actions";
import PickConsent from "./PickConsent";
import "../../mlo.css";
import "./permission.css";
import PageHead from "@/app/mlo/PageHead";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Record permission", robots: { index: false, follow: false } };

const IMP = /^imp_[A-Za-z0-9_-]{6,40}$/;

/**
 * /mlo/contacts/permission — put the permission you already hold on file (D12.2).
 * D116 (owner 2026-12-05): the people you picked come first (an import, a selection on Contacts or a list), split into
 * past clients, agents, leads and everyone else, with one simple way to set all of them at once; with nobody picked,
 * your whole book's past clients. Then the checks before the first text, counted for the same people.
 */
export default async function BulkPermission({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const tenant = listTenants()[0];
  const me = v.user;
  const since = Number(sp.since) >= 1990 && Number(sp.since) <= 2100 ? Number(sp.since) : null;
  const importId = IMP.test(sp.import ?? "") ? sp.import! : null;
  const who: Who = { importId, scope: importId ? "" : checkScope(sp), since };
  const w = me ? await whoPeople(me, who) : null;
  const p = me && w ? await previewOf(me, w) : null;
  const scoped = !!w && w.mode !== "book";
  const people = scoped ? w!.people : undefined;
  const now = new Date();
  const [dncNeed, rnd] = me ? await Promise.all([dncNeeded(me, now, people), rndNeeded(me, now, people)]) : [[], []];
  const lineNeed = people ? linesNeeded(people) : [];
  const price = lookupPriceUsd();
  // The address part the bound actions and the check forms carry, so every step stays on the same people.
  const bound = w?.importId ? `import=${w.importId}` : scoped ? who.scope : since ? `since=${since}` : "";
  const seeHref = w?.importId ? `/mlo/contacts?import=${w.importId}` : scoped && who.scope.startsWith("scope=list") ? `/mlo/contacts?${who.scope.replace(/^scope=list&?/, "")}` : null;
  const title = !p ? R.title.book : p.mode === "import" ? R.title.import(p.total) : p.mode === "picked" ? R.title.picked(p.total) : R.title.book;
  const hidden = (
    <>
      {w?.importId ? <input type="hidden" name="import" value={w.importId} /> : null}
      {scoped && !w?.importId ? <input type="hidden" name="scope" value={who.scope} /> : null}
    </>
  );

  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead k="permission" eyebrow={<><Link href="/mlo/contacts">← Contacts</Link>{scoped ? ` · ${w!.importId ? R.eyebrowImport : R.eyebrowPicked}` : ""}</>} title={title} />
        <MloNav current="contacts" tenantId={tenant.id} admin={v.admin} signedIn={!!me} />
        <FlashBox flash={decodeFlash(sp.f)} />
        {!me || !p || !w ? (
          <section className="mlo-section"><p className="mlo-note"><Link href="/sign-in">Sign in with your email</Link> first.</p></section>
        ) : (
          <>
            {p.mode === "book" ? (
              <section className="mlo-section mlo-grid">
                <p className="mlo-note">{R.bookLead}</p>
                <form method="get" className="mlo-row-form">
                  <label className="mlo-field"><span>{R.since}</span><input name="since" inputMode="numeric" defaultValue={since ?? ""} placeholder="2022" /></label>
                  <button type="submit" className="mlo-btn mlo-btn--ghost">{R.sinceGo}</button>
                </form>
              </section>
            ) : null}

            <PickConsent
              key={`${bound}:${p.total}`}
              counts={p.counts}
              have={p.have}
              left={p.left}
              total={p.total}
              mode={p.mode}
              canRecord={p.canRecord}
              seeHref={seeHref}
              action={recordPickedNowAction.bind(null, bound)}
              fallback={recordPickedAction.bind(null, bound)}
            />

            <section className="mlo-section cc-perm" aria-labelledby="perm-checks">
              <h2 id="perm-checks"><span className="cc-perm__num">✓</span> {R.checks.title(scoped ? w.people.length : null)}</h2>
              {scoped ? <p className="mlo-note">{w.importId ? kc.lead("this import") : kc.listLead} <Link href="/mlo/contacts/permission#dnc">{kc.whole}</Link></p> : null}
              <div className="cc-perm__checks">
                {scoped ? (
                  <div className="cc-perm__check" id="lines">
                    <div className="cc-perm__checkhead">
                      <div><strong>{R.checks.line}</strong><br /><span className="mlo-note">{lineNeed.length ? (twilioConfig() ? R.checks.lineNeed(lineNeed.length, `$${(lineNeed.length * price).toFixed(2)}`) : `${R.checks.lineNeed(lineNeed.length, `$${(lineNeed.length * price).toFixed(2)}`)} · ${R.checks.lineOff}`) : w.importId ? kc.linesDone : kc.listDone}</span></div>
                      {!lineNeed.length ? <span className="cc-perm__ok">{R.checks.done}</span> : twilioConfig() ? (
                        <form action={w.importId ? lineCheckImportAction.bind(null, w.importId) : lineCheckScopeAction.bind(null, who.scope)} className="mlo-actions">
                          <button type="submit" className="mlo-btn">{kc.lineButton(Math.min(LINE_BATCH, lineNeed.length), `$${(Math.min(LINE_BATCH, lineNeed.length) * price).toFixed(2)}`)}</button>
                        </form>
                      ) : <Link className="mlo-btn mlo-btn--ghost" href="/mlo/setup-help?topic=texting">{kc.setUp}</Link>}
                    </div>
                  </div>
                ) : null}

                <div className="cc-perm__check" id="dnc">
                  <div className="cc-perm__checkhead">
                    <div><strong>{R.checks.dnc}</strong><br /><span className="mlo-note">{dncNeed.length ? R.checks.dncNeed(dncNeed.length) : R.checks.none}</span></div>
                    {!dncNeed.length ? <span className="cc-perm__ok">{R.checks.done}</span> : null}
                  </div>
                  {dncNeed.length ? (
                    <>
                      <details><summary>{R.checks.copy(dncNeed.length)}</summary><pre>{dncNeed.map((x) => x.phone).join("\n")}</pre></details>
                      <details>
                        <summary>{R.checks.paste}</summary>
                        <form action={dncBulkAction} className="mlo-grid">
                          {hidden}
                          <p className="mlo-note">{R.checks.dncNote}</p>
                          <label className="mlo-field"><span>Results</span><textarea name="rows" rows={4} placeholder={"(206) 555-1234, no\n(425) 555-2222, yes"} /></label>
                          <label className="mlo-field"><span>Checked with</span><input name="source" maxLength={120} placeholder="Your DNC vendor, with state lists" /></label>
                          <div><button type="submit" className="mlo-btn">Record results</button></div>
                        </form>
                      </details>
                    </>
                  ) : null}
                </div>

                <div className="cc-perm__check" id="rnd">
                  <div className="cc-perm__checkhead">
                    <div><strong>{R.checks.rnd}</strong><br /><span className="mlo-note">{rnd.length ? R.checks.rndNeed(rnd.length) : R.checks.none}</span></div>
                    {!rnd.length ? <span className="cc-perm__ok">{R.checks.done}</span> : null}
                  </div>
                  {rnd.length ? (
                    <>
                      <details><summary>{R.checks.copy(rnd.length)}</summary><pre>{rnd.map((x) => `${x.phone},${x.since}`).join("\n")}</pre></details>
                      <details>
                        <summary>{R.checks.paste}</summary>
                        <form action={rndBulkAction} className="mlo-grid">
                          {hidden}
                          <p className="mlo-note">{R.checks.rndNote}</p>
                          <label className="mlo-field"><span>Results</span><textarea name="rows" rows={4} placeholder={"(206) 555-1234, 2021-04-01, no\n(425) 555-2222, 2022-03-02, yes"} /></label>
                          <label className="mlo-field"><span>Checked with</span><input name="source" maxLength={120} placeholder="FCC Reassigned Numbers Database" /></label>
                          <div><button type="submit" className="mlo-btn">Record results</button></div>
                        </form>
                      </details>
                    </>
                  ) : null}
                </div>
              </div>
              {scoped ? <p className="mlo-note"><Link href="/mlo/contacts/permission">{R.bookLink}</Link></p> : null}
            </section>
          </>
        )}
      </div>
    </PageShell>
  );
}
