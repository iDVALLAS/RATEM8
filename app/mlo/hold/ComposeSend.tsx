"use client";

import { useCallback, useState } from "react";
import type { WriteResult } from "@/lib/concierge/write";
import PreviewSheet from "./PreviewSheet";
import SendPreview from "./SendPreview";
import type { HoldResult, SendModel } from "./types";

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/**
 * D104: a composer's Send becomes "Preview and send". The composer's form stays as it was (Write it with M8 still
 * fills it, and without JavaScript this button still submits it). With JavaScript the button opens the preview with
 * the words from the box, the channel and purpose picked, and the contact rules' answer; the hold sends through
 * `sendText` / `sendEmail`, and a sent message clears the box.
 */
export default function ComposeSend({ formId, model, action, label, write }: { formId: string; model: SendModel; action: (fd: FormData) => Promise<HoldResult>; label: string; write?: { text?: (i: { topic: string | null; ask: string }) => Promise<WriteResult>; email?: (i: { topic: string | null; ask: string }) => Promise<WriteResult> } }) {
  const [live, setLive] = useState<SendModel | null>(null);
  const field = (name: string) => (document.getElementById(formId) as HTMLFormElement | null)?.elements.namedItem(name) as Field | null;
  const channel = model.start ?? "text";
  const onOpen = useCallback(() => {
    const body = field("body")?.value ?? "";
    const subject = field("subject")?.value ?? "";
    const purpose = field("purpose")?.value === "marketing" ? "marketing" : "service";
    const to = field("to")?.value;
    // D122: a photo added in the composer goes with the email.
    const token = field("photo")?.value ?? "";
    const alt = field("photoAlt")?.value ?? "";
    const photo = token ? { src: field("photoSrc")?.value ?? "", alt, w: Number(field("photoW")?.value) || 560, h: Number(field("photoH")?.value) || 420 } : null;
    setLive({ ...model, purpose, by: "you", photo, hidden: { ...(model.hidden ?? {}), ...(token ? { photo: token, photoAlt: alt } : {}) }, ...(model.to && to !== undefined ? { to: { ...model.to, value: to } } : {}), channels: model.channels.map((c) => (c.id === channel ? { ...c, body, ...(c.id === "email" ? { subject } : {}) } : { ...c, body: c.body || body })) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, formId, channel]);
  const clear = () => {
    const b = field("body");
    const s = field("subject");
    if (b) b.value = "";
    if (s) s.value = "";
    document.getElementById(formId)?.dispatchEvent(new Event("cc:photo-clear"));
  };
  return (
    <PreviewSheet title={model.title} label={`${label}: ${model.title}`} trigger={<span>{label}</span>} triggerClassName="mlo-btn cc-pv-btn" submit onOpen={onOpen} dataKey={`compose:${formId}`}>
      {live ? <SendPreview model={live} action={action} write={write} onSent={clear} /> : null}
    </PreviewSheet>
  );
}
