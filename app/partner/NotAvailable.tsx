import { PORTAL as P } from "@/lib/content/partner-portal";
import PortalShell from "./PortalShell";

/** D107: the calm page for a switched-off portal, a paused or removed workspace, or a loan officer's portal turned off. */
export default function NotAvailable({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <PortalShell ws={null}>
      <h1>{P.notAvailable.title}</h1>
      <p className="pp-lede">{P.notAvailable.body}</p>
      {signedIn ? (
        <form action="/api/partner/signout" method="post"><button type="submit" className="mlo-btn mlo-btn--ghost">{P.more.signOut}</button></form>
      ) : null}
    </PortalShell>
  );
}
