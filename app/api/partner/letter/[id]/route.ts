import { currentPartnerUser } from "@/lib/partners/auth";
import { letterFileForAgent } from "@/lib/partners/letters";

export const dynamic = "force-dynamic";

const ID = /^[\w-]{1,80}$/;

/**
 * GET /api/partner/letter/[id] — D110: a pre-approval letter's PDF for the agent it was sent to. Their own portal
 * session, their own workspace (active), a letter that was sent, and a deal the buyer still shares with them (read
 * live: a revoked yes stops it). Never cached.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentPartnerUser();
  if (!u) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const r = ID.test(id) ? await letterFileForAgent(u, id).catch(() => null) : null;
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(r.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${r.name.replace(/[^\w .()-]/g, "_")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
