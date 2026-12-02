"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { HOLD_COPY as H } from "@/lib/content/hold";
import { approveDraftNowAction, approveDraftsNowAction, composeForAction, homeDraftAction, skipDraftNowAction, sendNowAction } from "../hold-actions";
import { ActionForm } from "./ActionPreview";
import PreviewSheet, { usePreview } from "./PreviewSheet";
import SendPreview from "./SendPreview";
import type { LoadedDraft } from "./types";
import { writeWithM8Action } from "../contacts/actions";

/**
 * D104 owner rule 3: "Review all N", then "Hold to send all N". Every draft's words are listed (the hold unlocks once
 * the end of the list has been on screen), and each one is still approved on its own on the server: re-checked and
 * sent through the contact rules person by person (`approve` for each id). The ids are bound, so nothing newer slips in.
 */
export function BatchPreview({ items, fallback }: { items: { id: string; name: string; channel: "text" | "email"; body: string; subject?: string }[]; fallback?: (fd: FormData) => Promise<void> }) {
  const ids = items.map((x) => x.id).join(",");
  return (
    <PreviewSheet title={H.batch.title(items.length)} sub={H.batch.sub} label={H.batch.review(items.length)} trigger={<span>{H.batch.review(items.length)}</span>} triggerClassName="mlo-btn cc-pv-review" dataKey="batch">
      <ActionForm hk={`batch:${ids}`} kind="send" action={approveDraftsNowAction.bind(null, ids)} fallback={fallback} label={H.sendAll(items.length)} long plainLabel={H.plainSend}>
        <ol className="cc-pv__batch">
          {items.map((x) => (
            <li key={x.id}>
              <strong>{x.name}</strong> <span className="mlo-note">· {x.channel === "email" ? H.sheet.email : H.sheet.text}</span>
              {x.subject ? <span className="cc-pv__bsub">{x.subject}</span> : null}
              <span className="cc-pv__bbody">{x.body}</span>
            </li>
          ))}
        </ol>
        <p className="mlo-note">{H.batch.endNote}</p>
      </ActionForm>
    </PreviewSheet>
  );
}

/**
 * The draft for a Home "Who to reach" person, a Contacts-list Text button or a call session's "Text instead",
 * fetched when the sheet opens (so a list of 500 people never asks the gate 500 times). A draft goes to the desk
 * first (`approve` sends it); a blank message goes through `sendText`.
 */
export function LoadedPreview({ load }: { load: () => Promise<LoadedDraft> }) {
  const { opened } = usePreview();
  const [got, setGot] = useState<LoadedDraft | null>(null);
  const cid = got?.ok ? got.contactId : null;
  // "Write it with M8" for this person (D97: it fills the box and never sends).
  const write = useMemo(() => (cid ? { text: writeWithM8Action.bind(null, cid, "text"), email: writeWithM8Action.bind(null, cid, "email") } : undefined), [cid]);
  useEffect(() => {
    if (!opened) return;
    let live = true;
    setGot(null);
    load()
      .then((r) => live && setGot(r))
      .catch(() => live && setGot({ ok: false, message: H.sheet.loadFailed, href: null, label: null }));
    return () => {
      live = false;
    };
  }, [opened, load]);
  if (!opened) return null;
  if (!got) return <p className="mlo-note cc-pv__loading" role="status">{H.sheet.loading}</p>;
  if (!got.ok) {
    return (
      <div className="cc-pv__info" role="status">
        <p>{got.message}</p>
        {got.href && got.label ? <p><Link className="mlo-btn mlo-btn--ghost" href={got.href}>{got.label}</Link></p> : null}
      </div>
    );
  }
  return got.proposalId ? (
    <SendPreview model={got.model} action={approveDraftNowAction.bind(null, got.proposalId)} skip={{ action: skipDraftNowAction.bind(null, got.proposalId), label: H.sheet.skip }} write={write} />
  ) : (
    <SendPreview model={got.model} action={sendNowAction} write={write} />
  );
}

/** Home "Who to reach": the draft button beside each person (a dot when a draft is already written). */
export function HomeDraftButton({ contactId, kind, name, hasDraft, href }: { contactId: string; kind: string; name: string; hasDraft: boolean; href: string }) {
  const [load] = useState(() => () => homeDraftAction(contactId, kind));
  return (
    <PreviewSheet title={name} label={hasDraft ? `Message to ${name}: a draft is ready, tap to read it` : `Write to ${name}: tap to get a draft`} trigger={<DraftIcon dot={hasDraft} />} triggerClassName="cc-ib cc-ib--go" href={href} dataKey={`home:${contactId}`}>
      <LoadedPreview load={load} />
    </PreviewSheet>
  );
}

/** A message button that opens a blank preview to one person (Contacts list Text, call session "Text instead"). */
export function TextButton({ contactId, name, mode, href, className = "cc-iconbtn" }: { contactId: string; name: string; mode: "list" | "calltext"; href: string; className?: string }) {
  const [load] = useState(() => () => composeForAction(contactId, mode));
  return (
    <PreviewSheet title={mode === "calltext" ? `Text ${name} instead` : `Text ${name}`} label={mode === "calltext" ? `Text ${name} instead: opens a preview` : `Text ${name}: opens a preview`} trigger={<MsgIcon />} triggerClassName={className} href={href} dataKey={`text:${contactId}`}>
      <LoadedPreview load={load} />
    </PreviewSheet>
  );
}

function DraftIcon({ dot }: { dot: boolean }) {
  return (
    <>
      <svg className="cc-icon" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M20.5 3.5 3.5 10.5l7 2.5 2.5 7z" /><path d="m10.5 13 4-4" /></svg>
      {dot ? <span className="cc-ib__dot" aria-hidden="true" /> : null}
    </>
  );
}
function MsgIcon() {
  return <svg className="cc-icon" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z" /></svg>;
}
