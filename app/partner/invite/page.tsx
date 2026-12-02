import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace, suggestAgent } from "@/lib/partners/service";
import { PORTAL as P } from "@/lib/content/partner-portal";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.invite.title };

const I = P.invite;

async function suggest(fd: FormData) {
  "use server";
  const user = await currentPartnerUser();
  if (!user) redirect("/partner/sign-in");
  const { current } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!current) redirect("/partner");
  const r = await suggestAgent(user, current, { name: fd.get("name"), email: fd.get("email"), brokerage: fd.get("brokerage") });
  redirect(r.ok ? "/partner/invite?ok=1" : `/partner/invite?err=${encodeURIComponent(r.error)}`);
}

/** /partner/invite — D107: suggest another agent; the loan officer decides. Nothing is earned or owed (build prompt §7.2). */
export default async function SuggestPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  if (!v.current) return <NotAvailable signedIn />;
  const { ok, err } = await searchParams;
  return (
    <PortalShell ws={v} active="home">
      <div className="pp-card" style={{ maxWidth: 640 }}>
        <h1>{I.title}</h1>
        <p className="pp-lede">{I.lede(v.current.loFirst)}</p>
        {ok ? <div className="mlo-flash mlo-flash--ok" role="status">{I.sent(v.current.loFirst)}</div> : null}
        {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
        <form action={suggest} className="pp-form">
          <label className="mlo-field"><span>{I.name}</span><input name="name" required minLength={2} maxLength={80} className="mlo-input" /></label>
          <label className="mlo-field"><span>{I.email}</span><input name="email" type="email" required maxLength={254} className="mlo-input" /></label>
          <label className="mlo-field"><span>{I.brokerage}</span><input name="brokerage" maxLength={100} className="mlo-input" /></label>
          <button type="submit" className="mlo-btn">{I.go}</button>
        </form>
      </div>
    </PortalShell>
  );
}
