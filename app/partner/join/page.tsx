import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { completeJoin, joinView } from "@/lib/partners/join";
import { LINK_TTL_MS, startJoinSignIn } from "@/lib/partners/auth";
import { PP_PENDING } from "@/lib/partners/doors";
import { portalOn } from "@/lib/partners/switch";
import { US_STATES } from "@/lib/us-states";
import { FREE_LINE, PORTAL as P, PRIVACY_LINE, TEXT_CONSENT } from "@/lib/content/partner-portal";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Join" };

const J = P.join;

async function join(t: string, fd: FormData) {
  "use server";
  const r = await completeJoin(t, { name: fd.get("name"), phone: fd.get("phone"), licenseState: fd.get("licenseState"), licenseNo: fd.get("licenseNo"), brokerage: fd.get("brokerage"), agree: fd.get("agree"), textUpdates: fd.get("textUpdates") });
  if (!r.ok) {
    const first = Object.values(r.errors)[0] ?? J.bad;
    redirect(`/partner/join?t=${encodeURIComponent(t)}&err=${encodeURIComponent(first)}`);
  }
  // The join link proved the inbox; the emailed code still signs this device in (build prompt §4 D107).
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const pending = await startJoinSignIn(r.user, origin);
  (await cookies()).set(PP_PENDING, pending, { httpOnly: true, secure: (h.get("x-forwarded-proto") ?? "https") === "https", sameSite: "lax", path: "/partner", maxAge: Math.floor(LINK_TTL_MS / 1000) });
  redirect("/partner/sign-in?e=sent");
}

/** /partner/join?t=… — D107: an invited agent joins: their details, the terms, optional text updates, then an emailed code. */
export default async function JoinPage({ searchParams }: { searchParams: Promise<{ t?: string; err?: string }> }) {
  if (!portalOn()) return <NotAvailable />;
  const { t, err } = await searchParams;
  const v = t ? await joinView(t) : null;
  if (!v || !t) {
    return (
      <PortalShell ws={null}>
        <div className="pp-card" style={{ maxWidth: 560 }}>
          <h1>{P.notAvailable.title}</h1>
          <p className="pp-lede">{J.bad}</p>
        </div>
      </PortalShell>
    );
  }
  const u = v.existing;
  return (
    <PortalShell ws={null}>
      <div className="pp-card" style={{ maxWidth: 640 }}>
        <h1>{J.title(v.loFirst)}</h1>
        <p className="pp-lede">{J.lede(v.loName)}</p>
        <p>{FREE_LINE}</p>
        <p>{PRIVACY_LINE}</p>
        {u ? <p className="pp-note">{J.already}</p> : null}
        {err ? <div className="mlo-flash mlo-flash--err" role="alert">{err.slice(0, 200)}</div> : null}
        <form action={join.bind(null, t)} className="pp-form">
          <p className="pp-note">Email: {v.email}</p>
          <label className="mlo-field"><span>{J.name}</span><input name="name" required minLength={2} maxLength={80} autoComplete="name" defaultValue={u?.name ?? ""} className="mlo-input" /></label>
          <label className="mlo-field"><span>{J.phone}</span><input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} defaultValue={u?.phone ?? ""} className="mlo-input" /></label>
          <label className="mlo-check">
            <input type="checkbox" name="textUpdates" value="yes" aria-describedby="pp-text-note" />
            <span>{TEXT_CONSENT.label}</span>
          </label>
          <p className="mlo-note" id="pp-text-note">{TEXT_CONSENT.note}</p>
          <label className="mlo-field">
            <span>{J.state}</span>
            <select name="licenseState" className="mlo-select" defaultValue={u?.licenseState ?? ""}>
              <option value="">—</option>
              {US_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </label>
          <label className="mlo-field"><span>{J.license}</span><input name="licenseNo" maxLength={20} pattern="[A-Za-z0-9-]{3,20}" defaultValue={u?.licenseNo ?? ""} className="mlo-input" /></label>
          <label className="mlo-field"><span>{J.brokerage}</span><input name="brokerage" maxLength={100} autoComplete="organization" defaultValue={u?.brokerage ?? ""} className="mlo-input" /></label>
          <label className="mlo-check">
            <input type="checkbox" name="agree" value="yes" required />
            <span>{J.agree} (<a href="/partner/terms" target="_blank" rel="noopener noreferrer">{J.terms}</a>)</span>
          </label>
          <button type="submit" className="mlo-btn">{J.go}</button>
        </form>
      </div>
    </PortalShell>
  );
}
