import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { accountStore } from "@/lib/accounts/store";
import { isEmptyRule, ruleFromParams } from "@/lib/contacts/filter";
import { channelsFor } from "@/lib/hold/models";
import { gateFor } from "@/lib/messaging/service";
import { appendixFor, checkInvite, defaultInvite, MAX_BATCH, partnerBook } from "@/lib/partners/invite";
import { partnerStore } from "@/lib/partners/store";
import { INVITE, PARTNERS_PAGE as L, PORTAL_NAME } from "@/lib/content/partner-portal";
import PageHead from "../../PageHead";
import PreviewSheet from "../../hold/PreviewSheet";
import SendPreview from "../../hold/SendPreview";
import type { SendModel } from "../../hold/types";
import { Icon } from "../../icons";
import { inviteAction, inviteManyAction, inviteManyNowAction, inviteNowAction, writeInviteAction } from "../actions";
import "../../mlo.css";
import "../partners.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Invite to ${PORTAL_NAME}`, robots: { index: false, follow: false } };

const nameOf = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || "this agent";
const LINK_PLACEHOLDER = "[their own join link]";
const Back = () => <Link href="/mlo/partners">← {PORTAL_NAME}</Link>;

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead eyebrow={<Back />} title={title} />
        {children}
      </div>
    </PageShell>
  );
}

/**
 * /mlo/partners/invite — D107: the invite preview. `?agent=<contact id>` for one agent (a Command Center contact in
 * your own book; anything else is ignored), or a Lists for your team rule (`?kind=agent&…`) for up to 25 at once.
 * Hold to send (D104); every invite goes through the contact rules as an email.
 */
export default async function InvitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  if (!me) return <Shell title={`Invite to ${PORTAL_NAME}`}><p className="mlo-note"><Link href="/sign-in">Sign in with your own account</Link> to invite agents.</p></Shell>;
  const agent = typeof sp.agent === "string" && /^[\w-]{1,80}$/.test(sp.agent) ? sp.agent : null;

  if (agent) {
    const chk = await checkInvite(me, agent);
    if (!chk.ok) return <Shell title={`Invite to ${PORTAL_NAME}`}><p className="mlo-flash mlo-flash--err" role="alert">{chk.error}</p><p><Link href="/mlo/partners">Back to {PORTAL_NAME}</Link></p></Shell>;
    const c = chk.contact;
    const name = nameOf(c);
    const words = defaultInvite(c.firstName, chk.loFirst);
    const channels = (await channelsFor(me, c, ["marketing"], { email: words })).filter((x) => x.id === "email").map((x) => ({ ...x, max: 600, foot: INVITE.foot }));
    const model: SendModel = { key: `pp-invite:${c.id}`, title: name, first: c.firstName || name, by: "you", purpose: "marketing", purposeFixed: true, channels, start: "email", holdLabel: INVITE.holdLabel, topics: [{ id: "invite", label: INVITE.writePick }] };
    const resend = chk.partner && chk.partner.status === "invited";
    return (
      <Shell title={`${resend ? L.resend : "Invite"}: ${name}`}>
        <section className="mlo-section" aria-labelledby="pp-inv-h">
          <h2 id="pp-inv-h">{L.cardTitle}</h2>
          <p className="mlo-note">{L.cardNote}</p>
          <p className="mlo-note">To {c.email}</p>
          <h3 className="mlo-note">{INVITE.appendixHeading}</h3>
          <p className="pp-appendix" data-appendix>{appendixFor(chk.loName, LINK_PLACEHOLDER)}</p>
          <div className="mlo-actions">
            <PreviewSheet title={name} sub={`${L.cardTitle} · ${c.email}`} label={`Preview the invite to ${name}`} trigger={<><Icon name="send" size={18} /><span>Preview the invite</span></>} triggerClassName="mlo-btn cc-pv-btn" dataKey={`pp-invite:${c.id}`}>
              <SendPreview model={model} action={inviteNowAction.bind(null, c.id)} fallback={inviteAction.bind(null, c.id)} write={{ email: writeInviteAction.bind(null, c.id) }} />
            </PreviewSheet>
          </div>
        </section>
      </Shell>
    );
  }

  // A list of agents (Lists for your team, or Contacts' filters).
  const book = partnerBook(me);
  const rule = { ...ruleFromParams(sp), kind: "agent" as const };
  if (!book || isEmptyRule(rule)) return <Shell title={`Invite to ${PORTAL_NAME}`}><p className="mlo-note">Pick agents with Lists for your team, or invite one at a time from <Link href="/mlo/partners#invite">{PORTAL_NAME}</Link>.</p></Shell>;
  const { contacts, total } = await contactStore().list({ ownerUserId: book, kind: "agent", rule, limit: 200 });
  const taken = new Map((await partnerStore().partnersOf(book)).map((p) => [p.agentContactId, p.status]));
  const now = new Date();
  const lines: { c: Contact; ok: boolean; why: string | null }[] = [];
  for (const c of contacts) {
    if (lines.filter((l) => l.ok).length >= MAX_BATCH) break;
    const st = taken.get(c.id);
    if (!c.email) lines.push({ c, ok: false, why: "no email address" });
    else if (c.locked) lines.push({ c, ok: false, why: "on hold" });
    else if (st === "active" || st === "paused") lines.push({ c, ok: false, why: st === "active" ? "already joined" : "paused" });
    else {
      const g = await gateFor(me, c, "email", "marketing", now);
      lines.push({ c, ok: g.allowed, why: g.allowed ? null : (g.reasons[0] ?? "not allowed now") });
    }
  }
  const ok = lines.filter((l) => l.ok);
  const ids = ok.map((l) => l.c.id).join(",");
  const loName = (book === me.id ? me.name : (await accountStore().userById(book))?.name) || "your loan officer";
  const words = defaultInvite("{first}", loName.split(/\s+/)[0] ?? "");
  const model: SendModel = {
    key: `pp-invite-many:${ids.slice(0, 60)}`,
    title: L.listInvite(ok.length),
    first: `${ok.length} agents`,
    by: "you",
    purpose: "marketing",
    purposeFixed: true,
    channels: [{ id: "email", perm: { marketing: { allowed: ok.length > 0, reason: ok.length ? null : "none of these agents can get an invite now" } }, subject: words.subject, body: words.body, max: 600, foot: `${INVITE.foot} {first} becomes each agent's first name.` }],
    start: "email",
    holdLabel: `Hold to send ${ok.length}`,
  };
  return (
    <Shell title={L.listInvite(ok.length)}>
      <section className="mlo-section" aria-labelledby="pp-many-h">
        <h2 id="pp-many-h">{total > contacts.length ? `${contacts.length} of ${total} agents read` : `${total} agent${total === 1 ? "" : "s"} on this list`}</h2>
        <p className="mlo-note">At most {MAX_BATCH} at a time. Each gets their own link; each email goes through the contact rules.</p>
        <ul className="pp-who">
          {lines.map(({ c, ok: yes, why }) => (
            <li key={c.id} className={yes ? "" : "is-no"}><span>{nameOf(c)}</span><span>{yes ? "Will be invited" : `Left out: ${why}`}</span></li>
          ))}
        </ul>
        <h3 className="mlo-note">{INVITE.appendixHeading}</h3>
        <p className="pp-appendix" data-appendix>{appendixFor(loName, LINK_PLACEHOLDER)}</p>
        {ok.length ? (
          <div className="mlo-actions">
            <PreviewSheet title={L.listInvite(ok.length)} sub={L.cardTitle} label={`Preview the invite to ${ok.length} agents`} trigger={<><Icon name="send" size={18} /><span>Preview the invite</span></>} triggerClassName="mlo-btn cc-pv-btn" dataKey="pp-invite-many">
              <SendPreview model={model} action={inviteManyNowAction.bind(null, ids)} fallback={inviteManyAction.bind(null, ids)} />
            </PreviewSheet>
          </div>
        ) : null}
      </section>
    </Shell>
  );
}
