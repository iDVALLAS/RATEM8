"use server";

/**
 * app/mlo/finder/actions.ts — Agent Finder's buttons (D106). Every value-carrying button is a bound
 * action (`action.bind(null, id)`), never a form name/value; everything is re-checked here: the person's
 * own book (an assistant's loan officer's), the switch, the role. Removals are D104 holds: a `…Now`
 * action returns a result for the hold, the plain one redirects (no JavaScript).
 */
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { currentUser, isOwner } from "@/lib/accounts/auth";
import type { User } from "@/lib/accounts/store";
import { encodeFlash } from "@/lib/mlo/flash";
import { adminActor } from "@/lib/mlo/auth";
import { requestOrigin } from "@/lib/mail/origin";
import { AGENT_FINDER as F } from "@/lib/content/agent-finder";
import { HOLD_COPY as H } from "@/lib/content/hold";
import type { HoldResult } from "@/lib/hold/pending";
import { addToContacts, canManageFinder, finderBook, finderOn, removeAgent, removeDetail, setHidden } from "@/lib/finder/service";
import { connectionLink, createFinderKey } from "@/lib/finder/keys";
import { partnerInviteHref } from "@/lib/finder/partner";
import { finderStore } from "@/lib/finder/store";
import { reviewRemoval } from "@/lib/finder/suppress";
import { VENDORS, type DetailField, type VendorId } from "@/lib/finder/types";

const go = (path: string, ok: boolean, lines: string[]): never => {
  const [p, hash] = path.split("#");
  redirect(`${p}${p.includes("?") ? "&" : "?"}f=${encodeURIComponent(encodeFlash({ ok, lines }))}${hash ? `#${hash}` : ""}`);
};
const me = async (): Promise<User> => (await currentUser()) ?? redirect("/sign-in");
const HOME = "/mlo/finder";
const profile = (id: string) => `/mlo/finder/${encodeURIComponent(id)}`;
const Id = z.string().regex(/^fa_[A-Za-z0-9_-]{6,40}$/);
const nameOf = async (u: User, id: string) => {
  const owner = finderBook(u);
  const a = owner ? await finderStore().agent(owner, id).catch(() => null) : null;
  return a ? `${a.firstName} ${a.lastName}`.trim() : "That agent";
};
/** Where a button came from: the list (with its filters) or the agent's page. */
const backTo = (from: string | undefined, id: string) => (from === "profile" ? profile(id) : from && from.startsWith("/mlo/finder") ? from : HOME);

async function ready(): Promise<User> {
  const u = await me();
  if (!finderOn()) go(HOME, false, [F.flash.off]);
  if (!finderBook(u)) go(HOME, false, [F.noBook]);
  return u;
}

/** "Add to my contacts": an agent contact in the book, tagged "Agent Finder", no permission recorded. */
export async function addToContactsAction(id: string, from?: string): Promise<void> {
  const u = await ready();
  if (!Id.safeParse(id).success) go(HOME, false, [F.flash.gone]);
  const name = await nameOf(u, id);
  const r = await addToContacts(u, id);
  if (!r.ok) return go(backTo(from, id), false, [F.flash.gone]);
  go(backTo(from, id), true, [r.existed ? F.flash.existed(name) : F.flash.added(name)]);
}

/**
 * "Draft a note": the agent in Contacts (added first if needed), opened at the email composer where Write it with
 * M8 drafts it. Nothing is sent from here; the send goes through the contact rules and the hold.
 */
export async function draftNoteAction(id: string): Promise<void> {
  const u = await ready();
  if (!Id.safeParse(id).success) go(HOME, false, [F.flash.gone]);
  const r = await addToContacts(u, id);
  if (!r.ok) return go(HOME, false, [F.flash.gone]);
  redirect(`/mlo/contacts/${encodeURIComponent(r.contactId)}?tab=conversation#email`);
}

/**
 * "Invite to Agent M8" (D106 → D107): the agent in Contacts (added first if needed), then the portal's invite
 * preview for that contact. Nothing is sent from here; the invite goes through its own preview and hold.
 */
export async function inviteToPortalAction(id: string): Promise<void> {
  const u = await ready();
  if (!Id.safeParse(id).success) go(HOME, false, [F.flash.gone]);
  const r = await addToContacts(u, id);
  if (!r.ok) return go(HOME, false, [F.flash.gone]);
  redirect(partnerInviteHref(r.contactId));
}

export async function hideAction(id: string, from?: string): Promise<void> {
  const u = await ready();
  const name = await nameOf(u, id);
  const ok = Id.safeParse(id).success && (await setHidden(u, id, true));
  go(from === "profile" ? profile(id) : HOME, ok, [ok ? F.flash.hidden(name) : F.flash.gone]);
}

export async function showAction(id: string, from?: string): Promise<void> {
  const u = await ready();
  const name = await nameOf(u, id);
  const ok = Id.safeParse(id).success && (await setHidden(u, id, false));
  go(from === "profile" ? profile(id) : `${HOME}?hidden=1`, ok, [ok ? F.flash.shown(name) : F.flash.gone]);
}

const FIELDS = ["email", "phone", "firm", "license", "city"] as const satisfies readonly DetailField[];

/** "Wrong? Remove" on one detail: dropped and kept out of later syncs and deliveries. */
export async function removeDetailAction(id: string, field: string, value: string): Promise<void> {
  const u = await ready();
  const f = (FIELDS as readonly string[]).includes(field) ? (field as DetailField) : null;
  const ok = !!f && Id.safeParse(id).success && (await removeDetail(u, id, f, String(value).slice(0, 300)));
  go(`${profile(id)}#contact`, ok, [ok ? F.flash.detail : F.flash.gone]);
}

/** "Remove this agent" (D104 hold). */
export async function removeAgentNowAction(id: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
  if (!finderOn()) return { ok: false, error: F.flash.off };
  if (!canManageFinder(u)) return { ok: false, error: F.flash.cant };
  const ok = Id.safeParse(id).success && (await removeAgent(u, id));
  return ok ? { ok: true, message: H.results.removed, href: HOME } : { ok: false, error: F.flash.gone };
}
export async function removeAgentAction(id: string): Promise<void> {
  const u = await ready();
  if (!canManageFinder(u)) go(profile(id), false, [F.flash.cant]);
  const ok = Id.safeParse(id).success && (await removeAgent(u, id));
  go(HOME, ok, [ok ? F.flash.removed : F.flash.gone]);
}

// ---- Where the data comes from ----

const DATA = "/mlo/finder/data";

/** Makes the loan officer's connection link for one vendor; the link is shown once (only its hash is kept). */
export async function createFinderKeyAction(vendor: string): Promise<{ ok: true; link: string } | { ok: false; error: string }> {
  const u = await currentUser();
  if (!u) return { ok: false, error: "Sign in again, then try once more." };
  if (!finderOn()) return { ok: false, error: F.flash.off };
  if (!canManageFinder(u) || !finderBook(u)) return { ok: false, error: F.data.assistant };
  if (!(VENDORS as readonly string[]).includes(vendor)) return { ok: false, error: "Pick RETR, MMI or Modex." };
  const key = await createFinderKey(finderBook(u)!, vendor as VendorId);
  const { accountStore } = await import("@/lib/accounts/store");
  await accountStore().audit({ at: new Date().toISOString(), actor: u.email, action: "finder.key_created", detail: { vendor } });
  return { ok: true, link: connectionLink(requestOrigin(await headers()), key, vendor as VendorId) };
}

async function dropKey(u: User, hash: string): Promise<boolean> {
  const owner = finderBook(u);
  if (!owner || !canManageFinder(u) || !/^[a-f0-9]{64}$/.test(hash)) return false;
  const k = await finderStore().key(hash);
  if (!k || k.ownerUserId !== owner) return false;
  await finderStore().deleteKey(owner, hash);
  return true;
}
export async function removeKeyNowAction(hash: string): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return { ok: false, error: "Sign in again, then try once more.", fix: { href: "/sign-in", label: "Sign in" } };
  return (await dropKey(u, hash)) ? { ok: true, message: F.flash.keyRemoved } : { ok: false, error: F.flash.gone };
}
export async function removeKeyAction(hash: string): Promise<void> {
  const u = await me();
  const ok = await dropKey(u, hash);
  go(`${DATA}#connect`, ok, [ok ? F.flash.keyRemoved : F.flash.gone]);
}

/** The owner's review of a removal request that couldn't be confirmed by email. */
export async function reviewRemovalAction(id: string, decision: "confirmed" | "rejected"): Promise<void> {
  const u = await currentUser();
  const basic = u ? null : await adminActor();
  if (!(isOwner(u) || basic)) go(`${DATA}#removals`, false, [F.flash.cant]);
  const ok = /^fr_[A-Za-z0-9_-]{6,40}$/.test(id) && (decision === "confirmed" || decision === "rejected") && (await reviewRemoval(u?.email ?? basic ?? "owner", id, decision));
  go(`${DATA}#removals`, ok, [ok ? F.flash.review : F.flash.gone]);
}
