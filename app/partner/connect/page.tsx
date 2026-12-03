import type { Metadata } from "next";
import ThemeToggle from "@/components/ThemeToggle";
import { CONNECT as C } from "@/lib/content/partner-portal";
import { connectView } from "@/lib/partners/referrals";
import { BUYER_CHANNELS } from "@/lib/partners/referral-fields";
import { answerConnectAction } from "../actions";
import "@/app/mlo/cc-shell.css";
import "@/app/mlo/mlo.css";
import "../portal.css";
import "../deal.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { absolute: "Your answer" }, robots: { index: false, follow: false } };

/** The buyer's page has its own plain frame: no portal tabs, no sign-in, nothing about agents' accounts. */
function Frame({ company, children }: { company: string; children: React.ReactNode }) {
  return (
    <div className="cc-app pp-app">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="cc-bar">
        <div className="cc-bar__in pp-bar__in">
          <span className="pp-brand pp-brand--plain">{company}</span>
          <span className="pp-title" />
          <div className="cc-bar__end"><ThemeToggle /></div>
        </div>
      </header>
      <main id="main" className="pp-main">{children}</main>
      <footer className="cc-foot">
        <span>{C.foot}</span>
        <span className="cc-auth__links"><a href="/terms">Terms</a><a href="/privacy">Privacy</a></span>
      </footer>
    </div>
  );
}

/**
 * /partner/connect?t=… — D109: the buyer's own link. They choose how the loan officer may reach them (every box
 * starts unticked) and whether their agent may be kept updated, or say no thanks. Their answer, in the words on this
 * page, is what's recorded; the agent's "my buyer asked me" never is. One answer per link.
 */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ t?: string; done?: string; err?: string }> }) {
  const { t, done, err } = await searchParams;
  const v = await connectView(t);
  if (!v) {
    return (
      <Frame company="">
        <div className="pp-card pp-connect">
          <h1>{C.title("")}</h1>
          <p className="pp-lede">{C.bad}</p>
        </div>
      </Frame>
    );
  }
  const a = v.referral.answer;
  const company = v.company;
  if (a) {
    return (
      <Frame company={company}>
        <div className="pp-card pp-connect" role="status">
          <h1>{C.title(v.loName)}</h1>
          <p className="pp-lede">{done ? (a.yes ? C.thanksYes(v.loName) : C.thanksNo(v.loName)) : C.answered}</p>
        </div>
      </Frame>
    );
  }
  const token = String(t);
  return (
    <Frame company={company}>
      <div className="pp-card pp-connect">
        <h1>{C.title(v.loName)}</h1>
        <p className="pp-lede">{C.lede(v.agentName, v.loName)}</p>
        <div className="pp-who" aria-label={C.who}>
          <span className="pp-who__name">{v.loName}{v.loNmls ? ` · NMLS ${v.loNmls}` : ""}</span>
          <span className="pp-note">{company}{v.companyNmls ? ` · NMLS ${v.companyNmls}` : ""}</span>
        </div>
        {err ? <div className="mlo-flash mlo-flash--err" role="alert" id="answer">{err.slice(0, 200)}</div> : null}
        <form className="pp-form" action={answerConnectAction.bind(null, token, true)}>
          <fieldset className="pp-ways">
            <legend>{C.ways}</legend>
            {BUYER_CHANNELS.map((ch) => (
              <label key={ch} className="pp-check"><input type="checkbox" name="ways" value={ch} /><span>{C.channels[ch]}</span></label>
            ))}
          </fieldset>
          {v.last4 ? (
            <p className="pp-note">{C.phoneOnFile(v.last4)}</p>
          ) : (
            <label className="mlo-field"><span>{C.phone}</span><input name="phone" type="tel" maxLength={30} autoComplete="tel" className="mlo-input" /></label>
          )}
          <p className="pp-consent">{C.consent(v.loName, company)}</p>
          {v.shares ? (
            <p className="pp-note">{C.shared(v.agentName)}</p>
          ) : v.agentActive ? (
            <label className="pp-check"><input type="checkbox" name="share" value="yes" /><span>{C.share(v.agentName)}</span></label>
          ) : null}
          <div className="mlo-actions">
            <button type="submit" className="mlo-btn">{C.yes}</button>
            <button type="submit" className="mlo-btn mlo-btn--ghost" formAction={answerConnectAction.bind(null, token, false)} formNoValidate>{C.no}</button>
          </div>
        </form>
      </div>
    </Frame>
  );
}
