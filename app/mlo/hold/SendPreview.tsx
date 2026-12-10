"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HOLD_COPY as H } from "@/lib/content/hold";
import { emailPhotoCopy as P } from "@/lib/content/email-photo";
import { holdState, blanksIn } from "@/lib/hold/policy";
import { segmentLabel } from "@/lib/messaging/segments";
import type { WriteResult } from "@/lib/concierge/write";
import WriteWithM8 from "@/app/mlo/contacts/[id]/WriteWithM8";
import { Icon } from "@/app/mlo/icons";
import HoldBar from "./HoldBar";
import { useHold } from "./HoldRoot";
import { usePreview } from "./PreviewSheet";
import type { HoldResult, PurposeKey, SendModel } from "./types";

type Ch = "text" | "email";
type WriteFn = (input: { topic: string | null; ask: string }) => Promise<WriteResult>;

/** Marks the words as read once most of the box has been on screen in the sheet (owner rule 8). */
export function useSeen<T extends HTMLElement>(): [React.RefObject<T | null>, boolean, () => void] {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") return void setSeen(true);
    const root = el.closest(".detail-sheet__panel");
    if (!root) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5) && setSeen(true), { root, threshold: [0, 0.5, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen, () => setSeen(true)];
}

/**
 * D104: the preview for a message (pattern A: tap to preview and edit, hold to send). It shows exactly what goes:
 * the words (editable unless the message is an assistant's planned one), text or email with the contact rules'
 * answer for each, what the send adds (sign-off and STOP, or signature and footer), the segment count, why this
 * person, who wrote it (the AI disclosure when M8 did), "Write it with M8" for another version (with "Put back what I
 * had"), Skip when it's a draft, and the hold. A blocked send says why, greys the hold and links to the fix.
 *
 * `action` is a result-returning server action (it calls the existing send/approve function); `fallback` is the old
 * redirecting one, used only when JavaScript is off. With JavaScript, only a completed hold or the plain button
 * submits (pressing Enter in the subject box never does).
 */
export default function SendPreview({
  model,
  action,
  fallback,
  skip,
  write,
  onSent,
}: {
  model: SendModel;
  /** After it went out (a composer clears its box). */
  onSent?: () => void;
  action: (fd: FormData) => Promise<HoldResult>;
  fallback?: (fd: FormData) => Promise<void>;
  skip?: { action: (fd: FormData) => Promise<HoldResult>; fallback?: (fd: FormData) => Promise<void>; label: string };
  write?: Partial<Record<Ch, WriteFn>>;
}) {
  const id = useId();
  const router = useRouter();
  const { close } = usePreview();
  const hold = useHold();
  const form = useRef<HTMLFormElement>(null);
  const armed = useRef(false);
  const startCh: Ch = (model.channels.some((c) => c.id === model.start) ? model.start : model.channels[0]?.id) ?? "text";
  const [ch, setCh] = useState<Ch>(startCh);
  const [purpose, setPurpose] = useState<PurposeKey>(model.purpose);
  const [bodies, setBodies] = useState<Record<Ch, string>>(() => ({ text: model.channels.find((c) => c.id === "text")?.body ?? "", email: model.channels.find((c) => c.id === "email")?.body ?? "" }));
  const [subject, setSubject] = useState(model.channels.find((c) => c.id === "email")?.subject ?? "");
  const [to, setTo] = useState(model.to?.value ?? "");
  const [prev, setPrev] = useState<{ body: string; subject: string } | null>(null);
  const [by, setBy] = useState(model.by ?? null);
  const [skipping, setSkipping] = useState(false);
  const [skipMsg, setSkipMsg] = useState<string | null>(null);
  const [boxRef, seen, markSeen] = useSeen<HTMLTextAreaElement>();

  const spec = model.channels.find((c) => c.id === ch) ?? null;
  const perm = spec?.perm[purpose] ?? null;
  const body = bodies[ch];
  const blanks = model.blanks ? blanksIn(subject, body) : [];
  const block: { reason: string; fix: { href: string; label: string } | null } | null =
    !spec ? { reason: H.sheet.noDraft, fix: null }
    : model.blocked ? model.blocked
    : spec.off ? spec.off
    : perm && !perm.allowed ? { reason: H.sheet.notOk(perm.reason ?? "no permission on file"), fix: perm.fix ?? null }
    : blanks.length ? { reason: H.sheet.blanks(blanks.join(", ")), fix: null }
    : model.to && !to.trim() ? { reason: H.sheet.addTo, fix: null }
    : null;
  const empty = !body.trim() || (ch === "email" && !subject.trim()) || (!!model.to && !to.trim());
  const state = holdState({ blocked: !!block, empty, seen, busy: hold.busy(model.key) });
  const original = useMemo(() => ({ body: model.channels.find((c) => c.id === ch)?.body ?? "", subject: model.channels.find((c) => c.id === "email")?.subject ?? "", to: model.to?.value ?? "" }), [model, ch]);
  const edited = body !== original.body || (ch === "email" && subject !== original.subject) || to !== original.to;
  const segs = ch === "text" && body.trim() ? segmentLabel(purpose === "marketing" && spec?.signOff ? `${body}\n\n${spec.signOff}` : body) : null;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!armed.current) return; // only a completed hold or the plain button sends
    armed.current = false;
    if (!state.ok) return;
    const fd = new FormData(e.currentTarget);
    fd.set("channel", ch);
    fd.set("purpose", purpose);
    fd.set("edited", edited ? "1" : "0");
    if (hold.schedule(model.key, "send", () => action(fd), (r) => r.ok && onSent?.())) close();
  }
  function fire() {
    armed.current = true;
    form.current?.requestSubmit();
  }
  async function doSkip() {
    if (!skip || skipping || !form.current) return;
    setSkipping(true);
    try {
      const r = await skip.action(new FormData(form.current));
      if (r.ok) {
        close();
        router.refresh();
      } else setSkipMsg(r.error);
    } catch {
      setSkipMsg(H.toast.failed);
    } finally {
      setSkipping(false);
    }
  }
  const setBody = (v: string) => setBodies((b) => ({ ...b, [ch]: v }));

  return (
    <form ref={form} action={fallback} onSubmit={submit} className="cc-pv__form" data-send-preview={model.key}>
      {Object.entries(model.hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input type="hidden" name="channel" value={ch} />
      {model.purposeFixed ? <input type="hidden" name="purpose" value={purpose} /> : null}

      {model.channels.length > 1 ? (
        <div className="cc-pv__chan" role="group" aria-label={H.sheet.channel}>
          {model.channels.map((c) => (
            <button key={c.id} type="button" aria-pressed={ch === c.id} onClick={() => setCh(c.id)}>
              <Icon name={c.id === "email" ? "mail" : "message"} size={16} />
              {c.id === "email" ? H.sheet.email : H.sheet.text}
            </button>
          ))}
        </div>
      ) : null}

      {model.why ? <p className="cc-pv__why">{H.sheet.why(model.why)}</p> : null}
      {by ? <p className="cc-pv__by">{H.sheet.by[by]}</p> : null}

      <div className={`cc-pv__perm${block ? " is-no" : ""}`} id={`${id}-perm`}>
        <span aria-hidden="true" className="cc-pv__mark">{block ? "!" : "✓"}</span>
        <span>
          {block ? block.reason : ch === "email" ? H.sheet.okEmail : H.sheet.okText}
          {block?.fix ? <> <Link href={block.fix.href}>{block.fix.label}</Link></> : null}
        </span>
      </div>

      {!model.purposeFixed ? (
        <label className="mlo-field">
          <span>{H.sheet.purpose}</span>
          <select name="purpose" className="mlo-select" value={purpose} onChange={(e) => setPurpose(e.target.value === "marketing" ? "marketing" : "service")}>
            {(["service", "marketing"] as const).filter((p) => spec?.perm[p]).map((p) => (
              <option key={p} value={p}>{H.sheet.purposes[p]} ({spec?.perm[p]?.allowed ? "allowed now" : "not now"})</option>
            ))}
          </select>
        </label>
      ) : null}

      {model.to ? (
        model.to.editable ? (
          <label className="mlo-field"><span>{model.to.label}</span><input name="to" type="email" className="mlo-input" value={to} onChange={(e) => setTo(e.target.value)} required /></label>
        ) : (
          <p className="cc-pv__to"><span className="mlo-note">{model.to.label}</span> {to}<input type="hidden" name="to" value={to} /></p>
        )
      ) : null}

      {ch === "email" ? (
        <label className="mlo-field">
          <span>{H.sheet.subject}</span>
          <input name="subject" className="mlo-input" maxLength={model.blanks ? 200 : 78} value={subject} onChange={(e) => setSubject(e.target.value)} readOnly={model.readOnly} required />
        </label>
      ) : null}

      <label className="mlo-field">
        <span>{H.sheet.edit}</span>
        <textarea
          ref={boxRef}
          name="body"
          rows={ch === "email" ? 7 : 4}
          maxLength={spec?.max ?? 640}
          className="mlo-textarea cc-pv__body"
          value={body}
          readOnly={model.readOnly}
          onChange={(e) => setBody(e.target.value)}
          onFocus={markSeen}
          required
        />
      </label>
      {ch === "email" && model.photo ? (
        <figure className="cc-pv__photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={model.photo.src} alt={model.photo.alt || P.imgAlt} width={model.photo.w} height={model.photo.h} />
          <figcaption className="mlo-note">{P.shows}</figcaption>
        </figure>
      ) : null}
      <p className="cc-pv__foot">{[segs, spec?.foot].filter(Boolean).join(" · ")}</p>

      {!model.readOnly && write?.[ch] && model.topics?.length ? (
        <div className="cc-pv__write">
          <WriteWithM8
            key={ch}
            action={write[ch]!}
            topics={model.topics}
            permission={[]}
            onDraft={(d) => {
              setPrev({ body, subject });
              setBody(d.body);
              if (ch === "email" && d.subject) setSubject(d.subject);
              if (!model.purposeFixed) setPurpose(d.purpose);
              setBy("m8");
            }}
          />
          {prev ? (
            <button type="button" className="mlo-btn mlo-btn--ghost" onClick={() => { setBody(prev.body); setSubject(prev.subject); setPrev(null); setBy(model.by ?? null); }}>
              {H.sheet.putBack}
            </button>
          ) : null}
        </div>
      ) : null}

      <HoldBar
        label={model.holdLabel ?? H.label.send}
        state={state}
        onFire={fire}
        onPlain={() => void (armed.current = true)}
        plainLabel={H.plainSend}
        describedBy={`${id}-perm`}
      />

      {skip ? (
        <>
          <button type="submit" formAction={skip.fallback} formNoValidate className="cc-pv__second" disabled={skipping} onClick={(e) => { e.preventDefault(); void doSkip(); }}>
            {skip.label}
          </button>
          {skipMsg ? <p className="mlo-flash mlo-flash--err" role="alert">{skipMsg}</p> : null}
        </>
      ) : null}
    </form>
  );
}
