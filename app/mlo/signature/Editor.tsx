"use client";

import { useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { SIG_COPY } from "@/lib/content/email-signature";
import { cleanHref, hrefStatus, lineText, linkifyLine, mergeRuns, parsePlainSignature, parseSignatureHtml, type SigDoc, type SigLayout, type SigLine, type SigRun, type SigShape } from "@/lib/profile/sig-parse";
import { sameWordsAndLinks, signatureHtml, tidySignature } from "@/lib/profile/sig-format";
import { signatureChecks } from "@/lib/profile/sig-rules";
import { textToHtml } from "@/lib/mail/compose";

/**
 * D99: the signature editor. Paste from Outlook or Gmail (HTML read on the
 * device into lines, words and links), check and edit each link, add a
 * photo (shrunk here to about 160 px), pick a layout, tidy it, and see the
 * end of an email with the compliance footer under it. Save sends the
 * lines as JSON and the photo as a small data: URL; the server checks all
 * of it again and draws the email HTML itself.
 */

type Photo = { kind: "keep"; src: string } | { kind: "new"; dataUrl: string; w: number; h: number; kb: number } | { kind: "none" };

const C = SIG_COPY;
const PHOTO_SIDE = 160;
const PHOTO_BYTES = 50_000;

function SaveButton({ dirty }: { dirty: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="mlo-btn" disabled={pending} data-dirty={dirty ? "1" : "0"}>
      {pending ? C.save.saving : C.save.button}
    </button>
  );
}

/** Shrinks a picture on the device: a round photo is cropped square; a logo with square corners keeps its shape. */
async function shrink(src: Blob, shape: SigShape): Promise<{ dataUrl: string; w: number; h: number; kb: number } | null> {
  const url = URL.createObjectURL(src);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => bad(new Error("not an image"));
      i.src = url;
    });
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    if (!iw || !ih) return null;
    let sx = 0, sy = 0, sw = iw, sh = ih, w: number, h: number;
    if (shape === "round") {
      const side = Math.min(iw, ih);
      sx = (iw - side) / 2;
      sy = (ih - side) / 2;
      sw = sh = side;
      w = h = Math.min(PHOTO_SIDE, side);
    } else {
      const k = Math.min(1, PHOTO_SIDE / Math.max(iw, ih));
      w = Math.max(32, Math.round(iw * k));
      h = Math.max(32, Math.round(ih * k));
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) return null;
    // JPEG has no see-through parts: a white page under it, like an email.
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    for (const q of [0.86, 0.78, 0.68, 0.56, 0.44]) {
      const d = canvas.toDataURL("image/jpeg", q);
      const bytes = Math.floor(((d.length - d.indexOf(",") - 1) * 3) / 4);
      if (bytes <= PHOTO_BYTES) return { dataUrl: d, w, h, kb: Math.max(1, Math.round(bytes / 1024)) };
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Re-splits a line after its words were edited: each link (and bold label) stays while its words are still there. */
function relink(old: SigLine, next: string): SigLine {
  const out: SigRun[] = [];
  let at = 0;
  for (const r of old) {
    if (!r.href && !r.b) continue;
    const i = next.indexOf(r.t, at);
    if (i === -1) continue;
    if (i > at) out.push({ t: next.slice(at, i) });
    out.push({ ...r });
    at = i + r.t.length;
  }
  if (at < next.length) out.push({ t: next.slice(at) });
  return linkifyLine(mergeRuns(out));
}

function LinePreview({ line }: { line: SigLine }) {
  return (
    <span className="sig-line__text">
      {line.map((r, i) => (r.href ? <u key={i}>{r.t}</u> : r.b ? <b key={i}>{r.t}</b> : <span key={i}>{r.t}</span>))}
    </span>
  );
}

export default function Editor({ action, initial, initialPhotoSrc, saved, suggestion, ccPhoto, footer }: {
  action: (fd: FormData) => Promise<void>;
  initial: SigDoc | null;
  initialPhotoSrc: string | null;
  saved: boolean;
  suggestion: string;
  ccPhoto: string | null;
  footer: string;
}) {
  const start = initial ?? { v: 2 as const, lines: parsePlainSignature(suggestion), layout: "stacked" as SigLayout, photo: null };
  const [lines, setLines] = useState<SigLine[]>(start.lines);
  const [layout, setLayout] = useState<SigLayout>(initial ? start.layout : "beside");
  const [shape, setShape] = useState<SigShape>(start.photo?.shape ?? "round");
  const [tidy, setTidy] = useState<boolean>(!!start.tidy);
  const [photo, setPhoto] = useState<Photo>(initialPhotoSrc ? { kind: "keep", src: initialPhotoSrc } : { kind: "none" });
  const [photoNote, setPhotoNote] = useState<string>("");
  const [pasteNote, setPasteNote] = useState<string[]>([]);
  const [tidyNote, setTidyNote] = useState("");
  const [typed, setTyped] = useState("");
  const [editLink, setEditLink] = useState<{ li: number; ri: number; t: string; href: string; err: string } | null>(null);
  const [editLine, setEditLine] = useState<{ li: number; t: string } | null>(null);
  const original = useRef<Blob | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const photoSrc = photo.kind === "keep" ? photo.src : photo.kind === "new" ? photo.dataUrl : null;
  const photoDims = photo.kind === "new" ? { w: photo.w, h: photo.h } : { w: start.photo?.w ?? 160, h: start.photo?.h ?? 160 };
  const doc: SigDoc = useMemo(() => ({ v: 2, lines, layout, photo: photoSrc ? { token: "x".repeat(32), type: "image/jpeg", shape, ...photoDims } : null, ...(tidy ? { tidy: true } : {}) }), [lines, layout, photoSrc, shape, tidy, photoDims.w, photoDims.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const html = useMemo(() => (lines.length ? signatureHtml(doc, { photoSrc, preview: true }) : ""), [doc, lines.length, photoSrc]);
  const checks = useMemo(() => signatureChecks(lines, C.checks), [lines]);
  const links = useMemo(() => lines.flatMap((l, li) => l.map((r, ri) => ({ r, li, ri })).filter((x) => x.r.href)), [lines]);
  const payload = JSON.stringify({ lines, layout, shape, ...(tidy ? { tidy: true } : {}) });
  const initialPayload = useRef(payload);
  const dirty = payload !== initialPayload.current || photo.kind === "new" || (photo.kind === "none" && !!initialPhotoSrc);

  const load = (next: SigLine[], note: string[]) => {
    setLines(next);
    setTidy(false);
    setTidyNote("");
    setEditLink(null);
    setEditLine(null);
    setPasteNote(note);
  };

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const cd = e.clipboardData;
    const htmlIn = cd.getData("text/html");
    const text = cd.getData("text/plain");
    if (htmlIn.trim()) {
      const r = parseSignatureHtml(htmlIn);
      const n = r.lines.filter((l) => l.length).length;
      const k = r.lines.reduce((s, l) => s + l.filter((x) => x.href).length, 0);
      load(r.lines, [C.step1.pasted(n, k), ...(r.images ? [C.step1.images(r.images)] : []), ...(r.removedLinks ? [C.step1.removed(r.removedLinks)] : [])]);
    } else if (text.trim()) {
      const l = parsePlainSignature(text);
      load(l, [C.step1.pasted(l.filter((x) => x.length).length, l.reduce((s, x) => s + x.filter((y) => y.href).length, 0))]);
    }
  };

  const setRun = (li: number, ri: number, run: SigRun | null) =>
    setLines((ls) => ls.map((l, i) => (i !== li ? l : mergeRuns(l.flatMap((r, j) => (j !== ri ? [r] : run ? [run] : []))))));

  const pickPhoto = async (blob: Blob, nextShape = shape) => {
    original.current = blob;
    const r = await shrink(blob, nextShape);
    if (!r) {
      setPhotoNote(blob.type.startsWith("image/") ? C.step2.tooBig : C.step2.notImage);
      return;
    }
    setPhoto({ kind: "new", ...r });
    setPhotoNote(C.step2.ready(r.kb));
  };

  const takeCcPhoto = async () => {
    if (!ccPhoto) return;
    try {
      const res = await fetch(ccPhoto);
      if (!res.ok) throw new Error("no photo");
      await pickPhoto(await res.blob());
    } catch {
      setPhotoNote(C.step2.notImage);
    }
  };

  const toggleShape = async () => {
    const next: SigShape = shape === "round" ? "square" : "round";
    setShape(next);
    if (photo.kind === "new" && original.current) await pickPhoto(original.current, next);
  };

  const doTidy = () => {
    const t = tidySignature(doc);
    if (!sameWordsAndLinks(lines, t.lines)) return; // never happens; the words and links are the point
    setLines(t.lines);
    setTidy(true);
    setTidyNote(C.step3.tidied);
  };

  const photoField = photo.kind === "new" ? photo.dataUrl : photo.kind === "keep" ? "keep" : "none";

  return (
    <form
      action={action}
      className="sig-grid"
      // Enter in a link or line box finishes that box; it never saves the whole signature.
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}
    >
      <input type="hidden" name="doc" value={payload} />
      <input type="hidden" name="photo" value={photoField} />
      <div className="sig-steps">
        <section className="mlo-section sig-card" aria-labelledby="sig-s1">
          <h2 id="sig-s1" className="sig-card__h"><span className="sig-num" aria-hidden="true">1</span>{C.step1.title}</h2>
          <p className="mlo-note">{C.step1.help}</p>
          <div
            className="sig-paste"
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={C.step1.box}
            data-ph={C.step1.placeholder}
            onPaste={onPaste}
            onBeforeInput={(e) => e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            data-testid="sig-paste"
          />
          {pasteNote.length ? (
            <div className="sig-found" aria-live="polite">
              {pasteNote.map((n) => <p key={n} className="mlo-note">{n}</p>)}
            </div>
          ) : null}
          <div className="mlo-actions">
            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => load(parsePlainSignature(suggestion), [])}>{C.step1.fromDetails}</button>
            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => load([], [])}>{C.step1.clear}</button>
          </div>
          <details className="sig-typed">
            <summary>{C.step1.typed}</summary>
            <label className="mlo-field">
              <span>{C.step1.typedHelp}</span>
              <textarea rows={6} value={typed} onChange={(e) => setTyped(e.target.value)} className="sig-typed__box" />
            </label>
            <div className="mlo-actions">
              <button type="button" className="mlo-btn mlo-btn--ghost" disabled={!typed.trim()} onClick={() => load(parsePlainSignature(typed), [])}>{C.step1.useTyped}</button>
            </div>
          </details>

          <h3 className="sig-sub">{C.step1.linksTitle}</h3>
          {links.length ? (
            <ul className="sig-links">
              {links.map(({ r, li, ri }) => {
                const st = hrefStatus(r.href!);
                const editing = editLink && editLink.li === li && editLink.ri === ri;
                return (
                  <li key={`${li}-${ri}`} className="sig-link">
                    {editing ? (
                      <div className="sig-link__edit">
                        <label className="mlo-field"><span>{C.step1.linkText}</span><input value={editLink.t} onChange={(e) => setEditLink({ ...editLink, t: e.target.value, err: "" })} /></label>
                        <label className="mlo-field"><span>{C.step1.linkHref} · {C.step1.linkHrefHelp}</span><input value={editLink.href} inputMode="url" onChange={(e) => setEditLink({ ...editLink, href: e.target.value, err: "" })} /></label>
                        {editLink.err ? <p className="mlo-note sig-warn" role="alert">{editLink.err}</p> : null}
                        <div className="mlo-actions">
                          <button
                            type="button"
                            className="mlo-btn"
                            onClick={() => {
                              const c = cleanHref(editLink.href);
                              if (c.status === "unsafe" || !editLink.t.trim()) return setEditLink({ ...editLink, err: C.step1.linkBad });
                              setRun(li, ri, { t: editLink.t, href: c.href, ...(r.b ? { b: true as const } : {}) });
                              setEditLink(null);
                            }}
                          >
                            {C.step1.doneLink}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="sig-link__what">
                          <b>{r.t}</b>
                          <span className="sig-link__href">{r.href}</span>
                        </div>
                        <span className={st === "ok" ? "sig-chip sig-chip--ok" : "sig-chip sig-chip--bad"}>{st === "ok" ? C.step1.kept : C.step1.needsHttps}</span>
                        <div className="sig-link__btns">
                          {st === "http" ? <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setRun(li, ri, { ...r, href: r.href!.replace(/^http:/i, "https:") })}>{C.step1.useHttps}</button> : null}
                          <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setEditLink({ li, ri, t: r.t, href: r.href!, err: "" })}>{C.step1.editLink}</button>
                          <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setRun(li, ri, { t: r.t, ...(r.b ? { b: true as const } : {}) })}>{C.step1.removeLink}</button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mlo-note">{C.step1.noLinks}</p>
          )}

          {lines.length ? (
            <details className="sig-lines">
              <summary>{C.step1.linesTitle} ({lines.filter((l) => l.length).length})</summary>
              <p className="mlo-note">{C.step1.lineHelp}</p>
              <ol className="sig-lines__list">
                {lines.map((l, li) =>
                  !l.length ? null : (
                    <li key={li} className="sig-line">
                      {editLine?.li === li ? (
                        <div className="mlo-row-form sig-line__edit">
                          <label className="mlo-field"><span className="sr-only">{C.step1.linesTitle} {li + 1}</span><input value={editLine.t} onChange={(e) => setEditLine({ li, t: e.target.value })} /></label>
                          <button type="button" className="mlo-btn" onClick={() => { setLines((ls) => ls.map((x, i) => (i === li ? relink(x, editLine.t) : x))); setEditLine(null); }}>{C.step1.doneLine}</button>
                        </div>
                      ) : (
                        <>
                          <LinePreview line={l} />
                          <div className="sig-line__btns">
                            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setEditLine({ li, t: lineText(l) })}>{C.step1.editLine}</button>
                            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => setLines((ls) => ls.filter((_, i) => i !== li))}>{C.step1.removeLine}</button>
                          </div>
                        </>
                      )}
                    </li>
                  ),
                )}
              </ol>
            </details>
          ) : null}
        </section>

        <section className="mlo-section sig-card" aria-labelledby="sig-s2">
          <h2 id="sig-s2" className="sig-card__h"><span className="sig-num" aria-hidden="true">2</span>{C.step2.title}</h2>
          <div className="sig-photo">
            <div className={shape === "square" ? "sig-ph sig-ph--sq" : "sig-ph"} data-testid="sig-photo-box">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photoSrc ? <img src={photoSrc} alt="" /> : <span>{C.step2.none}</span>}
            </div>
            <div className="sig-photo__btns">
              <label className="mlo-btn mlo-btn--ghost sig-file">
                {photoSrc ? C.step2.replace : C.step2.choose}
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickPhoto(f); e.target.value = ""; }} />
              </label>
              {ccPhoto ? <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => void takeCcPhoto()}>{C.step2.useCc}</button> : null}
              <button type="button" className="mlo-btn mlo-btn--ghost" aria-pressed={shape === "square"} onClick={() => void toggleShape()}>{C.step2.square}</button>
              {photoSrc ? <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => { setPhoto({ kind: "none" }); setPhotoNote(""); original.current = null; }}>{C.step2.remove}</button> : null}
            </div>
          </div>
          <p className="mlo-note" aria-live="polite">{photoNote || C.step2.help}</p>
        </section>

        <section className="mlo-section sig-card" aria-labelledby="sig-s3">
          <h2 id="sig-s3" className="sig-card__h"><span className="sig-num" aria-hidden="true">3</span>{C.step3.title}</h2>
          <p className="mlo-note">{C.step3.help}</p>
          <div className="sig-layouts" role="group" aria-label="Layout">
            {(["beside", "stacked", "compact"] as SigLayout[]).map((k) => (
              <button key={k} type="button" className="sig-lay" aria-pressed={layout === k} onClick={() => setLayout(k)} data-lay={k}>
                <span className={`sig-mini sig-mini--${k}`} aria-hidden="true"><i /><i /></span>
                <b>{C.step3.layouts[k].label}</b>
                <span>{C.step3.layouts[k].sub}</span>
              </button>
            ))}
          </div>
          <div className="mlo-actions">
            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={doTidy} disabled={!lines.length}>{C.step3.tidy}</button>
          </div>
          <p className="mlo-note" aria-live="polite">{tidyNote || C.step3.tidyHelp}</p>
        </section>
      </div>

      <div className="sig-side">
        <section className="mlo-section sig-card" aria-labelledby="sig-pv">
          <h2 id="sig-pv" className="sig-card__h">{C.preview.title}</h2>
          <div className="sig-mail" data-testid="sig-preview">
            <p className="sig-mail__label">{C.preview.label}</p>
            <p className="sig-mail__body">{C.preview.body}</p>
            {html ? <div className="sig-mail__sig" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="sig-mail__body">{C.preview.empty}</p>}
            <div className="sig-mail__foot" dangerouslySetInnerHTML={{ __html: textToHtml(footer) }} />
          </div>
        </section>
        <section className="mlo-section sig-card" aria-labelledby="sig-ck">
          <h2 id="sig-ck" className="sig-card__h">{C.checks.title}</h2>
          <ul className="sig-checks">
            {checks.map((c) => <li key={c.id} className={c.ok ? "sig-check" : "sig-check sig-check--bad"}><span aria-hidden="true">{c.ok ? "✓" : "!"}</span> {c.text}</li>)}
            <li className="sig-check"><span aria-hidden="true">✓</span> {photoSrc ? (layout === "compact" ? C.checks.photoCompact : C.checks.photoOk) : C.checks.photoNone}</li>
            <li className="sig-check"><span aria-hidden="true">✓</span> {C.checks.footer}</li>
          </ul>
        </section>
        <div className="mlo-actions sig-save">
          <SaveButton dirty={dirty} />
          <span className="mlo-note">{dirty || !saved ? `${C.save.unsaved} ${C.save.kept}` : C.save.kept}</span>
        </div>
      </div>
    </form>
  );
}
