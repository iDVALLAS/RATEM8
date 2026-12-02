import type { Metadata } from "next";
import { PORTAL as P } from "@/lib/content/partner-portal";
import Coming from "../Coming";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.coming.messages.title };

/** /partner/messages — D107: messages arrive with D108. */
export default function Page() {
  return <Coming tab="messages" title={P.coming.messages.title} body={P.coming.messages.body} />;
}
