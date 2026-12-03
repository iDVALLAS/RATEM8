import { accountStore } from "@/lib/accounts/store";
import { icsFor, partnerForIcal } from "@/lib/partners/ical";
import { loPortalOn } from "@/lib/partners/invite";
import { portalOn } from "@/lib/partners/switch";

/**
 * GET /api/partner/ical/<token> — D108: an agent's closings calendar (signed, revocable; lib/partners/ical.ts).
 * No cookie is needed (calendar apps have none), so the link itself is the key: 404 for anything not current.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!portalOn()) return notFound();
  const p = await partnerForIcal(decodeURIComponent(token).replace(/\.ics$/, "")).catch(() => null);
  if (!p || !(await loPortalOn(p.ownerUserId))) return notFound();
  const lo = await accountStore().userById(p.ownerUserId);
  if (!lo || lo.status !== "active") return notFound();
  const body = await icsFor(p, (lo.name || "").split(/\s+/)[0] ?? "");
  return new Response(body, { status: 200, headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
