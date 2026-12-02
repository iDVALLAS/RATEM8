import type { Metadata } from "next";
import { PORTAL as P } from "@/lib/content/partner-portal";
import Coming from "../Coming";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.coming.send.title };

/** /partner/send — D107: Send a buyer is coming soon (D109: with the buyer's own say-so, nothing paid or owed). */
export default function Page() {
  return <Coming tab="send" title={P.coming.send.title} body={P.coming.send.body} />;
}
