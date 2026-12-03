"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { incr } from "@/lib/m8/kv";
import { requestOrigin } from "@/lib/mail/origin";
import { confirmRemoval, requestRemoval } from "@/lib/finder/suppress";

/**
 * /agents/remove (D106): an agent asks to be left out of Agent Finder. Public; 10 requests an hour per hashed
 * address. The request takes effect at once; the answer never says whether anyone had them on file.
 */
export async function requestRemovalAction(fd: FormData): Promise<void> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const who = createHash("sha256").update(`finder-remove:${ip}`).digest("hex").slice(0, 16);
  if ((await incr(`cc:finder-remove:${who}:${Math.floor(Date.now() / 3_600_000)}`, 4000)) > 10) redirect("/agents/remove?r=busy");
  const r = await requestRemoval({ state: String(fd.get("state") ?? ""), license: String(fd.get("license") ?? ""), email: String(fd.get("email") ?? "") }, requestOrigin(h));
  if (!r.ok) redirect(`/agents/remove?r=${r.error}`);
  redirect(`/agents/remove?r=${r.emailed ? "emailed" : "review"}`);
}

/** The emailed link's button (a POST, so a mail scanner opening the link confirms nothing). */
export async function confirmRemovalAction(token: string): Promise<void> {
  const ok = await confirmRemoval(String(token));
  redirect(`/agents/remove/confirm?r=${ok ? "ok" : "bad"}`);
}
