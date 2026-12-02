/**
 * lib/mlo/page-auth.ts — who is looking at a /mlo page (D1). SERVER-ONLY.
 * Pages call these at the top; middleware only does a first pass.
 */
import { redirect } from "next/navigation";
import { currentUser, isAdmin, isOwner } from "@/lib/accounts/auth";
import type { User } from "@/lib/accounts/store";
import { adminActor } from "./auth";
import { mfaOn, mfaRequired } from "@/lib/accounts/mfa";

/** `owner` (D105): the owner's own account, or the shared Basic login (it's the owner's). */
export type Viewer = { user: User | null; admin: boolean; owner: boolean; label: string };

/** Anyone signed in (any role) or the shared admin login; otherwise to /sign-in. */
export async function requireViewer(opts: { allowWithoutMfa?: boolean } = {}): Promise<Viewer> {
  const user = await currentUser().catch(() => null);
  if (user) {
    // D34: when the owner requires a second sign-in step, set it up before anything else.
    if (!opts.allowWithoutMfa && mfaRequired() && !(await mfaOn(user.id))) redirect("/mlo/security?required=1");
    return { user, admin: isAdmin(user), owner: isOwner(user), label: user.email };
  }
  const basic = await adminActor();
  if (basic) return { user: null, admin: true, owner: true, label: basic };
  redirect("/sign-in");
}

/** Admin pages (setup, pricing, voice, training): owners, team leads and the shared login. */
export async function requireAdminPage(): Promise<Viewer> {
  const v = await requireViewer();
  if (!v.admin) redirect("/mlo");
  return v;
}

/** D105: the owner's pages (Pilot, Launch checklist): the owner and the shared login. Team leads, like everyone else, go Home. */
export async function requireOwnerPage(): Promise<Viewer> {
  const v = await requireViewer();
  if (!v.owner) redirect("/mlo");
  return v;
}
