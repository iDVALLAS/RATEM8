import type { Metadata } from "next";
import Link from "next/link";
import PageShell from "@/app/mlo/CcShell";
import { requireViewer } from "@/lib/mlo/page-auth";
import { decodeFlash } from "@/lib/mlo/flash";
import { emailFooter } from "@/lib/messaging/email";
import { ccPhotoFor, signatureForEditor, suggestSignature } from "@/lib/profile/signature";
import { photoPath } from "@/lib/profile/sig-photo";
import { SIG_COPY } from "@/lib/content/email-signature";
import { FlashBox } from "../MloChrome";
import Editor from "./Editor";
import { restoreSignatureAction, saveSignatureAction, testSignatureAction } from "./actions";
import "../mlo.css";
import "./signature.css";
import PageHead from "@/app/mlo/PageHead";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Email signature", robots: { index: false, follow: false } };

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

/** /mlo/signature — the signature under every email you send from Command Center (D49, D99). */
export default async function SignaturePage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  const v = await requireViewer();
  const me = v.user;
  if (!me) {
    return (
      <PageShell>
        <div className="mlo-wrap"><h1 className="tagline text-4xl">Email signature</h1><p className="mlo-note"><Link href="/sign-in">Sign in with your email</Link> to set your signature.</p></div>
      </PageShell>
    );
  }
  const saved = await signatureForEditor(me);
  const suggestion = suggestSignature(me);
  return (
    <PageShell>
      <div className="mlo-wrap">
        <PageHead k="signature" title="Email signature" how={<p className="mlo-note">{SIG_COPY.intro}</p>} />
        <FlashBox flash={decodeFlash(f)} />
        <Editor
          action={saveSignatureAction}
          initial={saved.doc}
          initialPhotoSrc={saved.doc?.photo ? photoPath(saved.doc.photo) : null}
          saved={!!saved.doc}
          suggestion={suggestion}
          ccPhoto={ccPhotoFor(me)}
          footer={emailFooter(me, "https://…/my/…")}
        />
        <section className="mlo-section sig-after" aria-label="Your old signature and a test email">
          <div className="mlo-actions sig-after__row">
            {saved.prev ? (
              <form action={restoreSignatureAction}>
                <button type="submit" className="mlo-btn mlo-btn--ghost">{SIG_COPY.save.restore}</button>
              </form>
            ) : null}
            {saved.doc ? (
              <form action={testSignatureAction}>
                <button type="submit" className="mlo-btn mlo-btn--ghost">{SIG_COPY.save.test}</button>
              </form>
            ) : null}
          </div>
          <p className="mlo-note">{saved.prev ? SIG_COPY.save.oldFrom(when(saved.prev.updatedAt)) : SIG_COPY.save.kept} {saved.doc ? SIG_COPY.save.clearHint : null}</p>
        </section>
      </div>
    </PageShell>
  );
}
