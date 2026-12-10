"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/accounts/auth";
import { checkScope } from "@/lib/contacts/scope";
import { checkListEmail, DAILY_LIST_EMAILS, runListEmail, startListEmail, stopListEmail, writeListEmail, type ListWriteResult } from "@/lib/contacts/list-email";
import { listEmailCopy as L } from "@/lib/content/list-email";
import type { HoldResult } from "@/lib/hold/pending";

const SIGN_IN = { ok: false as const, error: "Sign in again." };
const str = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").slice(0, max);
/** The scope is bound by the page (`ids=…` or `scope=list&…`), rebuilt from known keys only. */
const clean = (scope: string) => checkScope(new URLSearchParams(scope));
/** D122: a photo's token and description, or none. */
const photoOf = (token: unknown, alt: unknown) => (typeof token === "string" && token ? { token: token.slice(0, 40), alt: String(alt ?? "").slice(0, 200) } : null);

/** "Write it with M8": one draft for the whole list. Never sends. */
export async function writeListEmailAction(scope: string, input: { topic: string | null; ask: string }): Promise<ListWriteResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  return writeListEmail(u, clean(scope), { topic: typeof input?.topic === "string" ? input.topic.slice(0, 40) : null, ask: String(input?.ask ?? "").slice(0, 300) });
}

/** Before the preview opens: the words checked and what the first person sees. */
export async function checkListEmailAction(scope: string, subject: string, body: string, photo: { token: string; alt: string } | null = null) {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  return checkListEmail(u, clean(scope), String(subject ?? "").slice(0, 200), String(body ?? "").slice(0, 2000), new Date(), photoOf(photo?.token, photo?.alt));
}

/** After the hold and the 5-second undo: re-checked on the server, saved, and sending starts in the background. */
export async function sendListEmailNowAction(scope: string, label: string, fd: FormData): Promise<HoldResult> {
  const u = await currentUser();
  if (!u) return SIGN_IN;
  const r = await startListEmail(u, clean(scope), String(label).slice(0, 80), str(fd, "subject", 200), str(fd, "body", 2000), new Date(), photoOf(fd.get("photo"), fd.get("photoAlt")));
  if (!r.ok) return { ok: false, error: r.error };
  after(async () => {
    await runListEmail(r.job.id, new Date(), { budgetMs: 45_000 }).catch(() => 0);
  });
  revalidatePath("/mlo/contacts/email");
  return { ok: true, message: L.sent(r.job.people.length, DAILY_LIST_EMAILS), href: "/mlo/contacts/email#jobs" };
}

export async function stopListEmailAction(jobId: string): Promise<void> {
  const u = await currentUser();
  if (!u) return;
  await stopListEmail(u, String(jobId));
  revalidatePath("/mlo/contacts/email");
}
