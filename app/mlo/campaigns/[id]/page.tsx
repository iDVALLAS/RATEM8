import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { campaignStore } from "@/lib/campaigns/store";
import { checkCampaign } from "@/lib/campaigns/service";
import { contactStore } from "@/lib/contacts/store";
import { companyOfMlo, singleCompany } from "@/lib/accounts/company";
import { twilioConfig } from "@/lib/messaging/twilio";
import { textSender } from "@/lib/texting/service";
import { emailReadyFor } from "@/lib/messaging/email";
import { myValues } from "@/lib/templates/service";
import { STATUS_FIX } from "@/lib/content/status-fixes";
import { FlashBox } from "../../MloChrome";
import Editor from "../Editor";
import { campaignStatusAction, deleteCampaignAction, enrollFromAction, saveCampaignAction, stopEnrollmentAction } from "../actions";
import { listsFor } from "@/lib/contacts/lists";
import { listImports } from "@/lib/contacts/imports";
import { contactListsCopy as lc } from "@/lib/content/contact-lists";
import PreviewSheet from "../../hold/PreviewSheet";
import { ActionForm, ConfirmHold } from "../../hold/ActionPreview";
import HoldInfo from "../../hold/HoldInfo";
import { campaignAddNowAction, campaignDeleteNowAction, campaignOnNowAction } from "../../hold-actions";
import { Icon } from "../../icons";
import { HOLD_COPY, campaignHoldCopy as cpc } from "@/lib/content/hold";
import "../../mlo.css";
import "../campaigns.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Campaign", robots: { index: false, follow: false } };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

/** /mlo/campaigns/[id] — edit a campaign, turn it on, and see who's in it (D51). */
export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const [{ id }, { f }] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const me = v.user;
  const c = me ? await campaignStore().getCampaign(id) : null;
  if (!me || !c || c.ownerUserId !== me.id) notFound();
  const people = (await campaignStore().enrollments(c.id)).slice(0, 300);
  const names = new Map(await Promise.all(people.map(async (e) => [e.contactId, await contactStore().get(e.contactId)] as const)));
  const problem = checkCampaign(c);
  const textReady = !!twilioConfig() && !!(await textSender(companyOfMlo(me.mloId), singleCompany()));
  const active = people.filter((e) => e.status === "active").length;
  // D78: "Add people from" a saved list, a tag, an import or a relationship (one select).
  const lists = await listsFor(me);
  const tags = await contactStore().tagCounts(me.id);
  const imports = (await listImports(me, 20)).filter((r) => r.owner === me.id && !r.undone);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
  // D100: a step that uses your booking link or phone while it isn't set is skipped; the fix goes right here.
  const mine = myValues(me);
  // D104: what "Turn it on" would send first, and what holds it back.
  const emailReady = (await emailReadyFor(me)).ready;
  const firstStep = c.steps[0] ?? null;
  const needs = { text: c.steps.some((st) => st.channel === "text") && !textReady, email: c.steps.some((st) => st.channel === "email") && !emailReady };
  const canAny = c.steps.some((st) => (st.channel === "text" && textReady) || (st.channel === "email" && emailReady) || (st.channel !== "text" && st.channel !== "email"));
  const onWarn = needs.text || needs.email;
  const onBlock = problem ? { reason: problem, fixes: [] as { href: string; label: string }[] } : onWarn ? { reason: cpc.on.notReady(needs.text, needs.email, !canAny), fixes: [...(needs.text ? [{ href: "/mlo/text-setup", label: cpc.on.fixText }] : []), ...(needs.email ? [{ href: "/mlo/email", label: cpc.on.fixEmail }] : [])] } : null;
  const unset = (["bookingLink", "myPhone"] as const).filter((k) => !mine[k] && c.steps.some((st) => new RegExp(`[{\\[]${k}[}\\]]`).test(`${st.subject ?? ""} ${st.body}`)));
  return (
    <PageShell>
      <div className="mlo-wrap">
        <p className="mlo-note"><Link href="/mlo/campaigns">← Campaigns</Link></p>
        <div className="cp-head">
          <div>
            <h1 className="tagline text-4xl">{c.name}</h1>
            <p className="mlo-note"><span className={`cp-status cp-status--${c.status}`}>{c.status === "active" ? "On" : c.status === "paused" ? "Paused" : "Draft"}</span> {active} {active === 1 ? "person" : "people"} in it</p>
          </div>
          <div className="mlo-row-form">
            {c.status === "active"
              ? <form action={campaignStatusAction.bind(null, c.id, "paused")}><button type="submit" className="mlo-btn mlo-btn--ghost">Pause</button></form>
              : (
                // D104: Turn it on shows what goes out first, and holds back while a step's channel isn't set up.
                <PreviewSheet title={cpc.on.title(c.name)} sub={cpc.on.sub(people.length, c.steps.length)} label={cpc.on.label} trigger={<><Icon name="power" size={18} /><span>{cpc.on.button}</span></>} triggerClassName="mlo-btn cc-pv-btn" dataKey={`campaign-on:${c.id}`}>
                  <ActionForm hk={`campaign-on:${c.id}`} kind="other" action={campaignOnNowAction.bind(null, c.id)} fallback={campaignStatusAction.bind(null, c.id, "active")} label={HOLD_COPY.label.on} blocked={!!problem || !canAny}>
                    <div className="cc-pv__info">
                      {firstStep ? <p>{cpc.on.first(firstStep.channel, firstStep.waitDays)}</p> : null}
                      {firstStep ? <p className="cc-pv__words">{firstStep.subject ? `${firstStep.subject}\n\n` : ""}{firstStep.body}</p> : null}
                      <p className="mlo-note">{cpc.on.checked}</p>
                      {onBlock ? (
                        <p className="cc-pv__perm is-no"><span aria-hidden="true" className="cc-pv__mark">!</span><span>{onBlock.reason} {onBlock.fixes.map((f) => <Link key={f.href} href={f.href}>{f.label} </Link>)}</span></p>
                      ) : null}
                    </div>
                  </ActionForm>
                </PreviewSheet>
              )}
            <HoldInfo k="campaign" size="sm" />
          </div>
        </div>
        <FlashBox flash={decodeFlash(f)} />
        {unset.map((k) => (
          <div key={k} className="mlo-flash mlo-flash--err cc-fixline" role="status">
            <p>{STATUS_FIX.campaignField[k].line}</p>
            <Link className="mlo-btn mlo-btn--ghost" href={STATUS_FIX.campaignField[k].href}>{STATUS_FIX.campaignField[k].label}</Link>
          </div>
        ))}
        {problem && c.status !== "active" ? <p className="mlo-flash mlo-flash--err">Before it can run: {problem}</p> : null}

        <Editor campaign={c} action={saveCampaignAction.bind(null, c.id)} textReady={textReady} emailReady={(await emailReadyFor(me)).ready} tags={tags.slice(0, 200).map((t) => t.tag)} />

        <section className="mlo-section" id="people">
          <h2>People in it</h2>
          {c.trigger === "new_lead" ? <p className="mlo-note">New leads go in automatically the moment they arrive, and steps due right away go out then. You can also add people below.</p> : null}
          {c.trigger === "tag_added" && c.triggerTag ? <p className="mlo-note">{lc.triggerTagNote} ({lc.triggerTagLabel}: “{c.triggerTag}”.)</p> : null}
          <PreviewSheet title={cpc.add.title(c.name)} sub={cpc.add.sub} label={cpc.add.label} trigger={<><Icon name="plus" size={18} /><span>{lc.addThem}</span></>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" dataKey={`campaign-add:${c.id}`}>
            <ActionForm hk={`campaign-add:${c.id}`} kind="other" action={campaignAddNowAction.bind(null, c.id)} fallback={enrollFromAction.bind(null, c.id)} label={HOLD_COPY.label.add}>
              <label className="mlo-field"><span>{lc.addFrom}</span>
              <select name="from" className="mlo-select" defaultValue="rel:past_client" required>
                <optgroup label={lc.addFromLists}>
                  {lists.map((l) => <option key={l.id} value={`list:${l.id}`}>{l.name}</option>)}
                </optgroup>
                {tags.length ? (
                  <optgroup label={lc.addFromTags}>
                    {tags.slice(0, 100).map((t) => <option key={t.tag} value={`tag:${t.tag}`}>{`${t.tag} (${t.count.toLocaleString("en-US")})`}</option>)}
                  </optgroup>
                ) : null}
                {imports.length ? (
                  <optgroup label={lc.addFromImports}>
                    {imports.map((r) => <option key={r.id} value={`imp:${r.id}`}>{lc.addedImport(day(r.at), r.files.slice(0, 2).join(", "))}</option>)}
                  </optgroup>
                ) : null}
                <optgroup label={lc.addFromGroups}>
                  {Object.entries(lc.groupLabels).map(([k, l]) => <option key={k} value={`rel:${k}`}>{l}</option>)}
                </optgroup>
              </select>
            </label>
              <p className="mlo-note">{cpc.add.note}</p>
            </ActionForm>
          </PreviewSheet>
          <p className="mlo-note">People already in this campaign aren&apos;t added twice. Only people your contact rules allow for this campaign&apos;s messages go in, and every step is checked again when it goes out; a step someone can&apos;t get is skipped, with the reason shown here.</p>
          {people.length === 0 ? <p className="mlo-note" style={{ marginTop: 10 }}>Nobody yet.</p> : (
            <div style={{ overflowX: "auto", marginTop: 10 }}>
              <table className="mlo-table">
                <thead><tr><th>Who</th><th>Where they are</th><th>Last step</th><th></th></tr></thead>
                <tbody>
                  {people.map((e) => {
                    const p = names.get(e.contactId);
                    const last = e.log[e.log.length - 1];
                    return (
                      <tr key={e.id}>
                        <td>{p ? <Link href={`/mlo/contacts/${p.id}`}>{[p.firstName, p.lastName].filter(Boolean).join(" ") || "(no name)"}</Link> : "(removed)"}</td>
                        <td>{e.status === "active" ? `Step ${Math.min(e.stepIndex + 1, c.steps.length)} of ${c.steps.length}, ${when(e.nextAt)}` : e.status === "done" ? "Finished" : `Stopped: ${e.reason}`}</td>
                        <td className="mlo-note">{last ? `${when(last.at)} · ${last.note}` : "Nothing yet"}</td>
                        <td>{e.status === "active" ? <form action={stopEnrollmentAction.bind(null, c.id, e.id)}><button type="submit" className="mlo-btn mlo-btn--ghost">Take out</button></form> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="mlo-section cc-delete-row" id="delete">
          <div>
            <p className="cc-pvrow__t">{cpc.del.title}</p>
            <p className="mlo-note">{cpc.del.stays}</p>
          </div>
          <ConfirmHold title={cpc.del.confirm(c.name)} label={cpc.del.label(c.name)} trigger={<Icon name="trash" size={20} />} triggerClassName="cc-ib" hk={`campaign-delete:${c.id}`} action={campaignDeleteNowAction.bind(null, c.id)} fallback={deleteCampaignAction.bind(null, c.id)}>
            <p>{cpc.del.what}</p>
          </ConfirmHold>
        </section>
      </div>
    </PageShell>
  );
}
