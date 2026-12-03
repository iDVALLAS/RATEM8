"use client";

import { useRef, useState } from "react";
import PreviewSheet from "@/app/mlo/hold/PreviewSheet";
import { ActionForm } from "@/app/mlo/hold/ActionPreview";
import type { HoldResult } from "@/lib/hold/pending";
import { PP_LETTER as L } from "@/lib/content/partner-portal";
import { cleanAddress, money, priceCents } from "@/lib/partners/letter-words";

const FIELDS = ["loanId", "amount", "address"] as const;
type Values = Record<(typeof FIELDS)[number], string>;

/**
 * D110: the agent asks for a pre-approval letter. Without JavaScript a plain form; with it, "Ask for a letter" shows
 * the exact words that go into the deal's messages, then the D104 hold sends them after the 5-second undo. The server
 * checks it all again (a shared purchase deal, a whole-dollar price, a plain address).
 */
export default function AskLetterForm({ deals, picked, loFirst, action, fallback }: { deals: { loanId: string; name: string }[]; picked: string | null; loFirst: string; action: (fd: FormData) => Promise<HoldResult>; fallback: (fd: FormData) => Promise<void> }) {
  const form = useRef<HTMLFormElement>(null);
  const amountBox = useRef<HTMLInputElement>(null);
  const addressBox = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Values | null>(null);
  const onOpenChange = (want: boolean) => {
    if (!want) return setOpen(false);
    const f = form.current;
    if (!f) return;
    // The same checks the server makes, said beside the box before the preview opens.
    amountBox.current?.setCustomValidity(priceCents(amountBox.current.value) === null ? L.errors.amount : "");
    addressBox.current?.setCustomValidity(cleanAddress(addressBox.current.value).ok ? "" : L.errors.address);
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    setV(Object.fromEntries(FIELDS.map((k) => [k, String(fd.get(k) ?? "")])) as Values);
    setOpen(true);
  };
  const clear = (e: React.FormEvent<HTMLInputElement>) => e.currentTarget.setCustomValidity("");
  const cents = v ? priceCents(v.amount) : null;
  const addr = v ? cleanAddress(v.address) : null;
  const name = v ? (deals.find((d) => d.loanId === v.loanId)?.name ?? "") : "";
  return (
    <form ref={form} action={fallback} className="pp-form" aria-describedby="pp-letter-lede">
      <label className="mlo-field">
        <span>{L.deal}</span>
        <select name="loanId" required defaultValue={picked ?? (deals.length === 1 ? deals[0].loanId : "")} className="mlo-input">
          <option value="" disabled>{L.dealPick}</option>
          {deals.map((d) => <option key={d.loanId} value={d.loanId}>{d.name}</option>)}
        </select>
      </label>
      <label className="mlo-field">
        <span>{L.amount}</span>
        <input ref={amountBox} name="amount" required inputMode="numeric" maxLength={16} autoComplete="off" className="mlo-input" aria-describedby="pp-letter-amount" onInput={clear} />
      </label>
      <p className="pp-note" id="pp-letter-amount">{L.amountNote}</p>
      <label className="mlo-field">
        <span>{L.address}</span>
        <input ref={addressBox} name="address" maxLength={120} autoComplete="off" className="mlo-input" aria-describedby="pp-letter-address" onInput={clear} />
      </label>
      <p className="pp-note" id="pp-letter-address">{L.addressNote}</p>
      <div className="mlo-actions">
        <PreviewSheet title={L.ask} label={L.ask} trigger={<span>{L.ask}</span>} triggerClassName="mlo-btn cc-pv-btn" submit open={open} onOpenChange={onOpenChange} dataKey="pp-letter">
          <ActionForm hk="pp-letter" kind="send" action={action} label={L.send}>
            {v && cents !== null && addr?.ok ? (
              <>
                <p className="pp-note">{name}</p>
                <p className="pp-preview-words">{L.askMessage(money(cents), addr.value)}</p>
                {FIELDS.map((k) => <input key={k} type="hidden" name={k} value={v[k]} />)}
              </>
            ) : null}
            <p className="mlo-note">{L.lede(loFirst)}</p>
          </ActionForm>
        </PreviewSheet>
      </div>
    </form>
  );
}
