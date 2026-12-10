"use server";

/**
 * D104: the tap-and-hold versions of Command Center's send, approve and delete actions. Each returns a result for
 * the "Sending in 5s… Undo" line instead of redirecting, so the outcome shows in place. Every one calls the SAME
 * function the redirecting action calls (`approve`/`dismiss` on the Concierge desk, `sendText`, `sendEmail`,
 * `replyFromInbox`, `deleteContact`, the LOA's `approveLoaDraft`/`sendDraft`, the team's `sendDraft`, the playbook's
 * `setPlaybook`, the campaign's `setCampaignStatus`/`enrollFrom`/`deleteCampaign`), so the contact rules, the
 * one-approval lock and every check are unchanged. There is no new send path. The 5-second wait is in the browser
 * (lib/hold/pending.ts): these run only once it's over.
 */
import { headers } from "next/headers";
import { currentUser } from "@/lib/accounts/auth";
import type { User } from "@/lib/accounts/store";
import { approve, dismiss } from "@/lib/concierge/desk";
import { sendText } from "@/lib/messaging/service";
import { sendEmail } from "@/lib/messaging/email";
import { replyFromInbox } from "@/lib/inbox/service";
import { canSee, deleteContact } from "@/lib/contacts/service";
import { contactStore } from "@/lib/contacts/store";
import { markHoldTipSeen } from "@/lib/profile/prefs";
import { composeModel, draftForCard } from "@/lib/hold/models";
import { HOLD_COPY as H } from "@/lib/content/hold";
import type { HoldResult, LoadedDraft } from "./hold/types";
import type { TodayCard } from "@/lib/today/rank";

const SIGN_IN: HoldResult = { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
const ID = /^[\w-]{1,80}$/;
const str = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").slice(0, max);
const purposeOf = (fd: FormData) => (fd.get("purpose") === "marketing" ? ("marketing" as const) : ("service" as const));
const channelOf = (fd: FormData) => (fd.get("channel") === "email" ? ("email" as const) : ("text" as const));

async function statusUrl(): Promise<string> {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/api/twilio/status`;
}

async function firstName(id: string): Promise<string> {
  return (await contactStore().get(id).catch(() => null))?.firstName ?? "";
}

const retryLine = (retryAt?: string | null) => (retryAt ? ` Their window opens ${new Date(retryAt).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric", minute: "2-digit" })} Pacific.` : "");

/** The one-time tip was seen (saved in the person's settings, not the browser). */
export async function holdTipSeenAction(): Promise<void> {
  const u = await currentUser();
  if (u) await markHoldTipSeen(u).catch(() => undefined);
}

// ---- The Concierge desk (Home, Concierge, a contact's page, Inbox) ----

/** Approve one desk draft: as a text, or (channel=email, with a subject) as an email. `approve` re-checks and locks it. */
export async function approveDraftNowAction(proposalId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  if (!ID.test(String(proposalId))) return { ok: false, error: "That draft is no longer waiting." };
  const email = channelOf(fd) === "email";
  const body = fd.has("body") ? str(fd, "body", 4000) : null;
  const p = await (await import("@/lib/concierge/store")).conciergeStore().proposal(proposalId).catch(() => null);
  const r = await approve(u, proposalId, body, email ? null : await statusUrl(), new Date(), email ? { subject: str(fd, "subject", 78) } : null);
  if (!r.ok) return { ok: false, error: r.error };
  const first = p ? await firstName(p.contactId) : "";
  return { ok: true, message: email ? H.results.emailed(first) : H.results.sent(first) };
}

/** Skip a desk draft (not a send: no hold, no wait). */
export async function skipDraftNowAction(proposalId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  await dismiss(u, String(proposalId));
  return { ok: true, message: H.results.skipped };
}

/** "Hold to send all N": the drafts that were reviewed (bound to their ids), each approved on its own, as written. */
export async function approveDraftsNowAction(ids: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const list = String(ids).split(",").filter((x) => ID.test(x)).slice(0, 100);
  const cb = await statusUrl();
  let sent = 0;
  const held: string[] = [];
  for (const id of list) {
    const r = await approve(u, id, null, cb);
    if (r.ok) sent++;
    else held.push(r.error);
  }
  const line = `${H.batch.sent(sent, list.length)}${held.length ? ` ${H.batch.stayed(held.length, held[0])}` : ""}`;
  return sent > 0 || !held.length ? { ok: true, message: line } : { ok: false, error: line };
}

/** Home "Who to reach": that person's draft, or one written now and put on the desk (nothing is sent). */
export async function homeDraftAction(contactId: string, kind: string): Promise<LoadedDraft> {
  const u = await currentUser();
  if (!u) return { ok: false, message: SIGN_IN.ok ? "" : SIGN_IN.error, href: "/sign-in", label: "Sign in" };
  return draftForCard(u, String(contactId), kind as TodayCard["kind"]).catch(() => ({ ok: false as const, message: H.sheet.loadFailed, href: `/mlo/contacts/${encodeURIComponent(contactId)}#conversation`, label: H.sheet.openPage }));
}

/** A blank preview to one person (Contacts list Text, call session "Text instead"), with the contact rules' answers. */
export async function composeForAction(contactId: string, mode: string): Promise<LoadedDraft> {
  const u = await currentUser();
  if (!u) return { ok: false, message: SIGN_IN.ok ? "" : SIGN_IN.error, href: "/sign-in", label: "Sign in" };
  const c = await contactStore().get(String(contactId)).catch(() => null);
  if (!c || !canSee(u, c)) return { ok: false, message: H.sheet.noDraft, href: null, label: null };
  const model = await composeModel(u, c, mode === "calltext" ? { textOnly: true, title: `Text ${c.firstName || "them"} instead` } : { textOnly: true });
  return { ok: true, model, proposalId: null, contactId: c.id };
}

// ---- Typed messages (a contact's composer, the Contacts list, the call session) ----

/** A text or an email the loan officer wrote, through the gate (`sendText` / `sendEmail`). */
export async function sendNowAction(fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  return sendTyped(u, str(fd, "contactId", 80), fd);
}

async function sendTyped(u: User, contactId: string, fd: FormData): Promise<HoldResult> {
  const first = await firstName(contactId);
  if (channelOf(fd) === "email") {
    const photo = str(fd, "photo", 40);
    const args = [u, contactId, str(fd, "subject", 78), str(fd, "body", 4000), purposeOf(fd)] as const;
    // D122: a photo rides in the options; without one the call is exactly as before.
    const r = photo ? await sendEmail(...args, undefined, undefined, { photo: { token: photo, alt: str(fd, "photoAlt", 200) } }) : await sendEmail(...args);
    return r.ok ? { ok: true, message: H.results.emailed(first) } : { ok: false, error: r.error };
  }
  const r = await sendText(u, contactId, str(fd, "body", 4000), purposeOf(fd), await statusUrl());
  return r.ok ? { ok: true, message: H.results.sent(first) } : { ok: false, error: `${r.error}${retryLine(r.retryAt)}` };
}

/** Inbox replies (bound to the contact): `replyFromInbox`, the Inbox's own path to `sendText`/`sendEmail`. */
export async function inboxReplyNowAction(contactId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const first = await firstName(contactId);
  const r = channelOf(fd) === "email"
    ? await replyFromInbox(u, contactId, { via: "email", subject: str(fd, "subject", 78), body: str(fd, "body", 4000), purpose: purposeOf(fd) })
    : await replyFromInbox(u, contactId, { via: "text", body: str(fd, "body", 4000), purpose: purposeOf(fd), statusCallback: await statusUrl() });
  if (!r.ok) return { ok: false, error: `${r.error}${"retryAt" in r ? retryLine(r.retryAt as string | null) : ""}` };
  return { ok: true, message: channelOf(fd) === "email" ? H.results.emailed(first) : H.results.sent(first) };
}

// ---- Deletes ----

/** Delete a contact (and its consent history), then back to Contacts. Only after the 5-second wait. */
export async function deleteContactNowAction(contactId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const r = await deleteContact(u, String(contactId));
  return r.ok ? { ok: true, message: "Deleted, with its consent history.", href: "/mlo/contacts" } : { ok: false, error: "Couldn't delete that contact." };
}

// ---- Your LOA ----

/** Send an LOA email: with the address and words in the preview (`sendDraft`), or to the loan's party (`approveLoaDraft`). */
export async function loaSendNowAction(loanId: string, draftId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { approveLoaDraft, sendDraft } = await import("@/lib/loa/service");
  // The words and address as shown in the preview (`sendDraft`, as the loan page's Send); no address: the party's (`approveLoaDraft`).
  const to = str(fd, "to", 200).trim();
  const r = to ? await sendDraft(u, String(loanId), String(draftId), { to, subject: str(fd, "subject", 200), body: str(fd, "body", 6000) }) : await approveLoaDraft(u, String(loanId), String(draftId));
  return r.ok ? { ok: true, message: `Sent, from ${r.via}.` } : { ok: false, error: r.error };
}

/** "Not this time" (no hold: nothing goes out). */
export async function loaSkipNowAction(loanId: string, draftId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { discardDraft } = await import("@/lib/loa/service");
  const ok = await discardDraft(u, String(loanId), String(draftId));
  return ok ? { ok: true, message: "Set aside." } : { ok: false, error: "Couldn't change that." };
}

// ---- AI assistants ----

/** Send one of the team's planned messages (`sendDraft` in lib/agents/service: Compliance's review and the gate). */
export async function moveSendNowAction(moveId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { sendDraft } = await import("@/lib/agents/service");
  const r = await sendDraft(u, String(moveId));
  return r.ok ? { ok: true, message: "Sent." } : { ok: false, error: r.error };
}

/** "Not now" on a move (no hold). */
export async function moveDismissNowAction(moveId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { closeMove } = await import("@/lib/agents/service");
  await closeMove(u, String(moveId), "dismissed");
  return { ok: true, message: "Set aside." };
}

/** Approve a playbook's exact words (`setPlaybook`). Taking an approval back stays a plain tap. */
export async function playbookApproveNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { setPlaybook } = await import("@/lib/agents/service");
  const r = await setPlaybook(u, String(id), true);
  return r.ok ? { ok: true, message: "Approved. Your team may now send it on its own, through your contact rules." } : { ok: false, error: r.error };
}

/** Remove one of the loan officer's own playbooks (`removePlaybook`), after the 5-second wait. */
export async function playbookRemoveNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removePlaybook } = await import("@/lib/agents/playbook-book");
  const r = await removePlaybook(u, String(id));
  return r.ok ? { ok: true, message: H.results.removed } : { ok: false, error: r.error };
}

// ---- Campaigns ----

export async function campaignOnNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { setCampaignStatus } = await import("@/lib/campaigns/service");
  const r = await setCampaignStatus(u, String(id), "active");
  return r.ok ? { ok: true, message: "It's on. Steps go out on schedule, each one through your contact rules." } : { ok: false, error: r.error };
}

export async function campaignAddNowAction(id: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { enrollFrom, parseSource } = await import("@/lib/campaigns/service");
  const { contactListsCopy: lc } = await import("@/lib/content/contact-lists");
  const src = parseSource(str(fd, "from", 200));
  if (!src) return { ok: false, error: lc.pickSource };
  const r = await enrollFrom(u, String(id), src);
  return r && r.added > 0 ? { ok: true, message: lc.enrolled(r) } : { ok: false, error: r ? lc.enrolled(r) : "Couldn't add them." };
}

export async function campaignDeleteNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { deleteCampaign } = await import("@/lib/campaigns/service");
  const ok = await deleteCampaign(u, String(id));
  return ok ? { ok: true, message: "Campaign deleted.", href: "/mlo/campaigns" } : { ok: false, error: "Couldn't delete it." };
}

// ---- Every other delete, disconnect and remove (D104 pattern C). Each calls the same function its old action did. ----

const done = (ok: boolean, message: string, error = "Couldn't do that. Nothing changed."): HoldResult => (ok ? { ok: true, message } : { ok: false, error });

export async function deleteVideoNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { deleteVideo } = await import("@/lib/videos/service");
  return done(await deleteVideo(u, String(id)), "Deleted. Anyone who opens its link now sees that it's no longer available.");
}

export async function deleteVoicemailNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { deleteVoicemail } = await import("@/lib/voicemail/service");
  return done(await deleteVoicemail(u, String(id), new Date()), H.results.deleted);
}

export async function removeTemplateNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeTemplate } = await import("@/lib/templates/service");
  await removeTemplate(u, String(id));
  return done(true, H.results.removed);
}

export async function removeEntryNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeEntry } = await import("@/lib/expenses/service");
  await removeEntry(u, String(id));
  return done(true, H.results.removed);
}

export async function removeFormNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeForm } = await import("@/lib/forms/service");
  return done(await removeForm(u, String(id)), H.results.removed);
}

export async function removeOverlayNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeOverlay } = await import("@/lib/loa/chat");
  await removeOverlay(u, String(id));
  return done(true, H.results.removed);
}

export async function removeConnectionNowAction(system: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeConnection } = await import("@/lib/connect/service");
  await removeConnection(u, String(system));
  return done(true, H.results.removed);
}

export async function removeHookNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeHook } = await import("@/lib/zapier/service");
  await removeHook(u, String(id));
  return done(true, H.results.removed);
}

export async function deleteKeyNowAction(fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { pipelineStore } = await import("@/lib/pipeline/store");
  await pipelineStore().deleteKey(u.id, str(fd, "hash", 200));
  return done(true, "Turned off.");
}

export async function disconnectThanksNowAction(): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { disconnectThanks } = await import("@/lib/cards/service");
  return done(await disconnectThanks(u), "Disconnected. To remove Command Center's access completely, also remove it in Thanks.io under API Access.", "Nothing was connected.");
}

export async function disconnectMailNowAction(): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { disconnectMailbox } = await import("@/lib/mail/service");
  return done(await disconnectMailbox(u), "Disconnected. The saved connection was deleted.", "Nothing was connected.");
}

/** A saved list (the people in it don't change). */
export async function deleteListNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { deleteList } = await import("@/lib/contacts/lists");
  const r = await deleteList(u, String(id));
  return r.ok ? { ok: true, message: "List deleted. Nobody in it changed.", href: "/mlo/contacts" } : { ok: false, error: r.error };
}

/** A tag, after its name is typed (checked again here, as the old action does). */
export async function deleteTagNowAction(tag: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { contactTagsCopy } = await import("@/lib/content/contact-tags");
  if (str(fd, "confirm", 200).trim() !== String(tag).trim()) return { ok: false, error: contactTagsCopy.confirmMismatch };
  const { deleteTag } = await import("@/lib/contacts/tagging");
  const r = await deleteTag(u, String(tag));
  return r.ok ? { ok: true, message: contactTagsCopy.deleted(r.changed) } : { ok: false, error: r.error };
}

/** Another property off a contact (D95). */
export async function removePropertyNowAction(contactId: string, propertyId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { removeProperty } = await import("@/lib/contacts/manage");
  const r = await removeProperty(u, String(contactId), String(propertyId));
  return r.ok ? { ok: true, message: H.results.removed } : { ok: false, error: r.errors.join(" ") };
}

/** Forget a note the Concierge remembered (desk or contact page). */
export async function forgetMemoryNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { conciergeStore } = await import("@/lib/concierge/store");
  await conciergeStore().deleteMemory(u.id, String(id));
  return done(true, "Forgotten.");
}

/** Send a priced card order (money: a 1.5-second hold), through `sendCards` as before. */
export async function sendCardsNowAction(orderId: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { sendCards } = await import("@/lib/cards/service");
  const r = await sendCards(u, String(orderId));
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: `Sent ${r.count} card${r.count === 1 ? "" : "s"} to Thanks.io.${r.testMode ? " Your Thanks.io account is in test mode, so Thanks.io cancels them instead of mailing." : " You can stop them for about an hour."}`, href: `/mlo/cards?d=${encodeURIComponent(String(orderId))}` };
}

/** Undo an import (typed UNDO kept; checked again here as the old action does). */
export async function undoImportNowAction(id: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { contactsImportCopy } = await import("@/lib/content/contacts-import");
  const h = contactsImportCopy.history;
  if (str(fd, "confirm", 20).trim().toLowerCase() !== h.confirmWord.toLowerCase()) return { ok: false, error: h.confirmMismatch };
  if (!/^imp_[A-Za-z0-9_-]{6,40}$/.test(String(id))) return { ok: false, error: h.refused.gone };
  const { undoImport } = await import("@/lib/contacts/imports");
  const r = await undoImport(u, String(id));
  return r.ok ? { ok: true, message: h.undone(r.result, r.done).join(" ") } : { ok: false, error: h.refused[r.error] };
}

/** Undo a clean-up run (typed UNDO kept; `undoRun` checks it). */
export async function undoCleanupNowAction(runId: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const { undoRun } = await import("@/lib/contacts/cleanup-service");
  const { contactCleanupCopy: cc } = await import("@/lib/content/contact-cleanup");
  const r = await undoRun(u, String(runId), str(fd, "confirm", 20));
  const err = { type: cc.undoType, gone: cc.undoGone, expired: cc.undoExpired, undone: cc.undoDone, merge: cc.undoMerge };
  return r.ok ? { ok: true, message: cc.undone(r.restored, r.kept) } : { ok: false, error: err[r.error] };
}
