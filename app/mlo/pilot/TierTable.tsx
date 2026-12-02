"use client";

import { useMemo, useState } from "react";
import { ActionForm } from "../hold/ActionPreview";
import PreviewSheet from "../hold/PreviewSheet";
import { TIERS as T, dollars } from "@/lib/content/membership-tiers";
import { moveToPaidAction, moveToPaidNowAction, putOnPilotAction, putOnPilotNowAction, setPilotEndAction } from "./tier-actions";

/** One row of the owner's table (built on the server by lib/membership/tiers.ts `tierRows`). */
export type TierRowView = {
  userId: string;
  name: string;
  email: string;
  roleLabel: string;
  recorded: boolean;
  status: "pilot" | "paid";
  pilotEnds: string | null;
  endedDaysAgo: number | null;
  plan: "capped" | "unlimited";
  planLabel: string;
  feeCents: number;
  suggestedFeeCents: number | null;
  paidFrom: string | null;
};
export type PlanOption = { id: "capped" | "unlimited"; label: string; priceCents: number };

const feeText = (cents: number | null) => (cents && cents > 0 ? (cents / 100).toFixed(cents % 100 ? 2 : 0) : "");

/**
 * D105: Pilot and paid. One card per loan officer: their badge, the pilot's end (highlighted once it's past), the AI
 * plan and the fee. Pilots can be picked (one box each, "Select all N on pilot"), and a sticky bar moves them to paid
 * together, through the same preview and a 1.5-second hold (it's money), then 5 seconds to undo.
 */
export default function TierTable({ rows, plans, today }: { rows: TierRowView[]; plans: PlanOption[]; today: string }) {
  const pilots = useMemo(() => rows.filter((r) => r.status === "pilot"), [rows]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const live = pilots.filter((r) => picked.has(r.userId));
  const allOn = pilots.length > 0 && live.length === pilots.length;
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  if (!rows.length) return <p className="mlo-note">{T.none}</p>;
  return (
    <div className="cc-tiers-wrap">
      {pilots.length > 1 ? (
        <label className="mlo-check cc-tiers__all">
          <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(pilots.map((r) => r.userId)))} />
          <span>{T.selectAll(pilots.length)}</span>
        </label>
      ) : null}
      <ul className="cc-tiers" aria-label={T.heading}>
        {rows.map((r) => (
          <li key={r.userId} className="cc-tier" data-picked={picked.has(r.userId) ? "" : undefined} data-tier={r.status} data-ended={r.endedDaysAgo !== null ? "" : undefined}>
            {r.status === "pilot" ? (
              <label className="cc-tier__pick">
                <input type="checkbox" checked={picked.has(r.userId)} onChange={() => toggle(r.userId)} aria-label={T.select(r.name)} />
              </label>
            ) : (
              <span className="cc-tier__pick" aria-hidden="true" />
            )}
            <div className="cc-tier__who">
              <p className="cc-tier__name">
                <strong>{r.name}</strong> <span className={`cc-reach ${r.status === "pilot" ? "cc-reach--plain" : "cc-reach--ok"}`}>{T.badge[r.status]}</span>
              </p>
              <p className="cc-tier__line"><span className="cc-nowrap">{r.roleLabel}</span> · <span className="cc-tier__email">{r.email}</span></p>
            </div>
            <div className="cc-tier__facts">
              {r.status === "pilot" ? (
                r.endedDaysAgo !== null ? (
                  <p><span className="cc-reach cc-reach--bad">{T.endedAgo(r.endedDaysAgo)}</span></p>
                ) : (
                  <p>{r.pilotEnds ? T.endsOn(r.pilotEnds) : T.noEnd}</p>
                )
              ) : r.paidFrom ? (
                <p>{T.paidFrom(r.paidFrom)}</p>
              ) : !r.recorded ? (
                <p className="mlo-note">{T.notRecorded}</p>
              ) : null}
              <p className="cc-tier__plan">
                <span className="cc-nowrap">{r.planLabel}</span> · <span className="cc-nowrap">{r.status === "pilot" ? T.pilotFee : r.recorded ? T.perMonth(r.feeCents) : "—"}</span>
              </p>
            </div>
            <div className="cc-tier__acts">
              {r.status === "pilot" ? (
                <>
                  <details className="cc-tier__end">
                    <summary className="mlo-btn mlo-btn--ghost">{T.setEnd}</summary>
                    <form action={setPilotEndAction.bind(null, r.userId)} className="cc-tier__endform">
                      <label className="mlo-field">
                        <span>{T.setEndLabel}</span>
                        <input type="date" name="ends" className="mlo-input" defaultValue={r.pilotEnds ?? ""} min="2020-01-01" max="2100-12-31" />
                      </label>
                      <p className="mlo-note">{T.setEndNote}</p>
                      <button type="submit" className="mlo-btn">{T.setEndSave}</button>
                    </form>
                  </details>
                  <MovePaid rows={[r]} plans={plans} today={today} />
                </>
              ) : (
                <PutOnPilot row={r} plans={plans} />
              )}
            </div>
          </li>
        ))}
      </ul>
      {live.length > 0 ? (
        <div className="cc-bulkbar" role="region" aria-label={T.picked(live.length)}>
          <p className="cc-bulkbar__count"><strong>{T.picked(live.length)}</strong></p>
          <div className="cc-bulkbar__row">
            <MovePaid rows={live} plans={plans} today={today} batch />
            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setPicked(new Set())}>{T.clear}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * "Move to paid": tier, fee and start date, then a 1.5-second hold. The fee starts as the person's earlier fee when
 * there was one, else the tier's price (lib/config.ts AI_PLANS priceCents); picking a tier fills in its price, and the
 * owner can type a different fee for this person.
 */
function MovePaid({ rows, plans, today, batch = false }: { rows: TierRowView[]; plans: PlanOption[]; today: string; batch?: boolean }) {
  const ids = rows.map((r) => r.userId).join(",");
  const one = rows.length === 1 ? rows[0] : null;
  const plan = one ? one.plan : rows.every((r) => r.plan === rows[0].plan) ? rows[0].plan : "capped";
  const priceOf = (id: string) => plans.find((p) => p.id === id)?.priceCents ?? null;
  const earlier = one ? one.suggestedFeeCents : sameFee(rows);
  const [fee, setFee] = useState(() => feeText(earlier && earlier > 0 ? earlier : priceOf(plan)));
  const [usedEarlier, setUsedEarlier] = useState(() => !!earlier && earlier > 0);
  const label = batch ? T.moveBatch(rows.length) : T.moveToPaid;
  return (
    <PreviewSheet
      title={T.moveTitle(rows.length, one?.name)}
      sub={batch ? T.batchSame : undefined}
      label={batch ? T.moveBatchLabel(rows.length) : T.moveLabel(one?.name ?? "")}
      trigger={<span>{label}</span>}
      triggerClassName={batch ? "mlo-btn" : "mlo-btn cc-pv-btn"}
      dataKey={`paid:${batch ? "batch" : ids}`}
    >
      <ActionForm hk={`paid:${ids}`} kind="other" action={moveToPaidNowAction.bind(null, ids)} fallback={moveToPaidAction.bind(null, ids)} label={batch ? T.holdAll(rows.length) : T.holdOne} plainLabel={T.plainMove} long>
        {batch ? (
          <ul className="cc-pv__batch cc-tier__names">
            {rows.map((r) => <li key={r.userId}><strong>{r.name}</strong> <span className="mlo-note">· {r.planLabel}</span></li>)}
          </ul>
        ) : null}
        <fieldset className="cc-radios">
          <legend>{T.tier}</legend>
          {plans.map((p) => (
            <label key={p.id} className="mlo-check">
              <input
                type="radio"
                name="plan"
                value={p.id}
                defaultChecked={p.id === plan}
                required
                onChange={() => {
                  setFee(feeText(p.priceCents));
                  setUsedEarlier(false);
                }}
              />
              <span>{T.planPick(p.label, p.priceCents)}</span>
            </label>
          ))}
        </fieldset>
        <label className="mlo-field">
          <span>{T.fee}</span>
          <input name="fee" className="mlo-input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} required pattern="\$?\d{1,5}(\.\d{1,2})?" placeholder="99" autoComplete="off" />
        </label>
        <p className="mlo-note">{usedEarlier ? T.feeHint : T.feeTier}</p>
        <label className="mlo-field">
          <span>{T.from}</span>
          <input type="date" name="from" className="mlo-input" defaultValue={today} required min="2020-01-01" max="2100-12-31" />
        </label>
        <div className="cc-pv__info"><p>{T.recordsOnly}</p></div>
      </ActionForm>
    </PreviewSheet>
  );
}

/** "Put on pilot" for someone paid: the AI plan and an optional end date, then a 1-second hold. Their fee is kept. */
function PutOnPilot({ row, plans }: { row: TierRowView; plans: PlanOption[] }) {
  const kept = row.feeCents > 0 ? dollars(row.feeCents) : row.suggestedFeeCents ? dollars(row.suggestedFeeCents) : null;
  return (
    <PreviewSheet title={T.pilotTitle(row.name)} label={T.pilotLabel(row.name)} trigger={<span>{T.putOnPilot}</span>} triggerClassName="mlo-btn mlo-btn--ghost cc-pv-btn" dataKey={`pilot:${row.userId}`}>
      <ActionForm hk={`pilot:${row.userId}`} kind="other" action={putOnPilotNowAction.bind(null, row.userId)} fallback={putOnPilotAction.bind(null, row.userId)} label={T.holdPilot} plainLabel={T.plainPilot}>
        <fieldset className="cc-radios">
          <legend>{T.tier}</legend>
          {plans.map((p) => (
            <label key={p.id} className="mlo-check">
              <input type="radio" name="plan" value={p.id} defaultChecked={p.id === row.plan} required />
              <span>{T.planPick(p.label, p.priceCents)}</span>
            </label>
          ))}
        </fieldset>
        <label className="mlo-field">
          <span>{T.pilotEnds}</span>
          <input type="date" name="ends" className="mlo-input" min="2020-01-01" max="2100-12-31" />
        </label>
        <div className="cc-pv__info">
          <p>{T.pilotWhat(kept)}</p>
          <p>{T.recordsOnly}</p>
        </div>
      </ActionForm>
    </PreviewSheet>
  );
}

/** The fee every picked person shares (to prefill a batch), else null. */
function sameFee(rows: TierRowView[]): number | null {
  const fees = [...new Set(rows.map((r) => r.suggestedFeeCents ?? 0))];
  return fees.length === 1 && fees[0] > 0 ? fees[0] : null;
}

