import EqualHousingLogo from "@/components/legal/EqualHousingLogo";
import { PP_MARKETING as M } from "@/lib/content/partner-portal";
import { splitOf } from "@/lib/partners/respa";
import { dollars } from "@/lib/partners/comarketing";
import type { CoMarketing } from "@/lib/partners/store";

/**
 * D111: a co-marketing plan's terms (each cost line and whose it is, each side's share, why the split is fair, who
 * pays the vendor) and the piece itself with both sign-offs and Equal Housing Opportunity. The same view on both
 * sides; `side` only changes the words ("Yours" / "Only mine").
 */
export function PlanTerms({ piece, side }: { piece: CoMarketing; side: "lo" | "agent" }) {
  const s = splitOf(piece);
  const whose = side === "lo" ? M.whose : M.whoseAgentView;
  return (
    <div className="pp-terms" data-terms={piece.terms ?? ""}>
      {piece.lines.length ? (
        <div className="pp-costs-wrap"><table className="pp-costs">
          <caption className="sr-only">{M.costsHeading}</caption>
          <thead>
            <tr>
              <th scope="col">{M.fLabel}</th>
              <th scope="col">{M.fWhose}</th>
              <th scope="col" className="pp-costs__amt">{M.fAmount}</th>
            </tr>
          </thead>
          <tbody>
            {piece.lines.map((l, i) => (
              <tr key={i} data-whose={l.whose}>
                <th scope="row">{l.label}</th>
                <td>{whose[l.whose]}</td>
                <td className="pp-costs__amt">{dollars(l.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : (
        <p className="pp-note">{M.noCost}</p>
      )}
      {s.totalCents ? <p className="pp-split" data-split>{side === "lo" ? M.totals(dollars(s.totalCents), dollars(s.loCents), dollars(s.agentCents)) : M.totalsAgentView(dollars(s.totalCents), dollars(s.agentCents), dollars(s.loCents))}</p> : null}
      <dl className="pp-facts pp-terms__facts">
        <div>
          <dt>{M.splitHeading}</dt>
          <dd>{side === "lo" ? M.splitLo(piece.loPct) : M.splitAgent(piece.loPct)}</dd>
        </div>
        {piece.basis ? (
          <div>
            <dt>{M.basisShown}</dt>
            <dd>{piece.basis}</dd>
          </div>
        ) : null}
        <div>
          <dt>{M.fPaidBy}</dt>
          <dd>{(side === "lo" ? M.paidBy : M.paidByAgentView)[piece.paidBy]}</dd>
        </div>
      </dl>
      <p className="pp-note">{M.rule}</p>
    </div>
  );
}

export function PieceCard({ words, loSignoff, agentSignoff, title }: { words: string; loSignoff: string; agentSignoff: string; title: string }) {
  return (
    <article className="pp-piece" aria-label={title} data-piece>
      <p className="pp-piece__words">{words}</p>
      <div className="pp-piece__signs">
        <div>
          <p className="pp-piece__role">{M.signAgent}</p>
          <p className="pp-piece__sign">{agentSignoff}</p>
        </div>
        <div>
          <p className="pp-piece__role">{M.signLo}</p>
          <p className="pp-piece__sign">{loSignoff}</p>
        </div>
      </div>
      <div className="pp-piece__eho">
        <EqualHousingLogo size={28} label={M.ehoLabel} />
        <span>{M.ehoLabel}</span>
      </div>
    </article>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

/** The agreement record: what happened, when and by whom (the loan officer's email or "the agent"). */
export function PlanLog({ piece, agentName, loName }: { piece: CoMarketing; agentName: string; loName?: string }) {
  return (
    <ol className="pp-log">
      {[...piece.log].reverse().filter((e) => !loName || (e.what !== "expense" && e.what !== "expense_dropped")).map((e, i) => (
        <li key={i}>
          <span className="pp-log__what">{M.log[e.what] ?? e.what}</span>
          <span className="pp-log__meta">{when(e.at)} · {e.by.startsWith("partner:") ? agentName : e.by === "system" ? M.bySystem : loName || e.by}</span>
        </li>
      ))}
    </ol>
  );
}
