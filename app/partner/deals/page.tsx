import type { Metadata } from "next";
import { PORTAL as P } from "@/lib/content/partner-portal";
import Coming from "../Coming";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.coming.deals.title };

/** /partner/deals — D107: shared deals arrive with D108. */
export default function Page() {
  return <Coming tab="deals" title={P.coming.deals.title} body={P.coming.deals.body} />;
}
