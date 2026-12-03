import Link from "next/link";
import type { User } from "@/lib/accounts/store";
import { BUYERS as B } from "@/lib/content/partner-portal";
import { homeBuyers, shown } from "@/lib/partners/referrals";
import { Icon } from "../icons";

/**
 * D109: Home's card for the partner portal: buyers agents sent that the loan officer hasn't opened yet (the last 30
 * days; a "no thanks" never shows). Opening one clears it. Renders nothing when there's nothing new.
 */
export default async function PartnerHomeCards({ user }: { user: User }) {
  const buyers = await homeBuyers(user).catch(() => []);
  if (!buyers.length) return null;
  return (
    <section id="partner-buyers" aria-labelledby="partner-buyers-h">
      <div className="cc-sechead"><h2 id="partner-buyers-h">{B.homeTitle(buyers.length)}</h2></div>
      <ol className="cc-list">
        {buyers.map(({ referral: r, agentName }) => (
          <li key={r.id} className="cc-row" data-referral={r.id}>
            <span className="cc-row__icon"><Icon name="lead" size={20} /></span>
            <span style={{ minWidth: 0 }}>
              <Link href={`/mlo/partners/buyers/${encodeURIComponent(r.id)}`} className="cc-row__title" style={{ color: "inherit", textDecoration: "none" }}>{r.buyerFirst} {r.buyerLast}</Link>
              <div className="cc-row__why">{B.homeLine(agentName, shown(r.at), r.answer?.yes ? B.homeState.yes : r.emailed ? B.homeState.waiting : B.homeState.notEmailed)}</div>
            </span>
            <Link className="cc-row__go" href={`/mlo/partners/buyers/${encodeURIComponent(r.id)}`} aria-label={`${B.open}: ${r.buyerFirst} ${r.buyerLast}`}>{B.open}</Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
