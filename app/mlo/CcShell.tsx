import { Suspense } from "react";
import { after } from "next/server";
import { currentUser, isAdmin, isOwner, ROLE_LABELS } from "@/lib/accounts/auth";
import { adminActor } from "@/lib/mlo/auth";
import { listTenants } from "@/lib/pricing/tenants";
import { conciergeStore } from "@/lib/concierge/store";
import CcTopBar from "./CcTopBar";
import Folds from "./Folds";
import { HashOpen } from "./FixIt";
import { pilotOn } from "@/lib/pilot/service";
import { repliesWaiting } from "@/lib/messaging/replies";
import { floatOn } from "@/lib/concierge/float/switch";
import ConciergeFloat from "./ConciergeFloat";
import HoldRoot from "./hold/HoldRoot";
import NavProgress from "./NavProgress";
import { prefsFor } from "@/lib/profile/prefs";
import "./cc-shell.css";
import "./hold/hold.css";

/**
 * D43: the Command Center frame. Every /mlo page renders inside it in place
 * of the public site's PageShell, so the back office has its own top bar
 * (grouped menus, the theme toggle, your account) and phone tabs, and no
 * public menu or footer. The palette is Command Center's own, brighter,
 * and follows the Night, Dim and Paper toggle (cc-shell.css).
 */
export default async function CcShell({ children }: { children: React.ReactNode; crumbs?: unknown; className?: string; mainClassName?: string; stickyCta?: boolean }) {
  const user = await currentUser().catch(() => null);
  const basic = user ? null : await adminActor().catch(() => null);
  const admin = user ? isAdmin(user) : !!basic;
  // D105: Pilot and the Launch checklist are the owner's (the shared login is theirs too).
  const owner = user ? isOwner(user) : !!basic;
  const [drafts, replies] = user ? await Promise.all([conciergeStore().proposals(user.id, "pending").then((x) => x.length).catch(() => 0), repliesWaiting(user).catch(() => 0)]) : [0, 0];
  // D71: the loan officer's own Full-auto messages that are due go out after this page is sent (never slows it).
  if (user && user.role !== "assistant") {
    after(async () => {
      const { sendQueuedOnOpen } = await import("@/lib/loa/autopilot");
      await sendQueuedOnOpen(user).catch(() => undefined);
      // D121: a list email still sending (cut off, or waiting for today's limit) picks up again.
      const { resumeListEmails } = await import("@/lib/contacts/list-email");
      await resumeListEmails(user).catch(() => 0);
    });
  }
  // D79: new-lead alerts that waited for the notification hours go out once they're open.
  if (user) {
    after(async () => {
      const { sendHeldAlerts } = await import("@/lib/leads/alert");
      await sendHeldAlerts(user).catch(() => undefined);
    });
  }
  // D98: the floating Concierge, for anyone signed in with their own account (the sign-in pages use CcAuthShell, not this).
  const float = !!user && user.status === "active" && floatOn();
  // D104: whether this person has seen the one-time "press and hold" tip (their settings, not the browser).
  const tipSeen = user ? (await prefsFor(user).catch(() => null))?.holdTipSeen ?? false : true;
  return (
    <div className="cc-app">
      <CcTopBar admin={admin} owner={owner} signedIn={!!user} pilot={pilotOn()} name={user?.name ?? (basic ? "Shared admin login" : "")} email={user?.email ?? ""} role={user ? ROLE_LABELS[user.role] : ""} tenantId={listTenants()[0]?.id ?? ""} badges={{ concierge: drafts, inbox: replies }} float={float} />
      <HoldRoot tipSeen={tipSeen}>
        <main id="main" className="cc-main">{children}</main>
      </HoldRoot>
      {float ? <ConciergeFloat /> : null}
      <Folds />
      {/* D100: ?focus= and #anchors land in the right box on every page. */}
      <Suspense fallback={null}>
        <HashOpen />
      </Suspense>
      {/* D119: a click on a link shows at once that the next page is on its way. */}
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <footer className="cc-foot">
        <span>MLO Command Center · for licensed loan officers</span>
        <a href="/" target="_blank" rel="noopener noreferrer">loanm8.com</a>
      </footer>
    </div>
  );
}
