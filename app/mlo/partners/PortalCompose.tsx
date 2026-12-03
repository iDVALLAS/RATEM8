"use client";

import { useState } from "react";
import PreviewSheet from "../hold/PreviewSheet";
import { ActionForm } from "../hold/ActionPreview";
import type { HoldResult } from "../hold/types";

/**
 * D108: the loan officer's message to an agent in the partner portal. The box is a plain form (without JavaScript
 * its button posts it, the fallback); with JavaScript "Preview and send" shows the exact words and what happens,
 * then the D104 hold sends it after the 5-second undo. The server checks the words again (no rates, amounts,
 * private numbers, promises or anything tied to referrals).
 */
export default function PortalCompose({ formId, hk, title, label, preview, holdLabel, foot, max, action, fallback }: { formId: string; hk: string; title: string; label: string; preview: string; holdLabel: string; foot: string; max: number; action: (fd: FormData) => Promise<HoldResult>; fallback: (fd: FormData) => Promise<void> }) {
  const [words, setWords] = useState("");
  const read = () => {
    const el = (document.getElementById(formId) as HTMLFormElement | null)?.elements.namedItem("body") as HTMLTextAreaElement | null;
    setWords(el?.value ?? "");
  };
  return (
    <form id={formId} action={fallback} className="pp-compose">
      <label className="mlo-field">
        <span>{label}</span>
        <textarea name="body" required maxLength={max} rows={3} className="mlo-textarea" />
      </label>
      <div className="mlo-actions">
        <PreviewSheet title={title} label={`${holdLabel}: ${title}`} trigger={<span>{preview}</span>} triggerClassName="mlo-btn cc-pv-btn" submit onOpen={read} dataKey={`pp-msg:${hk}`}>
          <ActionForm hk={hk} kind="send" action={action} label={holdLabel}>
            <p className="pp-preview-words">{words}</p>
            <input type="hidden" name="body" value={words} />
            <p className="mlo-note">{foot}</p>
          </ActionForm>
        </PreviewSheet>
      </div>
    </form>
  );
}
