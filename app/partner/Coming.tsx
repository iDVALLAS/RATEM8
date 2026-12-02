import PortalShell, { type PortalTab } from "./PortalShell";
import NotAvailable from "./NotAvailable";
import { requirePortal } from "./session";

/** D107: an honest "coming soon" tab (Send a buyer until D109; Deals and Messages until D108). */
export default async function Coming({ tab, title, body }: { tab: PortalTab; title: string; body: string }) {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  if (!v.current) return <NotAvailable signedIn />;
  return (
    <PortalShell ws={v} active={tab}>
      <h1>{title}</h1>
      <p className="pp-lede">{body}</p>
    </PortalShell>
  );
}
