import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace, type Workspace } from "@/lib/partners/service";
import type { PartnerUser } from "@/lib/partners/store";
import { portalOn } from "@/lib/partners/switch";

export type PortalViewer = { off: true } | { off: false; user: PartnerUser; current: Workspace | null; all: Workspace[] };

/**
 * D107: who is looking at a /partner page. The portal off (PP_PORTAL="false") → the calm "not available" page;
 * nobody signed in → the portal's own sign-in (never Command Center's); signed in with no open workspace (paused,
 * removed, or the loan officer turned theirs off) → "not available" too.
 */
export async function requirePortal(): Promise<PortalViewer> {
  if (!portalOn()) return { off: true };
  const user = await currentPartnerUser();
  if (!user) redirect("/partner/sign-in");
  const wanted = (await cookies()).get(PP_WORKSPACE)?.value ?? null;
  const { current, all } = await pickWorkspace(user, wanted);
  return { off: false, user, current, all };
}
