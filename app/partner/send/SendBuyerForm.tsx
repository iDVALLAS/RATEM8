"use client";

import { useRef, useState } from "react";
import PreviewSheet from "@/app/mlo/hold/PreviewSheet";
import { ActionForm } from "@/app/mlo/hold/ActionPreview";
import type { HoldResult } from "@/lib/hold/pending";
import { PRICE_RANGES, TIMELINES } from "@/lib/partners/referral-fields";
import { CONNECT_EMAIL, REFERRAL as R } from "@/lib/content/partner-portal";
import { US_STATES } from "@/lib/us-states";

const FIELDS = ["first", "last", "email", "phone", "state", "timeline", "price", "notes", "asked"] as const;
type Values = Record<(typeof FIELDS)[number], string>;

/**
 * D109: the agent's Send a buyer form. Without JavaScript it's a plain form (its button posts it). With JavaScript
 * "Preview what they'll get" checks the boxes, shows the exact email the buyer gets from the loan officer (their own
 * link is added by the server), and the D104 hold sends it after the 5-second undo. The server checks it all again.
 */
export default function SendBuyerForm({ loName, loFirst, agentName, defaultState, action, fallback }: { loName: string; loFirst: string; agentName: string; defaultState: string | null; action: (fd: FormData) => Promise<HoldResult>; fallback: (fd: FormData) => Promise<void> }) {
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Values | null>(null);
  const onOpenChange = (want: boolean) => {
    if (!want) return setOpen(false);
    const f = form.current;
    if (!f || !f.reportValidity()) return;
    const fd = new FormData(f);
    setV(Object.fromEntries(FIELDS.map((k) => [k, String(fd.get(k) ?? "")])) as Values);
    setOpen(true);
  };
  const first = v?.first.trim() || "there";
  return (
    <form ref={form} action={fallback} className="pp-form" aria-describedby="pp-send-lede">
      <div className="pp-form-row">
        <label className="mlo-field"><span>{R.first}</span><input name="first" required maxLength={60} autoComplete="off" className="mlo-input" /></label>
        <label className="mlo-field"><span>{R.last}</span><input name="last" required maxLength={60} autoComplete="off" className="mlo-input" /></label>
      </div>
      <div className="pp-form-row">
        <label className="mlo-field"><span>{R.email}</span><input name="email" type="email" required maxLength={254} autoComplete="off" className="mlo-input" /></label>
        <label className="mlo-field"><span>{R.phone}</span><input name="phone" type="tel" maxLength={30} autoComplete="off" className="mlo-input" aria-describedby="pp-send-phone" /></label>
      </div>
      <p className="pp-note" id="pp-send-phone">{R.phoneNote}</p>
      <label className="mlo-field">
        <span>{R.state}</span>
        <select name="state" required defaultValue={defaultState ?? ""} className="mlo-input" aria-describedby="pp-send-state">
          <option value="" disabled>{R.statePick}</option>
          {US_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
      </label>
      <p className="pp-note" id="pp-send-state">{R.stateNote}</p>
      <div className="pp-form-row">
        <label className="mlo-field">
          <span>{R.timeline}</span>
          <select name="timeline" required defaultValue="" className="mlo-input">
            <option value="" disabled>{R.timelinePick}</option>
            {TIMELINES.map((t) => <option key={t} value={t}>{R.timelines[t]}</option>)}
          </select>
        </label>
        <label className="mlo-field">
          <span>{R.price}</span>
          <select name="price" defaultValue="any" className="mlo-input">
            <option value="any">{R.priceAny}</option>
            {PRICE_RANGES.map((p) => <option key={p} value={p}>{R.prices[p]}</option>)}
          </select>
        </label>
      </div>
      <label className="mlo-field">
        <span>{R.notes}</span>
        <textarea name="notes" rows={3} maxLength={500} className="mlo-textarea" aria-describedby="pp-send-notes" />
      </label>
      <p className="pp-note" id="pp-send-notes">{R.notesNote}</p>
      <label className="pp-check">
        <input type="checkbox" name="asked" value="yes" required />
        <span>{R.asked(loFirst)}<span className="pp-note pp-check__note">{R.askedNote}</span></span>
      </label>
      <div className="mlo-actions">
        <PreviewSheet title={R.sheetTitle} label={R.preview} trigger={<span>{R.preview}</span>} triggerClassName="mlo-btn cc-pv-btn" submit open={open} onOpenChange={onOpenChange} dataKey="pp-buyer">
          <ActionForm hk="pp-buyer" kind="send" action={action} label={R.holdLabel}>
            {v ? (
              <>
                <dl className="pp-mail">
                  <div><dt>{R.to}</dt><dd>{v.first} {v.last} · {v.email}</dd></div>
                  <div><dt>{R.from}</dt><dd>{loName}</dd></div>
                  <div><dt>{R.subject}</dt><dd>{CONNECT_EMAIL.subject(agentName)}</dd></div>
                </dl>
                <p className="pp-preview-words">{CONNECT_EMAIL.body(first, agentName, loFirst)}</p>
                <p className="pp-preview-words pp-preview-after">{CONNECT_EMAIL.after(R.linkHere, agentName)}</p>
                {FIELDS.map((k) => <input key={k} type="hidden" name={k} value={v[k]} />)}
              </>
            ) : null}
            <p className="mlo-note">{R.foot(loFirst)}</p>
          </ActionForm>
        </PreviewSheet>
      </div>
    </form>
  );
}
