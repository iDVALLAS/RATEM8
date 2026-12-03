import ThemeToggle from "@/components/ThemeToggle";
import { Icon } from "@/app/mlo/icons";
import type { IconName } from "@/app/mlo/nav";
import { PORTAL as P, PORTAL_NAME, portalTitle } from "@/lib/content/partner-portal";
import type { Workspace } from "@/lib/partners/service";
import HoldRoot from "@/app/mlo/hold/HoldRoot";
import "@/app/mlo/cc-shell.css";
import "@/app/mlo/mlo.css";
import "@/app/mlo/hold/hold.css";
import "./portal.css";

export type PortalTab = "home" | "deals" | "send" | "messages" | "more";
const TABS: { key: PortalTab; href: string; icon: IconName }[] = [
  { key: "home", href: "/partner", icon: "home" },
  { key: "deals", href: "/partner/deals", icon: "pipeline" },
  { key: "send", href: "/partner/send", icon: "send" },
  { key: "messages", href: "/partner/messages", icon: "message" },
  { key: "more", href: "/partner/more", icon: "gear" },
];

/** The portal's name with its M8 in green (the wordmark rule). */
function Brand({ href }: { href: string }) {
  const i = PORTAL_NAME.lastIndexOf("M8");
  return (
    <a className="pp-brand" href={href} aria-label={`${PORTAL_NAME}: home`}>
      {i >= 0 ? <>{PORTAL_NAME.slice(0, i)}<span className="cc-m8">M8</span>{PORTAL_NAME.slice(i + 2)}</> : PORTAL_NAME}
    </a>
  );
}

/**
 * D107: the frame for the agent's side. Command Center's look (its palette and parts) with its own slim bar,
 * "Your Agent M8 with <LO first name>", a switcher when the agent works with more than one loan officer, and
 * five tabs (Home · Deals · Send a buyer · Messages · More): pills on a computer, bottom tabs on a phone.
 * Nothing from Command Center's menus, account or Concierge is here.
 */
export default function PortalShell({ ws, active, children }: { ws: { current: Workspace | null; all: Workspace[] } | null; active?: PortalTab; children: React.ReactNode }) {
  const signedIn = !!ws?.current;
  return (
    <div className="cc-app pp-app">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="cc-bar">
        <div className="cc-bar__in pp-bar__in">
          <Brand href={signedIn ? "/partner" : "/partner/sign-in"} />
          {ws?.current ? <p className="pp-title">{portalTitle(ws.current.loFirst)}</p> : <span className="pp-title" />}
          {ws && ws.all.length > 1 ? (
            <details className="cc-menu pp-switch">
              <summary className="mlo-btn mlo-btn--ghost">{P.home.switchLabel}: {ws.current?.loFirst}</summary>
              <div className="cc-menu__panel cc-menu__panel--end">
                {ws.all.map((w) => (
                  <a key={w.partner.id} className={`cc-menu__item${w.partner.id === ws.current?.partner.id ? " is-active" : ""}`} href={`/api/partner/switch?w=${encodeURIComponent(w.partner.id)}`} aria-current={w.partner.id === ws.current?.partner.id ? "true" : undefined}>
                    <span className="cc-menu__text"><span className="cc-menu__label">{portalTitle(w.loFirst)}</span></span>
                  </a>
                ))}
              </div>
            </details>
          ) : null}
          <div className="cc-bar__end"><ThemeToggle /></div>
        </div>
      </header>
      {signedIn ? (
        <nav className="pp-nav" aria-label={PORTAL_NAME}>
          {TABS.map((t) => (
            <a key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}><Icon name={t.icon} size={18} />{P.tabs[t.key]}</a>
          ))}
        </nav>
      ) : null}
      {/* D109: the D104 hold and its "Sending in 5s… Undo" line (no tip: the tip's setting is Command Center's). */}
      <main id="main" className="pp-main"><HoldRoot tipSeen>{children}</HoldRoot></main>
      {signedIn ? (
        <nav className="pp-tabs" aria-label={`${PORTAL_NAME} tabs`}>
          {TABS.map((t) => (
            <a key={t.key} href={t.href} className={`cc-tab${active === t.key ? " is-active" : ""}`} aria-current={active === t.key ? "page" : undefined}>
              <span className="cc-tab__icon"><Icon name={t.icon} size={22} /></span>
              <span className="cc-tab__label">{P.tabs[t.key]}</span>
            </a>
          ))}
        </nav>
      ) : null}
      <footer className="cc-foot">
        <span>{PORTAL_NAME} · for real estate agents</span>
        <span className="cc-auth__links"><a href="/partner/terms">Terms</a><a href="/privacy">Privacy</a></span>
      </footer>
    </div>
  );
}
