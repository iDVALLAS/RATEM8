import Link from "next/link";
import type { User } from "@/lib/accounts/store";
import { BUYERS as B, PP_LETTER as L } from "@/lib/content/partner-portal";
import { homeBuyers, shown } from "@/lib/partners/referrals";
import { homeLetters } from "@/lib/partners/letters";
import { checkInsFor } from "@/lib/partners/checkins";
import { Icon } from "../icons";
import CheckIns from "./CheckIns";

/**
 * D109: Home's card for the partner portal: buyers agents sent that the loan officer hasn't opened yet (the last 30
 * days; a "no thanks" never shows). Opening one clears it. D110: letters agents asked for, until each is answered
 * ("Make the letter"). Renders nothing when there's nothing new.
 */
export default async function PartnerHomeCards({ user }: { user: User }) {
  const [buyers, letters, due] = await Promise.all([homeBuyers(user).catch(() => []), homeLetters(user).catch(() => []), checkInsFor(user).catch(() => [])]);
  if (!buyers.length && !letters.length && !due.length) return null;
  return (
    <>
      <CheckIns due={due} home />
      {letters.length ? (
        <section id="partner-letters" aria-labelledby="partner-letters-h">
          <div className="cc-sechead"><h2 id="partner-letters-h">{L.homeTitle(letters.length)}</h2></div>
          <ol className="cc-list">
            {letters.map(({ letter: x, agentName, buyer }) => (
              <li key={x.id} className="cc-row" data-letter={x.id}>
                <span className="cc-row__icon"><Icon name="script" size={20} /></span>
                <span style={{ minWidth: 0 }}>
                  <Link href={`/mlo/partners/letters/${encodeURIComponent(x.id)}`} className="cc-row__title" style={{ color: "inherit", textDecoration: "none" }}>{L.page(buyer)}</Link>
                  <div className="cc-row__why">{L.homeLine(agentName, buyer, shown(x.at))}</div>
                </span>
                <Link className="cc-row__go" href={`/mlo/partners/letters/${encodeURIComponent(x.id)}#on-file`} aria-label={`${L.make}: ${buyer}`}>{L.make}</Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {buyers.length ? (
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
      ) : null}
    </>
  );
}
