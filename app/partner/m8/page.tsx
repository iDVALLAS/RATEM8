import type { Metadata } from "next";
import { PORTAL as P } from "@/lib/content/partner-portal";
import { ppM8On } from "@/lib/partners/switch";
import PortalShell from "../PortalShell";
import NotAvailable from "../NotAvailable";
import { requirePortal } from "../session";
import AgentM8 from "./AgentM8";
import "../deal.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: P.m8.title };

const M = P.m8;

/** /partner/m8 — D108: general financing questions for agents, AI disclosure first (PP_M8="false" turns it off). */
export default async function AskM8Page() {
  const v = await requirePortal();
  if (v.off) return <NotAvailable />;
  if (!v.current) return <NotAvailable signedIn />;
  return (
    <PortalShell ws={v} active="more">
      <h1>{M.title}</h1>
      {ppM8On() ? (
        <AgentM8 copy={{ disclosure: M.disclosure, start: M.start, box: M.box, ask: M.ask, thinking: M.thinking, suggest: M.suggest, you: P.messages.you, m8: "M8", error: M.noMatch(v.current.loFirst) }} questions={M.faq.slice(0, 4).map((f) => f.q)} />
      ) : (
        <p className="pp-lede">{M.off}</p>
      )}
    </PortalShell>
  );
}
