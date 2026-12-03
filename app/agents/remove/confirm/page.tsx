import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/components/PageShell";
import { AGENT_FINDER } from "@/lib/content/agent-finder";
import { confirmRemovalAction } from "../actions";
import "../../../mlo/finder/finder.css";

export const metadata: Metadata = { title: "Confirm your request", robots: { index: false, follow: false } };

const R = AGENT_FINDER.remove;

/** /agents/remove/confirm?t=… — the emailed link (D106). A button confirms (a POST), so opening the link alone does nothing. */
export default async function ConfirmRemove({ searchParams }: { searchParams: Promise<{ t?: string; r?: string }> }) {
  const { t, r } = await searchParams;
  const token = typeof t === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(t) ? t : null;
  return (
    <PageShell>
      <div className="fd-public">
        <h1>{R.confirmTitle}</h1>
        {r === "ok" ? (
          <p className="fd-msg" role="status">{R.confirmed}</p>
        ) : r === "bad" || !token ? (
          <p className="fd-msg" role="status">{R.confirmBad}</p>
        ) : (
          <form action={confirmRemovalAction.bind(null, token)}>
            <p>{R.confirmBody}</p>
            <button type="submit">{R.confirm}</button>
          </form>
        )}
        <p><Link href="/privacy">{R.privacy}</Link></p>
      </div>
    </PageShell>
  );
}
