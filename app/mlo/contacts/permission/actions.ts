"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { recordPickedConsent, type Who } from "@/lib/contacts/bulk-consent";
import { recordPermissionCopy as rp } from "@/lib/content/record-permission";
import type { HoldResult } from "@/lib/hold/pending";
import { checkLines, recordDncBulk, recordRndBulk } from "@/lib/messaging/service";
import { importPeople } from "@/lib/contacts/imports";
import { importCheckCopy as kc } from "@/lib/content/import-check";
import { checkScope, scopePeople } from "@/lib/contacts/scope";

const IMP = /^imp_[A-Za-z0-9_-]{6,40}$/;

/** D75: phone type (Twilio Lookup) for one import's people, up to 100 per tap (bound: `lineCheckImportAction.bind(null, importId)`). */
export async function lineCheckImportAction(importId: string): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const id = IMP.test(String(importId)) ? String(importId) : "";
  const r = id ? await checkLines(u, await importPeople(u, id)) : null;
  redirect(`/mlo/contacts/permission?${id ? `import=${id}&` : ""}f=${encodeFlash({ ok: !!r && r.checked > 0, lines: [r ? kc.lineDone(r) : kc.noTwilio] })}#lines`);
}

/** D78: phone type for the people picked on Contacts or a list, up to 100 per tap (bound: `lineCheckScopeAction.bind(null, scope)`). */
export async function lineCheckScopeAction(scope: string): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const sc = checkScope(new URLSearchParams(String(scope).slice(0, 20_000)));
  const r = sc ? await checkLines(u, await scopePeople(u, sc)) : null;
  redirect(`/mlo/contacts/permission?${sc ? `${sc}&` : ""}f=${encodeFlash({ ok: !!r && r.checked > 0, lines: [r ? kc.lineDone(r) : kc.noTwilio] })}#lines`);
}

/** D116: who a bound action covers, from the page's own address part (`import=…`, a scope, or `since=…`). */
function whoOf(bound: string): Who {
  const p = new URLSearchParams(String(bound).slice(0, 20_000));
  const imp = p.get("import") ?? "";
  const since = Number(p.get("since"));
  return { importId: IMP.test(imp) ? imp : null, scope: IMP.test(imp) ? "" : checkScope(p), since: since >= 1990 && since <= 2100 ? since : null };
}

function pickedInput(fd: FormData): { raw: unknown; confirms: { ours: boolean; aiVoice: boolean } } {
  let raw: unknown = null;
  try {
    raw = JSON.parse(String(fd.get("settings") ?? "").slice(0, 20_000));
  } catch {
    raw = null;
  }
  return { raw, confirms: { ours: fd.get("ours") === "on", aiVoice: fd.get("aiVoice") === "on" } };
}

/** D116 (D104 hold): hold → 5 seconds → this. Bound: `recordPickedNowAction.bind(null, who)`. */
export async function recordPickedNowAction(bound: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return { ok: false, error: "Sign in again.", fix: { href: "/sign-in", label: "Sign in" } };
  const { raw, confirms } = pickedInput(fd);
  const r = await recordPickedConsent(u, whoOf(bound), raw, confirms);
  return r.ok ? { ok: true, message: rp.done(r) } : { ok: false, error: r.error };
}

/** The same without JavaScript: records, then back to the page with the result. */
export async function recordPickedAction(bound: string, fd: FormData): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const { raw, confirms } = pickedInput(fd);
  const who = whoOf(bound);
  const r = await recordPickedConsent(u, who, raw, confirms);
  const back = who.importId ? `import=${who.importId}&` : who.scope ? `${who.scope}&` : who.since ? `since=${who.since}&` : "";
  redirect(`/mlo/contacts/permission?${back}f=${encodeFlash({ ok: r.ok, lines: [r.ok ? rp.done(r) : r.error] })}#record`);
}

export async function rndBulkAction(fd: FormData): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const r = await recordRndBulk(u, String(fd.get("rows") ?? ""), String(fd.get("source") ?? ""));
  // D116: back to the same people (an import, a selection or a list).
  const imp = String(fd.get("import") ?? "");
  const sc = checkScope(new URLSearchParams(String(fd.get("scope") ?? "").slice(0, 20_000)));
  redirect(`/mlo/contacts/permission?${IMP.test(imp) ? `import=${imp}&` : sc ? `${sc}&` : ""}f=${encodeFlash({ ok: r.updated > 0, lines: [`Reassigned-number results recorded for ${r.updated} ${r.updated === 1 ? "contact" : "contacts"}${r.skipped ? `; ${r.skipped} line${r.skipped === 1 ? "" : "s"} skipped (not yours, or not phone, date, answer)` : ""}.`] })}#rnd`);
}

export async function dncBulkAction(fd: FormData): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const r = await recordDncBulk(u, String(fd.get("rows") ?? ""), String(fd.get("source") ?? ""));
  const imp = String(fd.get("import") ?? "");
  const sc = checkScope(new URLSearchParams(String(fd.get("scope") ?? "").slice(0, 20_000)));
  redirect(`/mlo/contacts/permission?${IMP.test(imp) ? `import=${imp}&` : sc ? `${sc}&` : ""}f=${encodeFlash({ ok: r.updated > 0, lines: [`Do-not-call results recorded for ${r.updated} ${r.updated === 1 ? "contact" : "contacts"}${r.skipped ? `; ${r.skipped} line${r.skipped === 1 ? "" : "s"} skipped (not yours, or not phone and yes/no)` : ""}.`] })}#dnc`);
}
