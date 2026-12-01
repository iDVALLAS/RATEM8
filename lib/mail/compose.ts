/**
 * lib/mail/compose.ts — one email's plain-text and HTML parts (D99). PURE.
 *
 * The order never changes: the message, then the signature, then (for
 * client email) the compliance footer, exactly as lib/messaging/email.ts
 * writes it. The plain-text part is byte-for-byte what D49 sent. The HTML
 * part escapes the message and the footer, keeps their line breaks, makes
 * their https:// addresses clickable (the footer's stop link), and puts the
 * signature's own HTML (lib/profile/sig-format.ts) between them. Inline
 * styles only, for Outlook and Gmail.
 *
 * Without a signature, an email stays plain text only, as before.
 */
import { escapeHtml } from "@/lib/profile/sig-format";

export type MailParts = { text: string; html: string | null };
export type SigParts = { text: string; html: string };

const FONT = "Arial,Helvetica,sans-serif";

/** Plain words as HTML: escaped, line breaks kept, https:// addresses as links. */
export function textToHtml(s: string): string {
  const out: string[] = [];
  let at = 0;
  for (const m of s.matchAll(/https:\/\/[^\s<>"']+/g)) {
    let url = m[0];
    const tail = url.match(/[.,;:!?)\]]+$/);
    if (tail) url = url.slice(0, -tail[0].length);
    const i = m.index ?? 0;
    out.push(escapeHtml(s.slice(at, i)));
    out.push(`<a href="${escapeHtml(url)}" style="color:#0b5bd3;text-decoration:underline;">${escapeHtml(url)}</a>`);
    at = i + url.length;
  }
  out.push(escapeHtml(s.slice(at)));
  return out.join("").replace(/\r?\n/g, "<br>");
}

export function composeEmail(body: string, sig: SigParts | null, footer: string | null = null): MailParts {
  const text = footer === null ? (sig ? `${body}\n\n${sig.text}` : body) : `${body}\n\n${sig ? `${sig.text}\n\n` : ""}${footer}`;
  if (!sig) return { text, html: null };
  const html = [
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>`,
    `<body style="margin:0;padding:0;">`,
    `<div style="font-family:${FONT};font-size:14px;line-height:21px;color:#1d1d1f;">${textToHtml(body)}</div>`,
    `<div style="margin:18px 0 0 0;">${sig.html}</div>`,
    footer === null ? "" : `<div style="margin:18px 0 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:#6b6b70;">${textToHtml(footer)}</div>`,
    `</body></html>`,
  ].join("");
  return { text, html };
}
