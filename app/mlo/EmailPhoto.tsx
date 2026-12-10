"use client";

import { useEffect, useId, useRef, useState } from "react";
import { emailPhotoCopy as P } from "@/lib/content/email-photo";
import { addMailPhotoAction } from "./mail-photo-actions";

/** A photo picked for an email: where it shows (relative), its size, and what's in it. */
export type PickedPhoto = { token: string; src: string; w: number; h: number; alt: string };

const SIDE = 1200;
const MAX_BYTES = 440_000;

/** Shrinks a picture on the device to a JPEG (longest side 1,200 px). Re-drawing it leaves the location and other stored details behind. */
async function shrink(file: File): Promise<{ dataUrl: string } | { error: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    if (iw < 64 || ih < 64) return { error: P.unreadable };
    const k = Math.min(1, SIDE / Math.max(iw, ih));
    const w = Math.max(64, Math.round(iw * k));
    const h = Math.max(64, Math.round(ih * k));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) return { error: P.unreadable };
    // JPEG has no see-through parts: a white page under it, like an email.
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, w, h);
    for (const q of [0.85, 0.78, 0.7, 0.6, 0.5]) {
      const d = canvas.toDataURL("image/jpeg", q);
      const bytes = Math.floor(((d.length - d.indexOf(",") - 1) * 3) / 4);
      if (bytes <= MAX_BYTES) return { dataUrl: d };
    }
    return { error: P.tooBig };
  } catch {
    return { error: P.unreadable };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * D122: "Add a photo" for an email. The picture is shrunk here, saved (addMailPhotoAction), and shown as a
 * thumbnail with an optional description. Hidden fields carry it with the form (`photo`, `photoSrc`, `photoW`,
 * `photoH`; the description box is `photoAlt`), so the preview and the send see it. A `cc:photo-clear` event on
 * the form (a sent email) takes it away.
 */
export default function EmailPhoto({ onChange }: { onChange?: (p: PickedPhoto | null) => void }) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const set = (p: PickedPhoto | null) => {
    setPhoto(p);
    onChange?.(p);
  };
  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    const clear = () => {
      setPhoto(null);
      setErr(null);
      onChange?.(null);
    };
    form.addEventListener("cc:photo-clear", clear);
    return () => form.removeEventListener("cc:photo-clear", clear);
  }, [onChange]);

  async function pick(f: File | undefined) {
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      const s = await shrink(f);
      if ("error" in s) return void setErr(s.error);
      const r = await addMailPhotoAction(s.dataUrl);
      if (!r.ok) return void setErr(r.error);
      set({ token: r.token, src: r.src, w: r.w, h: r.h, alt: photo?.alt ?? "" });
    } catch {
      setErr(P.failed);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  return (
    <div className="cc-mph" ref={root} data-email-photo="">
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
      <input type="hidden" name="photo" value={photo?.token ?? ""} />
      <input type="hidden" name="photoSrc" value={photo?.src ?? ""} />
      <input type="hidden" name="photoW" value={photo ? String(photo.w) : ""} />
      <input type="hidden" name="photoH" value={photo ? String(photo.h) : ""} />
      {photo ? (
        <div className="cc-mph__picked">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.src} alt={photo.alt || P.imgAlt} width={photo.w} height={photo.h} className="cc-mph__img" />
          <div className="cc-mph__side">
            <label className="mlo-field" htmlFor={`${id}-alt`}>
              <span>{P.alt}</span>
              <input id={`${id}-alt`} name="photoAlt" className="mlo-input" maxLength={120} placeholder={P.altPh} value={photo.alt} onChange={(e) => set({ ...photo, alt: e.target.value })} aria-describedby={`${id}-altnote`} />
              <span className="mlo-note" id={`${id}-altnote`}>{P.altNote}</span>
            </label>
            <div className="mlo-actions">
              <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => file.current?.click()} disabled={busy}>{P.change}</button>
              <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => set(null)} disabled={busy}>{P.remove}</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mlo-actions">
          <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => file.current?.click()} disabled={busy} aria-describedby={`${id}-rules`}>
            {busy ? P.working : P.add}
          </button>
        </div>
      )}
      {busy && photo ? <p className="mlo-note" role="status">{P.working}</p> : null}
      {err ? <p className="mlo-flash mlo-flash--err" role="alert">{err}</p> : null}
      <p className="mlo-note" id={`${id}-rules`}>{photo ? P.shows : null}{photo ? " " : null}{P.rules} {P.privacy}</p>
    </div>
  );
}
