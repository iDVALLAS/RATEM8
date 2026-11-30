"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { restoreSignature, saveRichSignature } from "@/lib/profile/signature";
import { sendSignatureTest } from "@/lib/profile/sig-send";
import { SIG_COPY } from "@/lib/content/email-signature";

const back = (f: { ok: boolean; lines: string[] }, hash = "") => redirect(`/mlo/signature?f=${encodeURIComponent(encodeFlash(f))}${hash}`);

/**
 * D49/D99: save (or clear) your own email signature. The editor sends the
 * lines as JSON and the photo as "keep", "none" or a shrunk data: URL; the
 * server checks all of it again (lib/profile/signature.ts). Only ever the
 * signed-in person's own signature.
 */
export async function saveSignatureAction(fd: FormData): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  let draft: unknown = null;
  try {
    draft = JSON.parse(String(fd.get("doc") ?? "null"));
  } catch {
    draft = null;
  }
  const r = await saveRichSignature(u, draft, String(fd.get("photo") ?? "keep"));
  back(r.ok ? { ok: true, lines: [r.text ? SIG_COPY.save.saved : SIG_COPY.save.removed] } : { ok: false, lines: [r.error] });
}

/** "Use my old one": swaps the kept signature back in (the current one is kept in turn). */
export async function restoreSignatureAction(): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const r = await restoreSignature(u);
  back(r.ok ? { ok: true, lines: [SIG_COPY.save.restored] } : { ok: false, lines: [r.error] });
}

/** "Email me a test": the saved signature under a short line, to your own address only. */
export async function testSignatureAction(): Promise<void> {
  const u = (await currentUser()) ?? redirect("/sign-in");
  const r = await sendSignatureTest(u);
  back(r.ok ? { ok: true, lines: [SIG_COPY.save.testSent(r.to)] } : { ok: false, lines: [r.error] });
}
