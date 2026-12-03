import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/components/PageShell";
import { AGENT_FINDER } from "@/lib/content/agent-finder";
import { US_STATES } from "@/lib/us-states";
import { requestRemovalAction } from "./actions";
import "../../mlo/finder/finder.css";

export const metadata: Metadata = { title: "Leave me out of Agent Finder", robots: { index: false, follow: false } };

const R = AGENT_FINDER.remove;

/**
 * /agents/remove — public (D106, linked from /privacy): a real estate agent asks to be left out of Agent Finder for
 * every loan officer, with their license state, license number and business email. It takes effect at once; when
 * email is set up a link confirms it was them, else the owner reviews it. Public in stealth and while locked.
 */
export default async function RemoveMe({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { r } = await searchParams;
  const done = r === "emailed" || r === "review";
  const err = r === "state" || r === "license" || r === "email" || r === "busy" ? R.errors[r] : null;
  return (
    <PageShell>
      <div className="fd-public">
        <h1>{R.title}</h1>
        <p>{R.sub}</p>
        {done ? (
          <p className="fd-msg" role="status">{R.done} {r === "emailed" ? R.doneEmailed : R.doneReview}</p>
        ) : (
          <form action={requestRemovalAction}>
            {err ? <p className="fd-msg fd-msg--bad" role="alert">{err}</p> : null}
            <label>
              {R.state}
              <select name="state" required defaultValue="">
                <option value="" disabled>{R.pickState}</option>
                {US_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </select>
            </label>
            <label>
              {R.license}
              <input name="license" required minLength={3} maxLength={40} autoComplete="off" inputMode="text" />
            </label>
            <label>
              {R.email}
              <input name="email" type="email" required maxLength={200} autoComplete="email" />
              <span className="fd-hint">{R.emailHint}</span>
            </label>
            <button type="submit">{R.submit}</button>
          </form>
        )}
        <p><Link href="/privacy">{R.privacy}</Link></p>
      </div>
    </PageShell>
  );
}
