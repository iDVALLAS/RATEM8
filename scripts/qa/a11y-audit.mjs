// The page-side accessibility audit shared by leads-a11y.mjs (D87) and partners-a11y.mjs (D114).
// page.evaluate(audit) sends the function's text to the page, so it must stay self-contained.
// Runs in the page: names, targets, contrast and overflow for `main` and any open dialog (or the parts `scope` names:
// D114 adds the portal's bar and tabs).
export function audit(scope = 'main, [role=dialog]') {
  const problems = [];
  const stats = { controls: 0, targets: 0, inlineLinks: 0, texts: 0, minContrast: Infinity, minAt: '', disabledMin: Infinity, disabledTexts: 0, gradientTexts: 0 };
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = css;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, bottom) => { const a = top[3]; return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden], details:not([open]) > :not(summary)'); };
  const label = (el) => { const t = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40); return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${t ? ` "${t}"` : ''}`; };
  // The backgrounds behind an element, as the candidate colors it may sit on (the worst gradient stop counts).
  const backs = (el) => {
    const layers = [];
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      const img = s.backgroundImage && s.backgroundImage !== 'none' ? (s.backgroundImage.match(/(rgba?|color|oklch|oklab|hsla?|lab|lch)\([^()]*(\([^()]*\)[^()]*)*\)/g) || []) : [];
      const bg = rgba(s.backgroundColor);
      layers.push({ bg, stops: img.map(rgba) });
      if (bg[3] >= 1 && !img.length) break;
    }
    let bases = [[255, 255, 255, 1]];
    let gradient = false;
    for (const l of layers.reverse()) {
      if (l.bg[3] > 0) bases = bases.map((b) => over(l.bg, b));
      if (l.stops.length) { gradient = true; bases = bases.flatMap((b) => l.stops.map((s) => over(s, b))); }
    }
    return { bases, gradient };
  };
  const opacity = (el) => { let o = 1; for (let p = el; p; p = p.parentElement) o *= parseFloat(getComputedStyle(p).opacity || '1'); return o; };
  const scopes = [...document.querySelectorAll(scope)].filter(visible);
  const inScope = (el) => scopes.some((s) => s.contains(el));
  const all = scopes.flatMap((s) => [...s.querySelectorAll('*')]);

  // Names and tap targets.
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby');
    if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
    if (el.labels && el.labels.length) return [...el.labels].map((l) => l.textContent).join(' ').trim();
    if (el.tagName === 'INPUT' && ['submit', 'button'].includes(el.type)) return el.value.trim();
    if (el.getAttribute('title')) return el.getAttribute('title').trim();
    return (el.innerText || el.textContent || '').trim();
  };
  const CONTROLS = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])';
  for (const el of new Set(all.filter((x) => x.matches(CONTROLS)))) {
    if (!visible(el) || el.closest('.sr-only, [aria-hidden=true]')) continue;
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) continue; // the label is the target
    stats.controls++;
    if (!nameOf(el)) problems.push(`no name: ${label(el)} (${el.outerHTML.slice(0, 80)})`);
    const r = el.getBoundingClientRect();
    // A link inside a sentence (a paragraph or list item with at least a short sentence of its own words around it)
    // is exempt from the size rule (WCAG 2.5.5's inline exception). A name in a table row or a link on its own isn't.
    if (el.tagName === 'A' && !el.matches('.mlo-btn, .cc-row__go, [role=button]') && getComputedStyle(el).display === 'inline') {
      const block = el.closest('p, li, dd');
      const words = block ? [...block.childNodes].filter((n) => n.nodeType === 3 || (n.nodeType === 1 && !n.matches('a, button'))).map((n) => n.textContent).join(' ').replace(/[\s·|]+/g, ' ').trim() : '';
      if (words.length >= 25) { stats.inlineLinks++; continue; }
    }
    stats.targets++;
    if (r.height < 43.5 || r.width < 43.5) problems.push(`small target ${Math.round(r.width)}×${Math.round(r.height)}: ${label(el)}`);
  }

  // Contrast of every visible piece of text.
  for (const el of all) {
    if (!visible(el) || el.closest('.sr-only, [aria-hidden=true], svg')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const s = getComputedStyle(el);
    if (parseFloat(s.fontSize) === 0 || s.color === 'transparent' || s.webkitTextFillColor === 'rgba(0, 0, 0, 0)') continue;
    const fg = rgba(s.color);
    const alpha = fg[3] * opacity(el);
    const { bases, gradient } = backs(el);
    const worst = Math.min(...bases.map((b) => ratio(over([fg[0], fg[1], fg[2], alpha], b), b)));
    const disabled = !!el.closest('button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled=true]');
    const text = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 50);
    if (disabled) { stats.disabledTexts++; stats.disabledMin = Math.min(stats.disabledMin, worst); continue; }
    stats.texts++;
    if (gradient) stats.gradientTexts++;
    if (worst < stats.minContrast) { stats.minContrast = worst; stats.minAt = text; }
    if (worst < 4.5) problems.push(`contrast ${worst.toFixed(2)}:1 "${text}" (${s.color} at ${s.fontSize})`);
  }

  // Nothing wider than the screen.
  const vw = document.documentElement.clientWidth;
  const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (sw > vw + 1) problems.push(`wider than the screen: ${sw} > ${vw}`);
  stats.minContrast = Number.isFinite(stats.minContrast) ? Math.round(stats.minContrast * 100) / 100 : null;
  stats.disabledMin = Number.isFinite(stats.disabledMin) ? Math.round(stats.disabledMin * 100) / 100 : null;
  return { problems: problems.filter((p, i, a) => a.indexOf(p) === i), stats, inScope: inScope(document.body) };
}
