import type { Metadata } from "next";
import { PORTAL_NAME } from "@/lib/content/partner-portal";

/** D107: the partner portal's own tab title; never indexed. */
export const metadata: Metadata = { title: { template: `%s — ${PORTAL_NAME}`, default: PORTAL_NAME }, robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
