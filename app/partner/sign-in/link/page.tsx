import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { sessionTtl, verifyPortalLink } from "@/lib/partners/auth";
import { PP_SESSION } from "@/lib/partners/doors";
import { portalOn } from "@/lib/partners/switch";
import { PORTAL as P } from "@/lib/content/partner-portal";
import PortalShell from "../../PortalShell";
import NotAvailable from "../../NotAvailable";
import RememberBox from "../../RememberBox";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

async function finish(t: string, fd: FormData) {
  "use server";
  const remember = fd.get("remember") === "1";
  const r = await verifyPortalLink(t, Date.now(), remember);
  if (!r) redirect("/partner/sign-in?e=expired");
  const h = await headers();
  (await cookies()).set(PP_SESSION, r.session, { httpOnly: true, secure: (h.get("x-forwarded-proto") ?? "https") === "https", sameSite: "lax", path: "/", maxAge: Math.floor(sessionTtl(remember) / 1000) });
  redirect("/partner");
}

/** /partner/sign-in/link?t=… — D107: the emailed link lands here; a button signs in (mail scanners never spend it). */
export default async function LinkPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  if (!portalOn()) return <NotAvailable />;
  const { t } = await searchParams;
  if (!t || t.length > 100) redirect("/partner/sign-in?e=expired");
  return (
    <PortalShell ws={null}>
      <div className="pp-card" style={{ maxWidth: 520 }}>
        <h1>{P.signIn.linkTitle}</h1>
        <p className="pp-lede">{P.signIn.linkLede}</p>
        <form action={finish.bind(null, t)} className="pp-form">
          <RememberBox />
          <button type="submit" className="mlo-btn">{P.signIn.go}</button>
        </form>
      </div>
    </PortalShell>
  );
}
