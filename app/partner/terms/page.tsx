import type { Metadata } from "next";
import { PORTAL as P } from "@/lib/content/partner-portal";
import PortalShell from "../PortalShell";

export const metadata: Metadata = { title: "Terms" };

/** /partner/terms — D107: what the portal is and isn't, in plain words. Readable signed out. */
export default function Terms() {
  return (
    <PortalShell ws={null}>
      <div className="pp-card" style={{ maxWidth: 720 }}>
        <h1>{P.terms.title}</h1>
        <ul>
          {P.terms.lines.map((x) => <li key={x}><p>{x}</p></li>)}
        </ul>
      </div>
    </PortalShell>
  );
}
