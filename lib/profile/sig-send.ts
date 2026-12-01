/**
 * lib/profile/sig-send.ts — "Email me a test" on /mlo/signature (D99).
 * SERVER-ONLY. Goes only to the person's own sign-in email (or their
 * connected mailbox's own address): a short line, their signature and the
 * same compliance footer a client email gets, as text and HTML. From their
 * connected mailbox when there is one, else from Command Center's address.
 */
import type { User } from "@/lib/accounts/store";
import { SIG_COPY } from "@/lib/content/email-signature";
import { composeEmail } from "@/lib/mail/compose";
import { mailboxFor, sendFromMailbox } from "@/lib/mail/service";
import { emailFooter } from "@/lib/messaging/email";
import { resendMail, type Mailer } from "@/lib/pilot/service";
import { mloById } from "@/lib/config";
import { signatureBlock } from "./signature";

export async function sendSignatureTest(user: User, send: Mailer = resendMail, now = new Date()): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  if (user.status !== "active") return { ok: false, error: SIG_COPY.errors.inactive };
  const sig = await signatureBlock(user).catch(() => null);
  const mail = composeEmail(SIG_COPY.testEmail.body, sig, emailFooter(user, null));
  const box = await mailboxFor(user);
  if (box?.status === "connected") {
    const r = await sendFromMailbox(user, { fromName: mloById(user.mloId)?.name ?? user.name, to: box.email, subject: SIG_COPY.testEmail.subject, text: mail.text, html: mail.html }, now);
    return r.ok ? { ok: true, to: box.email } : { ok: false, error: r.error };
  }
  const ok = await send({ to: user.email, subject: SIG_COPY.testEmail.subject, text: mail.text, html: mail.html });
  return ok ? { ok: true, to: user.email } : { ok: false, error: SIG_COPY.save.testFailed };
}
