import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentPartnerUser, LINK_TTL_MS, requestPortalSignIn, sessionTtl, verifyPortalCode } from "@/lib/partners/auth";
import { PP_PENDING, PP_SESSION } from "@/lib/partners/doors";
import { portalOn } from "@/lib/partners/switch";
import { hashIp } from "@/lib/m8/limits";
import { PORTAL as P } from "@/lib/content/partner-portal";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import RememberBox from "../RememberBox";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

const S = P.signIn;
const NOTES: Record<string, string> = { expired: S.expired, out: S.out };
const secure = (h: Headers) => (h.get("x-forwarded-proto") ?? "https") === "https";

async function send(fd: FormData) {
  "use server";
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
  const r = await requestPortalSignIn(String(fd.get("email") ?? ""), origin, await hashIp(ip));
  if (!r.ok) redirect(`/partner/sign-in?err=${encodeURIComponent(r.error)}`);
  (await cookies()).set(PP_PENDING, r.pending, { httpOnly: true, secure: secure(h), sameSite: "lax", path: "/partner", maxAge: Math.floor(LINK_TTL_MS / 1000) });
  redirect("/partner/sign-in?e=sent");
}

async function enterCode(fd: FormData) {
  "use server";
  const jar = await cookies();
  const h = await headers();
  const remember = fd.get("remember") === "1";
  const r = await verifyPortalCode(jar.get(PP_PENDING)?.value, String(fd.get("code") ?? ""), Date.now(), remember);
  if ("error" in r) {
    if (r.spent) {
      jar.delete({ name: PP_PENDING, path: "/partner" });
      redirect(`/partner/sign-in?err=${encodeURIComponent(r.error)}`);
    }
    redirect(`/partner/sign-in?e=sent&err=${encodeURIComponent(r.error)}`);
  }
  jar.delete({ name: PP_PENDING, path: "/partner" });
  jar.set(PP_SESSION, r.session, { httpOnly: true, secure: secure(h), sameSite: "lax", path: "/", maxAge: Math.floor(sessionTtl(remember) / 1000) });
  redirect("/partner");
}

function EmailForm({ again = false }: { again?: boolean }) {
  return (
    <form action={send} className="pp-form">
      <label className="mlo-field">
        <span>{S.email}</span>
        <input type="email" name="email" required autoComplete="email" className="mlo-input" />
      </label>
      <button type="submit" className={again ? "mlo-btn mlo-btn--ghost" : "mlo-btn"}>{again ? S.again : S.send}</button>
    </form>
  );
}

/** /partner/sign-in — D107: the agent's own sign-in (an emailed code; never Command Center's). */
export default async function PartnerSignIn({ searchParams }: { searchParams: Promise<{ e?: string; err?: string }> }) {
  if (!portalOn()) return <NotAvailable />;
  const { e, err } = await searchParams;
  if (await currentPartnerUser()) redirect("/partner");
  const waiting = e === "sent" && !!(await cookies()).get(PP_PENDING)?.value;
  return (
    <PortalShell ws={null}>
      <div className="pp-card" style={{ maxWidth: 520 }}>
        {waiting ? (
          <>
            <h1>{S.sentTitle}</h1>
            <p className="pp-lede">{S.sentLede}</p>
            {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
            <form action={enterCode} className="pp-form">
              <label className="mlo-field">
                <span>{S.code}</span>
                <input name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} className="mlo-input cc-auth__code" />
              </label>
              <RememberBox />
              <button type="submit" className="mlo-btn">{S.go}</button>
            </form>
            <details className="mlo-details">
              <summary>{S.again}</summary>
              <EmailForm again />
            </details>
          </>
        ) : (
          <>
            <h1>{S.title}</h1>
            <p className="pp-lede">{S.lede}</p>
            {e && NOTES[e] ? <div className="mlo-flash mlo-flash--ok" role="status">{NOTES[e]}</div> : null}
            {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
            <EmailForm />
            <p className="pp-note">{S.noPortal}</p>
          </>
        )}
      </div>
    </PortalShell>
  );
}
