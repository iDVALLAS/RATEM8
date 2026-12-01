/**
 * lib/profile/sig-format.ts — tidying and drawing a signature (D99). PURE.
 *
 *  - `tidySignature` fixes spacing, turns no-break spaces into spaces, drops
 *    empty lines, joins a label left alone on its line ("M") to the line
 *    after it, and makes short leading labels (M / O / E / A, "Z:") bold.
 *    The words and the links never change: `sameWordsAndLinks` proves it.
 *  - `signatureText` is the plain-text part of an email. A link whose words
 *    aren't its address reads "Apply Now (https://…)", so nothing is lost.
 *  - `signatureHtml` is the HTML part: inline styles and a table, the way
 *    Outlook draws email. Every word is escaped; only checked addresses
 *    become links.
 */
import { cleanHref, lineText, linksOf, mergeRuns, parsePlainSignature, settleLines, type SigDoc, type SigLine, type SigRun } from "./sig-parse";

const NBSP = /\u00a0/g;

/** A label at the start of a line, after a "|", or after a wide gap. */
const LABEL = /^([A-Z]{1,2}:?)(?=[\s\u00a0])/;

function boldLabels(line: SigLine): SigLine {
  const out: SigRun[] = [];
  // Whether the next text position counts as "the start" (line start, after a | or after a wide gap).
  let atStart = true;
  for (let k = 0; k < line.length; k++) {
    const r = line[k];
    if (r.href || r.b) {
      out.push(r);
      atStart = false;
      continue;
    }
    const s = r.t;
    let i = 0;
    let buf = "";
    while (i < s.length) {
      if (atStart) {
        const m = LABEL.exec(s.slice(i));
        if (m) {
          const rest = s.slice(i + m[1].length);
          const nextRun = line[k + 1];
          const after = rest.replace(/^[\s\u00a0]+/, "");
          // Only a real label: a colon, a wide gap, or a number, link or address after it ("I help" is not a label).
          const gap = /^(\u00a0|\s{2,})/.test(rest);
          const ok = m[1].endsWith(":") || gap || /^[\d(+]/.test(after) || (!after && !!nextRun?.href);
          if (ok) {
            if (buf) out.push({ t: buf });
            out.push({ t: m[1], b: true });
            buf = "";
            i += m[1].length;
            atStart = false;
            continue;
          }
        }
      }
      const ch = s[i];
      buf += ch;
      if (ch === "|") atStart = true;
      else if (!/[\s\u00a0]/.test(ch)) atStart = false;
      else if (/[\s\u00a0]{2}$/.test(buf)) atStart = true;
      i++;
    }
    if (buf) out.push({ t: buf });
  }
  return mergeRuns(out);
}

function tidySpacing(line: SigLine): SigLine {
  const runs = line.map((r) => ({ ...r, t: r.t.replace(NBSP, " ") }));
  // Spaces around a "|" separator, then one space wherever there were several.
  const joined: SigRun[] = runs.map((r) => (r.href ? r : { ...r, t: r.t.replace(/\s*\|\s*/g, " | ") }));
  const out: SigRun[] = [];
  for (const r of joined) {
    let t = r.t.replace(/\s{2,}/g, " ");
    const prev = out[out.length - 1];
    if (prev && /\s$/.test(prev.t) && /^\s/.test(t)) t = t.replace(/^\s+/, "");
    out.push({ ...r, t });
  }
  return mergeRuns(out);
}

/**
 * The Tidy it up button. Works on the device, no AI. Keeps every word (in
 * order) and every link (words and address).
 */
export function tidySignature(doc: SigDoc): SigDoc {
  // Labels are read before the no-break spaces go (Outlook writes "M&nbsp; 206…").
  let lines = settleLines(doc.lines).filter((l) => l.length);
  // A label alone on its line ("M" in one table cell, the number in the next) joins the line after it.
  const merged: SigLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lineText(lines[i]).trim();
    if (/^[A-Z]{1,2}:?$/.test(t) && !lines[i].some((r) => r.href) && i + 1 < lines.length) {
      merged.push([{ t: `${t}\u00a0` }, ...lines[i + 1]]);
      i++;
      continue;
    }
    merged.push(lines[i]);
  }
  lines = merged.map(boldLabels).map(tidySpacing);
  return { ...doc, lines: settleLines(lines).filter((l) => l.length), tidy: true };
}

const squash = (s: string) => s.replace(/[\s\u00a0]+/g, "");

/** True when two signatures say the same words in the same order and carry the same links. */
export function sameWordsAndLinks(a: SigLine[], b: SigLine[]): boolean {
  const words = (ls: SigLine[]) => squash(ls.map(lineText).join(" "));
  const links = (ls: SigLine[]) => JSON.stringify(linksOf(ls).map((l) => [squash(l.t), l.href]));
  return words(a) === words(b) && links(a) === links(b);
}

// ------------------------------------------------------------------ text part

/** The address as a person would read it: the URL, the email address or the phone number. */
function readable(href: string): string {
  if (/^mailto:/i.test(href)) return href.slice(7);
  if (/^tel:/i.test(href)) return href.slice(4);
  return href;
}

/** Whether a link's words already say its address ("pat@example.com", "www.example.com"). */
function saysItsAddress(t: string, href: string): boolean {
  const a = squash(t).toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  const b = readable(href).toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (a === b) return true;
  if (/^tel:/i.test(href)) return a.replace(/\D/g, "").endsWith(b.replace(/\D/g, "").slice(-10)) && a.replace(/\D/g, "").length >= 7;
  return false;
}

export function lineAsText(l: SigLine): string {
  return l.map((r) => (r.href && !saysItsAddress(r.t, r.href) ? `${r.t} (${readable(r.href)})` : r.t)).join("").replace(NBSP, " ").replace(/[ \t]+$/g, "");
}

/** The signature as it goes in the plain-text part of every email. */
export function signatureText(doc: SigDoc): string {
  return doc.lines.map(lineAsText).join("\n").trim();
}

// ------------------------------------------------------------------ HTML part

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const FONT = "Arial,Helvetica,sans-serif";
const INK = "#1d1d1f";
const SOFT = "#3e4a45";
const LINK = "#0b5bd3";
const LABEL_INK = "#0f6e56";
export const PHOTO_PX = 80;

function runHtml(r: SigRun, labelish: boolean): string {
  const t = escapeHtml(r.t).replace(/\u00a0/g, "&nbsp;");
  if (r.href) {
    const c = cleanHref(r.href);
    // Only an address that cleans to itself becomes a link; anything else is just the words.
    if (c.status === "ok" && c.href === r.href) {
      const inner = r.b ? `<b>${t}</b>` : t;
      return `<a href="${escapeHtml(c.href)}" style="color:${LINK};text-decoration:underline;">${inner}</a>`;
    }
    return r.b ? `<b>${t}</b>` : t;
  }
  if (r.b && labelish) return `<b style="color:${LABEL_INK};">${t}</b>`;
  return r.b ? `<b>${t}</b>` : t;
}

const isQuote = (t: string) => /^["“].+["”]$/.test(t.trim());

function linesHtml(doc: SigDoc): string {
  const size = doc.layout === "compact" ? 13 : 14;
  return doc.lines
    .map((l, i) => {
      if (!l.length) return `<div style="margin:0;font-size:8px;line-height:8px;">&nbsp;</div>`;
      const text = lineText(l);
      let style = `margin:0;font-family:${FONT};font-size:${size}px;line-height:${size + 6}px;color:${INK};`;
      if (doc.tidy && i === 0) style = `margin:0;font-family:${FONT};font-size:${size + 2}px;line-height:${size + 8}px;font-weight:700;color:${INK};`;
      else if (doc.tidy && i === 1) style = `margin:0;font-family:${FONT};font-size:${size}px;line-height:${size + 6}px;color:${SOFT};`;
      else if (doc.tidy && isQuote(text)) style = `margin:2px 0;font-family:${FONT};font-size:${size}px;line-height:${size + 6}px;font-style:italic;color:#555555;`;
      return `<div style="${style}">${l.map((r) => runHtml(r, !!doc.tidy && /^[A-Z]{1,2}:?$/.test(r.t))).join("")}</div>`;
    })
    .join("");
}

/** A photo address the HTML may use: our own /sig/ route (relative on the page, absolute in email), or a data: image only for the editor's preview. */
function photoSrcOk(src: string, preview: boolean): boolean {
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?\/sig\/[A-Za-z0-9_-]{32}\.(jpg|png)$/i.test(src)) return true;
  if (/^\/sig\/[A-Za-z0-9_-]{32}\.(jpg|png)$/.test(src)) return preview;
  if (/^http:\/\/localhost(:\d+)?\/sig\/[A-Za-z0-9_-]{32}\.(jpg|png)$/.test(src)) return true;
  return preview && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(src);
}

/**
 * The signature as HTML for the email's HTML part. `photoSrc` is where the
 * photo is served (see lib/profile/sig-photo.ts); without it, or in the
 * Compact layout, there's no photo.
 */
export function signatureHtml(doc: SigDoc, opts: { photoSrc?: string | null; preview?: boolean } = {}): string {
  const body = linesHtml(doc);
  const table = `border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;`;
  const src = opts.photoSrc && doc.photo && doc.layout !== "compact" && photoSrcOk(opts.photoSrc, !!opts.preview) ? opts.photoSrc : null;
  const cell = `vertical-align:top;font-family:${FONT};font-size:14px;line-height:20px;color:${INK};`;
  if (!src) return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="${table}"><tr><td style="${cell}">${body}</td></tr></table>`;
  const alt = escapeHtml(lineText(doc.lines[0] ?? []).trim().slice(0, 80) || "Photo");
  const p0 = doc.photo!;
  // Round only works on a square picture (a wide logo would be squashed), so a wide one keeps square corners.
  const ph = p0.shape === "round" && p0.w && p0.h && p0.w !== p0.h ? { ...p0, shape: "square" as const } : p0;
  const radius = ph.shape === "round" ? "50%" : "8px";
  // A logo keeps its own shape: the longer side is 80 px (a round photo is always square).
  const scale = PHOTO_PX / Math.max(ph.w || PHOTO_PX, ph.h || PHOTO_PX, 1);
  const w = ph.shape === "round" ? PHOTO_PX : Math.max(16, Math.round((ph.w || PHOTO_PX) * scale));
  const h = ph.shape === "round" ? PHOTO_PX : Math.max(16, Math.round((ph.h || PHOTO_PX) * scale));
  const img = `<img src="${escapeHtml(src)}" width="${w}" height="${h}" alt="${alt}" style="display:block;width:${w}px;height:${h}px;border:0;outline:none;text-decoration:none;border-radius:${radius};">`;
  if (doc.layout === "stacked") {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="${table}"><tr><td style="padding:0 0 8px 0;">${img}</td></tr><tr><td style="${cell}">${body}</td></tr></table>`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="${table}"><tr><td width="${PHOTO_PX + 14}" style="vertical-align:top;padding:0 14px 0 0;">${img}</td><td style="${cell}">${body}</td></tr></table>`;
}

/** A D49 plain-text signature, read as the new kind (migrate on read). */
export function docFromPlainText(text: string): SigDoc {
  return { v: 2, lines: parsePlainSignature(text), layout: "stacked", photo: null };
}
