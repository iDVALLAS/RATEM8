/**
 * lib/registry/links.ts — every loan officer's own booking link, application
 * (document upload) link and phone, set by them in Command Center (D100).
 * SERVER-ONLY. Kept in lib/registry/link-store.ts (Neon cc_mlo_links, else memory).
 *
 *  - A saved value wins over the build-time value in lib/config.ts (the
 *    NEXT_PUBLIC_CALENDLY_* / APPLICATION_URL_* defaults); a blank one goes
 *    back to that default. lib/config.ts mloById / ccAllMlos apply them once
 *    loaded (ensureRegistry loads them with the signed-up loan officers).
 *  - Signed-up loan officers (D45) keep their links on their sign-up record,
 *    as before: updateMyLinks hands those to updateOwnLinks.
 *  - Each person changes only their own record (their account's mloId), never
 *    an assistant, never another loan officer's. Name, NMLS, licenses and
 *    sponsor are never here: they stay in config (owner only).
 *  - Every change is audited with ids and which fields changed, never the values.
 *  - The public site: lib/route-context.ts puts them on the matched loan
 *    officer for each request (MLO_ROUTING on renders per request), with a
 *    short wait limit so a slow database never holds a page.
 */
import { z } from "zod";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { mloById } from "@/lib/config";
import { MY_LINKS as L } from "@/lib/content/my-links";
import { updateOwnLinks } from "./service";
import { linkStore, refreshLinks } from "./link-store";

export { ensureLinks, ensureLinksSoon, linkStore, newMemoryLinkStore, refreshLinks, resetLinksForTests, setLinkStoreForTests, type LinkRecord, type LinkStore } from "./link-store";

export type LinkField = "calendly" | "applicationUrl" | "phone";
export const LINK_FIELDS: readonly LinkField[] = ["calendly", "applicationUrl", "phone"];
export const isLinkField = (v: unknown): v is LinkField => (LINK_FIELDS as readonly unknown[]).includes(v);

/** The same checks as the sign-up form (D45): https links only, a 10-digit phone. */
const https = z.string().trim().max(300).refine((v) => v === "" || /^https:\/\/[^\s<>"\[\]]+$/.test(v), L.errors.https);
const phone = z
  .string()
  .trim()
  .max(30)
  .transform((v) => v.replace(/\D/g, ""))
  .refine((v) => v === "" || v.length === 10 || (v.length === 11 && v.startsWith("1")), L.errors.phone)
  .transform((v) => (v ? `${v.slice(-10, -7)}-${v.slice(-7, -4)}-${v.slice(-4)}` : ""));
export const LinkInput = z.object({ calendly: https, applicationUrl: https, phone });

/** Who may change a record: the active, non-assistant account it belongs to. */
export function canEditLinks(user: User | null): user is User & { mloId: string } {
  return !!user && user.status === "active" && user.role !== "assistant" && !!user.mloId && !!mloById(user.mloId);
}

export type LinksView = {
  mloId: string;
  source: "config" | "signup";
  /** What's in use now (the saved value, else the default). */
  calendly: string;
  applicationUrl: string;
  phone: string;
  /** Which fields were set here, in Command Center. */
  saved: Record<LinkField, boolean>;
  /** Whether this person may change them. */
  canEdit: boolean;
};

/** A person's own links as Getting started shows them. Null when the account has no loan officer record. */
export async function myLinks(user: User): Promise<LinksView | null> {
  const mlo = mloById(user.mloId);
  if (!mlo) return null;
  const rec = mlo.source === "signup" ? null : await linkStore().get(mlo.id).catch(() => null);
  const signup = mlo.source === "signup";
  return {
    mloId: mlo.id,
    source: signup ? "signup" : "config",
    calendly: rec?.calendly || mlo.calendly,
    applicationUrl: rec?.applicationUrl || mlo.applicationUrl,
    phone: rec?.phone || mlo.phone || "",
    saved: { calendly: signup ? !!mlo.calendly : !!rec?.calendly, applicationUrl: signup ? /^https:/.test(mlo.applicationUrl) : !!rec?.applicationUrl, phone: signup ? !!mlo.phone : !!rec?.phone },
    canEdit: canEditLinks(user),
  };
}

export type LinkResult = { ok: true; changed: LinkField[] } | { ok: false; error: string };

/**
 * Saves the person's own links. `input` may carry any of the three fields; the ones left out keep their saved value.
 * Signed-up loan officers keep theirs on the sign-up record (D45 updateOwnLinks).
 */
export async function updateMyLinks(user: User, input: Partial<Record<LinkField, string>>, now = Date.now()): Promise<LinkResult> {
  if (!user || user.status !== "active") return { ok: false, error: L.errors.signIn };
  if (user.role === "assistant") return { ok: false, error: L.errors.assistant };
  const mlo = mloById(user.mloId);
  if (!mlo || !user.mloId) return { ok: false, error: L.errors.noRecord };
  const current = await myLinks(user);
  if (!current) return { ok: false, error: L.errors.noRecord };
  const prior = mlo.source === "signup" ? null : await linkStore().get(mlo.id);
  const base = { calendly: prior?.calendly ?? "", applicationUrl: prior?.applicationUrl ?? "", phone: prior?.phone ?? "" };
  if (mlo.source === "signup") {
    base.calendly = mlo.calendly;
    base.applicationUrl = /^https:/.test(mlo.applicationUrl) ? mlo.applicationUrl : "";
    base.phone = mlo.phone ?? "";
  }
  const next = { ...base };
  for (const f of LINK_FIELDS) if (typeof input[f] === "string") next[f] = String(input[f]);
  const p = LinkInput.safeParse(next);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? L.errors.check };
  const was = (f: LinkField) => (f === "phone" ? (LinkInput.shape.phone.safeParse(base.phone).data ?? base.phone) : base[f].trim());
  const changed = LINK_FIELDS.filter((f) => p.data[f] !== was(f));
  if (mlo.source === "signup") {
    const r = await updateOwnLinks(user, p.data, now);
    return r.ok ? { ok: true, changed } : r;
  }
  await linkStore().put({ mloId: mlo.id, ...p.data, updatedAt: new Date(now).toISOString(), updatedBy: user.id });
  await refreshLinks().catch(() => undefined);
  await accountStore().audit({ at: new Date(now).toISOString(), actor: user.email, action: "mlo.links", detail: { mloId: mlo.id, userId: user.id, fields: changed.join(",") } });
  return { ok: true, changed };
}
