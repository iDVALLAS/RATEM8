import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { listTenants } from "@/lib/pricing/tenants";
import { requireOwnerPage } from "@/lib/mlo/page-auth";
import { envStatus, LAUNCH, PHASES } from "@/lib/setup/launch";
import { BOOKING_ENV, mloLinkOverride } from "@/lib/config";
import { ensureLinks } from "@/lib/registry/link-store";
import { STATUS_FIX } from "@/lib/content/status-fixes";
import { CopySteps } from "../FixIt";
import { MloNav } from "../MloChrome";
import "../mlo.css";
import PageHead from "@/app/mlo/PageHead";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Launch checklist", robots: { index: false, follow: false } };

/** /mlo/launch — every outside account and Vercel setting, in order, with what's already set (D32). The owner only (D105). */
export default async function Launch() {
  const v = await requireOwnerPage();
  // D100: a loan officer's booking and application links can be set in Command Center instead of a variable.
  await ensureLinks();
  const LINK_VARS: Record<string, [string, "calendly" | "applicationUrl"]> = { APPLICATION_URL_MLO_001: ["mlo-001", "applicationUrl"], APPLICATION_URL_MLO_002: ["mlo-002", "applicationUrl"], ...Object.fromEntries(Object.entries(BOOKING_ENV).map(([id, n]) => [n, [id, "calendly"]])) };
  const inCc = (name: string) => {
    const x = LINK_VARS[name];
    return !!x && !!mloLinkOverride(x[0])?.[x[1]];
  };
  const isSet = (name: string) => envStatus(name) || inCc(name);
  const tenant = listTenants()[0];
  const vars = LAUNCH.flatMap((s) => s.env ?? []).filter((e) => !e.optional);
  const set = vars.filter((e) => isSet(e.name)).length;
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead k="launch" title="Launch checklist" />
        <MloNav current="setup" tenantId={tenant.id} admin={v.admin} signedIn={!!v.user} />
        <section className="mlo-section">
          <h2>{set} of {vars.length} required settings are in Vercel</h2>
          <p className="mlo-note">In order, top to bottom. Add each variable in Vercel → your project → Settings → Environment Variables (Production and Preview), then redeploy. “Sensitive” means mark it Sensitive in Vercel so its value can never be read back. This page only knows whether a variable is set, never its value. Your own day-to-day setup is on the <Link href="/mlo#setup">Command Center home</Link>; the texting wording is on <Link href="/mlo/texting">Texting setup</Link>.</p>
        </section>
        {PHASES.map((p, i) => (
          <section key={p} className="mlo-section">
            <h2>{i + 1}. {p}</h2>
            <ol className="cc-today">
              {LAUNCH.filter((s) => s.phase === i + 1).map((s) => (
                <li key={s.title} className="cc-card">
                  <p className="cc-card__title">{s.title}</p>
                  <p className="mlo-note">{s.detail}{s.outside ? ` (${s.outside})` : ""}</p>
                  {s.env?.length ? (
                    <div className="mlo-scroll">
                      <table className="mlo-table mlo-table--plain mlo-table--stack" style={{ marginTop: 6 }}>
                        <tbody>
                          {s.env.map((e) => (
                            <tr key={e.name}>
                              <th scope="row"><code>{e.name}</code>{e.optional ? <span className="mlo-note"> (optional)</span> : null}<br /><span className="mlo-note">{e.note}</span></th>
                              <td className="mlo-note">{e.sensitive ? "Sensitive" : "Not sensitive"}</td>
                              <td><span className={`mlo-pill ${isSet(e.name) ? "" : "mlo-pill--off"}`}>{envStatus(e.name) ? "Set" : inCc(e.name) ? STATUS_FIX.launchLinks.set : "Not set"}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  {/* D100: each step's fix right here: links can be set in Command Center; anything else, copy the steps. */}
                  {s.env?.some((e) => LINK_VARS[e.name]) ? <p className="mlo-note"><Link className="cc-tap" href={STATUS_FIX.launchLinks.href}>{STATUS_FIX.launchLinks.label}</Link></p> : null}
                  {s.env?.some((e) => !e.optional && !isSet(e.name)) ? <CopySteps text={[s.title, s.detail, ...(s.env ?? []).filter((e) => !isSet(e.name)).map((e) => `${e.name}${e.sensitive ? " (Sensitive)" : ""}: ${e.note}`)].join("\n")} /> : null}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </PageShell>
  );
}
