/**
 * lib/profile/sig-parse.ts — reading a pasted email signature (D99). PURE:
 * no DOM, no server imports, so the editor and the server run the same code.
 *
 * A signature is lines of text runs. A run is plain text, optionally bold,
 * optionally a link. That is all a signature can hold: no images (the photo
 * is its own step), no colors, no fonts, no scripts.
 *
 * `parseSignatureHtml` is a small allowlist walker over a tokenizer written
 * here (no HTML library). It keeps text, line breaks, bold and links whose
 * address is https://, mailto: or tel:. Everything else is dropped: script,
 * style, head and hidden content with what's inside them, comments
 * (Outlook's `<!--[if mso]>` blocks), `<o:p>` and other Office tags (their
 * text stays), images and tracking pixels, event handlers and every other
 * attribute, and javascript:/data:/vbscript:/relative links (the words stay,
 * the link goes). An http:// link is kept so the editor can show
 * "Needs https://"; the server refuses to save one.
 */

export type SigRun = { t: string; href?: string; b?: true };
export type SigLine = SigRun[];
export type SigLayout = "beside" | "stacked" | "compact";
export type SigShape = "round" | "square";
export type SigPhoto = { token: string; type: "image/jpeg" | "image/png"; shape: SigShape; w: number; h: number };
/** A saved signature. `tidy` turns on the name/quote styling the Tidy button adds. */
export type SigDoc = { v: 2; lines: SigLine[]; layout: SigLayout; photo: SigPhoto | null; tidy?: boolean };

export const SIG_LAYOUTS: SigLayout[] = ["beside", "stacked", "compact"];
/** Limits for the rich signature (D49's plain one was 10 lines / 600 characters). */
export const SIG_MAX_LINES = 16;
export const SIG_MAX_CHARS = 1200;
export const SIG_MAX_RUNS = 16;
export const SIG_MAX_RUN = 300;
export const HREF_MAX = 600;
/** The most pasted HTML the editor reads (Outlook pads signatures with a lot of markup). */
export const PASTE_MAX = 400_000;

export type HrefStatus = "ok" | "http" | "unsafe";

const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

/** Outlook on the web wraps links in "safe links"; the real address is the url parameter. */
function unwrapSafelink(href: string): string {
  try {
    const u = new URL(href);
    if (/(^|\.)safelinks\.protection\.outlook\.com$/i.test(u.hostname)) {
      const inner = u.searchParams.get("url");
      if (inner) return inner;
    }
  } catch {
    /* not a URL */
  }
  return href;
}

/**
 * The link's address, cleaned, and whether it can go in a signature.
 * Whitespace and control characters are removed first, so "java\nscript:"
 * is caught as javascript:.
 */
export function cleanHref(raw: string): { href: string; status: HrefStatus } {
  let h = String(raw ?? "").replace(/[\x00-\x20\x7f-\x9f\u{200b}-\u{200f}\u{2028}\u{2029}\u{feff}]/gu, "");
  if (!h || h.length > HREF_MAX) return { href: "", status: "unsafe" };
  h = unwrapSafelink(h);
  if (/^www\.[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$|\?|#)/i.test(h)) h = `https://${h}`;
  if (/^https:\/\//i.test(h)) {
    try {
      const u = new URL(h);
      if (u.protocol !== "https:" || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) || u.username || u.password) return { href: "", status: "unsafe" };
      return { href: u.href, status: "ok" };
    } catch {
      return { href: "", status: "unsafe" };
    }
  }
  if (/^http:\/\//i.test(h)) {
    try {
      const u = new URL(h);
      return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) ? { href: u.href, status: "http" } : { href: "", status: "unsafe" };
    } catch {
      return { href: "", status: "unsafe" };
    }
  }
  const mail = h.match(/^mailto:([^?]*)/i);
  if (mail) {
    let addr = mail[1];
    try {
      addr = decodeURIComponent(addr);
    } catch {
      /* keep as written */
    }
    return EMAIL.test(addr) ? { href: `mailto:${addr}`, status: "ok" } : { href: "", status: "unsafe" };
  }
  const tel = h.match(/^tel:(.*)$/i);
  if (tel) {
    const n = tel[1].replace(/%20/g, "").replace(/[^\d+]/g, "");
    return /^\+?\d{7,15}$/.test(n) ? { href: `tel:${n}`, status: "ok" } : { href: "", status: "unsafe" };
  }
  return { href: "", status: "unsafe" };
}

/** "Link kept" or "Needs https://" (or nothing safe at all). */
export const hrefStatus = (href: string): HrefStatus => {
  const c = cleanHref(href);
  return c.status === "ok" && c.href === href ? "ok" : c.status === "http" ? "http" : c.status === "ok" ? "ok" : "unsafe";
};

// ---------------------------------------------------------------- entities

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\xa0", ensp: " ", emsp: " ", thinsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", sbquo: "‚", bdquo: "„",
  ndash: "–", mdash: "—", bull: "•", middot: "·", hellip: "…", copy: "©", reg: "®", trade: "™",
  laquo: "«", raquo: "»", deg: "°", para: "¶", sect: "§", shy: "", zwj: "", zwnj: "",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return "";
      return String.fromCodePoint(n);
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

// --------------------------------------------------------------- tokenizer

type Tok = { k: "text"; v: string } | { k: "open"; name: string; attrs: Record<string, string>; self: boolean } | { k: "close"; name: string };

/** Elements whose content is never text for a signature (dropped with everything inside). */
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript", "template", "plaintext"]);
const SKIP = new Set(["head", "svg", "math", "object", "select", "video", "audio", "canvas", "frameset", "xml", "button", "map"]);
const VOID = new Set(["br", "img", "hr", "meta", "link", "input", "wbr", "col", "area", "base", "source", "track", "embed", "param", "image"]);
const BLOCK = new Set(["p", "div", "tr", "li", "h1", "h2", "h3", "h4", "h5", "h6", "table", "tbody", "thead", "tfoot", "td", "th", "ul", "ol", "blockquote", "section", "article", "header", "footer", "address", "pre", "dl", "dt", "dd", "center", "form", "fieldset", "figure", "figcaption", "nav", "main", "aside", "caption", "body", "html"]);

export function tokenize(html: string): Tok[] {
  const out: Tok[] = [];
  const s = html;
  const n = s.length;
  let i = 0;
  let text = "";
  const flush = () => {
    if (text) out.push({ k: "text", v: text });
    text = "";
  };
  while (i < n) {
    const c = s[i];
    if (c !== "<") {
      const j = s.indexOf("<", i);
      text += s.slice(i, j === -1 ? n : j);
      i = j === -1 ? n : j;
      continue;
    }
    if (s.startsWith("<!--", i)) {
      flush();
      const j = s.indexOf("-->", i + 4);
      i = j === -1 ? n : j + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", i)) {
      flush();
      const j = s.indexOf("]]>", i);
      i = j === -1 ? n : j + 3;
      continue;
    }
    const next = s[i + 1] ?? "";
    if (next === "!" || next === "?") {
      // <!DOCTYPE>, <?xml ?>, Outlook's <![if !supportLists]> and <![endif]>: the markers go, the content stays.
      flush();
      const j = s.indexOf(">", i);
      i = j === -1 ? n : j + 1;
      continue;
    }
    if (next === "/" && /[a-z]/i.test(s[i + 2] ?? "")) {
      flush();
      const m = /^<\/([a-z][a-z0-9:_-]*)[^>]*>?/i.exec(s.slice(i, i + 200));
      const name = (m?.[1] ?? "").toLowerCase();
      const j = s.indexOf(">", i);
      i = j === -1 ? n : j + 1;
      out.push({ k: "close", name });
      continue;
    }
    if (!/[a-z]/i.test(next)) {
      text += "<";
      i++;
      continue;
    }
    flush();
    // An opening tag: name, then attributes (quoted values may hold ">").
    let p = i + 1;
    while (p < n && /[a-z0-9:_-]/i.test(s[p])) p++;
    const name = s.slice(i + 1, p).toLowerCase();
    const attrs: Record<string, string> = {};
    let self = false;
    while (p < n) {
      while (p < n && /[\s/]/.test(s[p])) {
        if (s[p] === "/" && s[p + 1] === ">") self = true;
        p++;
      }
      if (p >= n || s[p] === ">") break;
      const a0 = p;
      while (p < n && !/[\s=>/]/.test(s[p])) p++;
      const an = s.slice(a0, p).toLowerCase();
      if (p === a0) {
        p++;
        continue;
      }
      while (p < n && /\s/.test(s[p])) p++;
      let val = "";
      if (s[p] === "=") {
        p++;
        while (p < n && /\s/.test(s[p])) p++;
        const q = s[p];
        if (q === '"' || q === "'") {
          const e = s.indexOf(q, p + 1);
          val = s.slice(p + 1, e === -1 ? n : e);
          p = e === -1 ? n : e + 1;
        } else {
          const v0 = p;
          while (p < n && !/[\s>]/.test(s[p])) p++;
          val = s.slice(v0, p);
        }
      }
      if (!(an in attrs)) attrs[an] = val;
    }
    i = p < n ? p + 1 : n;
    out.push({ k: "open", name, attrs, self });
    if (RAW.has(name) && !self) {
      // Skip to the matching close tag; nothing inside is markup or text for us.
      const re = new RegExp(`</${name}[\\s>/]`, "ig");
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) {
        i = n;
      } else {
        const j = s.indexOf(">", m.index);
        i = j === -1 ? n : j + 1;
      }
      out.push({ k: "close", name });
    }
  }
  flush();
  return out;
}

// ------------------------------------------------------------------ walker

export type ParseResult = { lines: SigLine[]; images: number; removedLinks: number };

type Frame = { name: string; bold?: boolean; href?: string | null; skip?: boolean };

const HIDDEN = /display\s*:\s*none|mso-hide\s*:\s*all|visibility\s*:\s*hidden/i;
const BOLD_ON = /font-weight\s*:\s*(bold|bolder|[6-9]00)\b/i;
const BOLD_OFF = /font-weight\s*:\s*(normal|lighter|[1-4]00)\b/i;

/** Joins neighbouring runs with the same look and link, and drops empty ones. */
export function mergeRuns(line: SigLine): SigLine {
  const out: SigLine = [];
  for (const raw of line) {
    if (!raw.t) continue;
    // D99.1: a link with no words (Outlook wraps a space or an icon in a link) isn't a link anyone can click: keep the space, drop the link.
    const r: SigRun = raw.href && !raw.t.replace(/[\s\u00a0]/g, "") ? { t: raw.t, ...(raw.b ? { b: true as const } : {}) } : raw;
    const last = out[out.length - 1];
    if (last && !!last.b === !!r.b && last.href === r.href) last.t += r.t;
    else out.push({ t: r.t, ...(r.href ? { href: r.href } : {}), ...(r.b ? { b: true as const } : {}) });
  }
  return out;
}

/** Trims a line's ends (spaces and no-break spaces); a whitespace-only line becomes []. */
export function trimLine(line: SigLine): SigLine {
  const l = mergeRuns(line.map((r) => ({ ...r })));
  while (l.length && !l[0].href && !l[0].t.replace(/^[\s\u00a0]+/, "")) l.shift();
  while (l.length && !l[l.length - 1].href && !l[l.length - 1].t.replace(/[\s\u00a0]+$/, "")) l.pop();
  if (l.length) {
    if (!l[0].href) l[0] = { ...l[0], t: l[0].t.replace(/^[\s\u00a0]+/, "") };
    const z = l.length - 1;
    if (!l[z].href) l[z] = { ...l[z], t: l[z].t.replace(/[\s\u00a0]+$/, "") };
  }
  const hasText = l.some((r) => r.t.replace(/[\s\u00a0]/g, ""));
  return hasText ? mergeRuns(l) : [];
}

/** Lines with at most one empty line between them and none at the ends. */
export function settleLines(lines: SigLine[]): SigLine[] {
  const out: SigLine[] = [];
  for (const raw of lines) {
    const l = trimLine(raw);
    if (!l.length && (!out.length || !out[out.length - 1].length)) continue;
    out.push(l);
  }
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

const URLISH = /(https?:\/\/[^\s<>"'\u00a0]+|www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s<>"'\u00a0]*|[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/gi;

/** Bare web addresses and email addresses in plain words become links. The words stay as written. */
export function linkifyRun(r: SigRun): SigRun[] {
  if (r.href) return [r];
  const out: SigRun[] = [];
  let at = 0;
  for (const m of r.t.matchAll(URLISH)) {
    let word = m[0];
    // A sentence's own punctuation isn't part of the address.
    const tail = word.match(/[.,;:!?)\]]+$/);
    if (tail) word = word.slice(0, -tail[0].length);
    const start = m.index ?? 0;
    const href = word.includes("@") && !/^https?:/i.test(word) ? cleanHref(`mailto:${word}`) : cleanHref(word);
    if (href.status === "unsafe" || !word) continue;
    if (start > at) out.push({ t: r.t.slice(at, start), ...(r.b ? { b: true as const } : {}) });
    out.push({ t: word, href: href.href, ...(r.b ? { b: true as const } : {}) });
    at = start + word.length;
  }
  if (at < r.t.length) out.push({ t: r.t.slice(at), ...(r.b ? { b: true as const } : {}) });
  return out.length ? out : [r];
}

export const linkifyLine = (l: SigLine): SigLine => mergeRuns(l.flatMap(linkifyRun));

/** Reads pasted HTML (Outlook, Gmail, Apple Mail) into signature lines. */
export function parseSignatureHtml(html: string): ParseResult {
  const toks = tokenize(String(html ?? "").slice(0, PASTE_MAX));
  const lines: SigLine[] = [];
  let cur: SigLine = [];
  const stack: Frame[] = [];
  let images = 0;
  let removedLinks = 0;
  const skipping = () => stack.some((f) => f.skip);
  const bold = () => {
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].bold !== undefined) return stack[k].bold!;
    return false;
  };
  const link = () => {
    for (const f of stack) if (f.href !== undefined) return f.href;
    return undefined;
  };
  // A block boundary ends a line only when the line has words (the spaces between tags aren't a line);
  // a <br> always does, so Gmail's <div><br></div> stays a blank line.
  const endLine = (force: boolean) => {
    if (force || cur.some((r) => r.t.trim() || r.href)) lines.push(cur);
    cur = [];
  };
  for (const tk of toks) {
    if (tk.k === "text") {
      if (skipping()) continue;
      const t = decodeEntities(tk.v).replace(/[\t\n\r\f ]+/g, " ").replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/g, "");
      if (!t) continue;
      const href = link();
      cur.push({ t, ...(href ? { href } : {}), ...(bold() ? { b: true as const } : {}) });
      continue;
    }
    if (tk.k === "open") {
      const { name, attrs } = tk;
      if (name === "img" || name === "image") {
        if (!skipping()) images++;
        continue;
      }
      if (name === "br") {
        if (!skipping()) endLine(true);
        continue;
      }
      if (BLOCK.has(name) && !skipping()) endLine(false);
      if (VOID.has(name) || tk.self) continue;
      const style = attrs.style ?? "";
      const f: Frame = { name };
      if (RAW.has(name) || SKIP.has(name) || HIDDEN.test(style) || "hidden" in attrs) f.skip = true;
      if (name === "b" || name === "strong" || /^h[1-6]$/.test(name) || name === "th") f.bold = true;
      if (BOLD_ON.test(style)) f.bold = true;
      else if (BOLD_OFF.test(style)) f.bold = false;
      if (name === "a" && link() === undefined) {
        const c = cleanHref(decodeEntities(attrs.href ?? ""));
        if (c.status === "unsafe") {
          if ((attrs.href ?? "").trim()) removedLinks++;
          f.href = null;
        } else f.href = c.href;
      }
      stack.push(f);
      continue;
    }
    // A close tag ends the nearest open element with that name (and anything left open inside it).
    const k = stack.map((f) => f.name).lastIndexOf(tk.name);
    if (k === -1) continue;
    const wasSkip = skipping();
    stack.length = k;
    if (BLOCK.has(tk.name) && !wasSkip) endLine(false);
  }
  endLine(false);
  const cleaned = settleLines(lines.map((l) => l.map((r) => (r.href === null ? { t: r.t, ...(r.b ? { b: true as const } : {}) } : r)))).map(linkifyLine);
  return { lines: cleaned.slice(0, SIG_MAX_LINES * 2), images, removedLinks };
}

/** Plain text (what a mail app puts on the clipboard without HTML, or an old D49 signature). */
export function parsePlainSignature(text: string): SigLine[] {
  const lines = String(text ?? "")
    .slice(0, PASTE_MAX)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => [{ t: l.replace(/\t/g, " ").replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/g, "") }] as SigLine);
  return settleLines(lines).map(linkifyLine);
}

/** Every link in reading order. */
export const linksOf = (lines: SigLine[]) => lines.flatMap((l) => l.filter((r) => r.href).map((r) => ({ t: r.t, href: r.href! })));

/** A line's words as one string. */
export const lineText = (l: SigLine) => l.map((r) => r.t).join("");
