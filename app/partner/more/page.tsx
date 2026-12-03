import type { Metadata } from "next";
import Link from "next/link";
import { PORTAL as P, PP_LETTER, PP_MARKETING } from "@/lib/content/partner-portal";
import { PP_LEARN } from "@/lib/content/partner-learn";
import { usStateName } from "@/lib/us-states";
import { formatPhone } from "@/lib/contacts/normalize";
import { ppM8On } from "@/lib/partners/switch";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.more.title };

const M = P.more;

/** /partner/more — D107: the agent's details, text updates, terms and sign out. */
export default async function More() {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  if (!v.current) return <NotAvailable signedIn />;
  const u = v.user;
  return (
    <PortalShell ws={v} active="more">
      <h1>{M.title}</h1>
      <div className="pp-grid">
        <section className="pp-card" aria-labelledby="pp-me-h">
          <h2 id="pp-me-h">{M.details}</h2>
          <p>{u.name}</p>
          <p className="pp-note">{u.email}</p>
          {u.phone ? <p className="pp-note">{formatPhone(u.phone)}</p> : null}
          {u.brokerage ? <p className="pp-note">{u.brokerage}</p> : null}
          {u.licenseState || u.licenseNo ? <p className="pp-note">{[usStateName(u.licenseState), u.licenseNo].filter(Boolean).join(" · ")}</p> : null}
          <p className="pp-note">{v.current.partner.settings.textUpdates ? M.textOn : M.textOff}</p>
        </section>
        <section className="pp-card" aria-labelledby="pp-links-h">
          <h2 id="pp-links-h">{PP_LETTER.title}</h2>
          <p>{PP_LETTER.tileNote}</p>
          <div className="mlo-actions"><a className="mlo-btn mlo-btn--ghost" href="/partner/letter">{PP_LETTER.ask}</a></div>
        </section>
        <section className="pp-card" aria-labelledby="pp-cm-h">
          <h2 id="pp-cm-h">{PP_MARKETING.title}</h2>
          <p>{PP_MARKETING.marketingNote}</p>
          <div className="mlo-actions"><Link className="mlo-btn mlo-btn--ghost" href="/partner/marketing">{PP_MARKETING.title}</Link></div>
        </section>
        <section className="pp-card" aria-labelledby="pp-learn-h">
          <h2 id="pp-learn-h">{PP_LEARN.title}</h2>
          <p>{PP_LEARN.tileNote(v.current.loFirst)}</p>
          <div className="mlo-actions"><Link className="mlo-btn mlo-btn--ghost" href="/partner/learn">{PP_LEARN.tile}</Link></div>
        </section>
        <section className="pp-card">
          <div className="mlo-actions">
            {ppM8On() ? <a className="mlo-btn mlo-btn--ghost" href="/partner/m8">{M.m8}</a> : null}
            <a className="mlo-btn mlo-btn--ghost" href="/partner/closings">{M.closings}</a>
            <a className="mlo-btn mlo-btn--ghost" href="/partner/terms">{M.terms}</a>
            <a className="mlo-btn mlo-btn--ghost" href="/privacy">{M.privacy}</a>
            <form action="/api/partner/signout" method="post"><button type="submit" className="mlo-btn mlo-btn--ghost">{M.signOut}</button></form>
          </div>
        </section>
      </div>
    </PortalShell>
  );
}
