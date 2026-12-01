"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { CONFIG } from "@/lib/config";
import { isLinkField, updateMyLinks, type LinkField } from "@/lib/registry/links";
import { MY_LINKS as L } from "@/lib/content/my-links";

const ANCHOR: Record<LinkField, string> = { calendly: "booking-link", applicationUrl: "application-link", phone: "phone" };

/**
 * D100: one of a loan officer's own links, saved from its inline Edit on Getting started. Bound per field
 * (`saveMyLinkAction.bind(null, "calendly")`); the box's words are the only thing read from the form.
 */
export async function saveMyLinkAction(field: LinkField, fd: FormData): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  if (!isLinkField(field)) redirect("/mlo/welcome#details");
  const r = await updateMyLinks(u, { [field]: String(fd.get("value") ?? "") });
  const label = L.fields[field].label;
  // Saved: back to the table, showing the new value. Refused: the same box opens again with why.
  const lines = r.ok ? [L.saved(label), ...(field === "phone" ? [] : [CONFIG.pricing.mloRouting ? L.savedPublicLive : L.savedPublicLater])] : [r.error];
  // A redirect from a server action drops the #anchor, so the landing spot rides in ?focus= (app/mlo/FixIt.tsx HashOpen).
  redirect(`/mlo/welcome?l=${encodeURIComponent(encodeFlash({ ok: r.ok, lines }))}&focus=${r.ok ? "saved" : ANCHOR[field]}`);
}
