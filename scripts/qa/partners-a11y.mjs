// D114 accessibility audit for Agent M8 (the partner portal, D107–D112) and the loan officer's side of it (Agent M8,
// partnership health, letters, co-marketing, buyers sent, market notes) and Agent Finder (D106, D113). Needs Playwright
// available to Node and a local server on http://localhost:3100 (QA_BASE for another) started with:
//   PP_DEV_LOGIN=1 CC_DEV_LOGIN=1 CC_LINK_SECRET=qa-secret MLO_OWNER_EMAIL=owner@example.com NEXT_PUBLIC_STEALTH_MODE=false PORT=3100 npm start
// It seeds one agent through the real paths (/api/partner/dev-login: two shared deals and one not shared, a letter request,
// an open house plan sent to agree, this month's market note, a buyer sent, partnership health facts) and audits, at 390px
// and 1280px in Night, Dim and Paper:
//   - as the agent (the portal cookie only): Home, Deals, a deal's messages, Closings, Ask M8, Send a buyer, Letters (a
//     deal's request form), Co-marketing and the plan to agree, Learn and a lesson, More, Suggest an agent, Terms;
//   - signed out: the portal's sign-in page;
//   - as the loan officer: Agent M8 (with partnership health), the agent's page, the letter, the plan, the buyer, Market
//     notes, Agent Finder and an agent there;
// the same checks as leads-a11y.mjs (scripts/qa/a11y-audit.mjs): every control named, 44px targets (links inside a
// sentence exempt), 4.5:1 text contrast (disabled controls exempt), nothing wider than the screen; on the portal its
// tabs are audited too. Then, by keyboard only (Tab, Shift+Tab, Enter): on the portal's Home every Tab stop shows
// a focus ring and the tabs are reachable, Enter on Deals opens Deals; on Send a buyer the form is walked field by field
// (each named, ring shown) to its button; on the loan officer's Agent M8 page Tab reaches the partnership health section's
// links with a ring, and Enter on an agent's name opens their page. Exits 1 on any problem. Env: QA_CHROME = a Chromium
// binary (optional), QA_OUT = a folder for screenshots, QA_JSON = a file for the numbers.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { audit } from './a11y-audit.mjs';

const B = process.env.QA_BASE || 'http://localhost:3100';
const OUT = process.env.QA_OUT || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const THEMES = ['night', 'dim', 'paper'];
const WIDTHS = [390, 1280];
const AGENT = 'a11y-agent@example.com';
// The portal's own parts: the page and its tabs. The bar's theme toggle is the site-wide ThemeToggle (Command Center's
// audits leave the bar out too); its small dots are listed in PATCHLOG D114 as a known issue for both.
const PORTAL_SCOPE = 'main, [role=dialog], .pp-nav, .pp-tabs';

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined });
  const problems = [];
  const numbers = [];
  let where = 'start';
  const watch = (page) => {
    page.on('pageerror', (e) => problems.push(`[${where}] pageerror: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 500) problems.push(`[${where}] HTTP ${r.status()} ${r.url()}`); });
  };
  const step = async (name, fn) => { where = name; try { await fn(); } catch (e) { problems.push(`[${name}] FAILED: ${e.message.split('\n')[0]}`); } };

  // Three browsers: the agent (portal cookie), the loan officer (Command Center cookie), and nobody.
  const agentCtx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const loCtx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const anonCtx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const ag = await agentCtx.newPage();
  const lo = await loCtx.newPage();
  const anon = await anonCtx.newPage();
  for (const p of [ag, lo, anon]) watch(p);

  const links = async (page, url, re) => { await page.goto(B + url); return [...new Set((await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).filter((h) => re.test(h ?? '')).map((h) => h.replace(/#.*$/, '')))]; };
  const agentPages = [];
  const loPages = [];
  await step('setup: an agent and their loan officer', async () => {
    const r = await ag.goto(B + `/api/partner/dev-login?email=${AGENT}&lo=owner@example.com&deal=1&letter=1&marketing=1&note=1&health=1&buyer=1`);
    if (!r || r.status() >= 400 || !new URL(ag.url()).pathname.startsWith('/partner')) throw new Error('start the server with PP_DEV_LOGIN=1');
    await lo.goto(B + '/api/cc/dev-login?email=owner@example.com');
    if (!new URL(lo.url()).pathname.startsWith('/mlo')) throw new Error('start the server with CC_DEV_LOGIN=1');
    const deal = (await links(ag, '/partner/deals', /^\/partner\/messages\?d=/))[0];
    const plan = (await links(ag, '/partner/marketing', /^\/partner\/marketing\/[^/?#]+/))[0];
    agentPages.push(['portal home', '/partner'], ['portal deals', '/partner/deals'], ['portal closings', '/partner/closings'], ['portal ask m8', '/partner/m8'], ['portal send', '/partner/send'], ['portal marketing', '/partner/marketing'], ['portal learn', '/partner/learn'], ['portal lesson', '/partner/learn/pre-approval'], ['portal more', '/partner/more'], ['portal suggest', '/partner/invite'], ['portal terms', '/partner/terms']);
    if (deal) agentPages.push(['portal deal messages', deal], ['portal letter request', deal.replace('/partner/messages', '/partner/letter')]);
    else problems.push('[setup] no shared deal on Deals');
    if (plan) agentPages.push(['portal plan', plan]);
    else problems.push('[setup] no plan to agree on Co-marketing');
    // The loan officer's pages: find this agent's own page and what hangs off it.
    const mine = (await links(lo, '/mlo/partners', /^\/mlo\/partners\/pp_[^/?#]+$/));
    let partner = null;
    // The dev login names the agent from their email's letters ("a11y-agent" → "Ayagent Example").
    const first = AGENT.split('@')[0].replace(/[^a-z]/gi, '');
    const name = first.charAt(0).toUpperCase() + first.slice(1);
    for (const h of mine) { await lo.goto(B + h); if ((await lo.locator('h1').innerText()).includes(name)) { partner = h; break; } }
    if (!partner) throw new Error('the agent is not on Agent M8');
    loPages.push(['lo agent m8', '/mlo/partners'], ['lo partner', partner], ['lo market notes', '/mlo/partners/notes'], ['lo finder', '/mlo/finder']);
    const inner = await links(lo, partner, /^\/mlo\/partners\/(letters|marketing|buyers)\/[^/?#]+$/);
    for (const kind of ['letters', 'marketing', 'buyers']) { const h = inner.find((x) => x.startsWith(`/mlo/partners/${kind}/`)); if (h) loPages.push([`lo ${kind}`, h]); else problems.push(`[setup] no ${kind} link on the agent's page`); }
    const fa = (await links(lo, '/mlo/finder', /^\/mlo\/finder\/fa_[^/?#]+$/))[0];
    if (fa) loPages.push(['lo finder agent', fa]);
  });

  const settle = (page) => page.waitForFunction(() => [...document.querySelectorAll('[role=dialog]')].every((d) => d.getAnimations({ subtree: true }).every((x) => x.playState !== 'running')), null, { timeout: 5000 }).catch(() => {});
  const check = async (page, name, theme, w, scope) => {
    await settle(page);
    const r = await page.evaluate(audit, scope);
    for (const p of r.problems) problems.push(`[${name} @${w} ${theme}] ${p}`);
    numbers.push({ page: name, theme, width: w, ...r.stats, problems: r.problems.length });
    if (OUT) await page.screenshot({ path: path.join(OUT, `${name.replace(/\W+/g, '-')}-${w}-${theme}.png`), fullPage: true });
  };
  const sweep = async (page, list, scope) => {
    for (const [name, url] of list) for (const theme of THEMES) for (const w of WIDTHS) {
      where = `${name} @${w} ${theme}`;
      try {
        await page.evaluate((t) => { try { localStorage.setItem('loanm8.theme', t); } catch {} }, theme).catch(() => {});
        await page.setViewportSize({ width: w, height: w < 640 ? 844 : 900 });
        const r = await page.goto(B + url);
        if (!r || r.status() >= 400) { problems.push(`[${where}] HTTP ${r && r.status()}`); continue; }
        if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme) problems.push(`[${where}] theme did not apply`);
        await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => { d.open = true; }));
        await check(page, name, theme, w, scope);
      } catch (e) { problems.push(`[${where}] FAILED: ${e.message.split('\n')[0]}`); }
    }
  };
  await sweep(ag, agentPages, PORTAL_SCOPE);
  await sweep(anon, [['portal sign-in', '/partner/sign-in']], PORTAL_SCOPE);
  await sweep(lo, loPages, 'main, [role=dialog]');

  // ---- keyboard ----
  const active = (page) => page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const name = (a.getAttribute('aria-label') || (a.labels && a.labels[0]?.textContent) || a.innerText || a.value || '').trim().replace(/\s+/g, ' ').slice(0, 60); return { tag: a.tagName, href: a.getAttribute('href'), name, inMain: !!a.closest('main'), inTabs: !!a.closest('.pp-nav, .pp-tabs'), ring: [a, ...a.querySelectorAll('*')].some((el) => { const s = getComputedStyle(el); return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none'); }) }; });
  const fromTop = async (page) => { await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {}); };
  // Tab until `test` matches (or `max` presses), checking the ring on every stop; returns every stop seen.
  const walk = async (page, test, max = 200) => {
    const stops = [];
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      const a = await active(page);
      if (!a) continue;
      stops.push(a);
      if (!a.ring) problems.push(`[${where}] no focus ring on ${a.tag} "${a.name}"`);
      if (!a.name && a.tag !== 'MAIN') problems.push(`[${where}] focused ${a.tag} has no name`);
      if (test && test(a)) return { found: a, stops };
    }
    if (test) throw new Error('could not reach it with Tab');
    return { found: null, stops };
  };
  for (const w of WIDTHS) {
    await step(`keyboard: portal home @${w}`, async () => {
      await ag.setViewportSize({ width: w, height: w < 640 ? 844 : 900 });
      await ag.goto(B + '/partner');
      await fromTop(ag);
      const { found, stops } = await walk(ag, (a) => a.inTabs && a.href === '/partner/deals');
      console.log(`portal home @${w}: Deals reached in ${stops.length} Tabs (${stops.filter((s) => s.inMain).length} in the page)`);
      await ag.keyboard.press('Enter');
      await ag.waitForURL(/\/partner\/deals/);
      if (!found) problems.push(`[${where}] no Deals tab`);
    });
    await step(`keyboard: send a buyer @${w}`, async () => {
      await ag.setViewportSize({ width: w, height: w < 640 ? 844 : 900 });
      await ag.goto(B + '/partner/send');
      await fromTop(ag);
      const { stops } = await walk(ag, (a) => a.inMain && a.tag === 'BUTTON');
      const fields = stops.filter((s) => s.inMain && ['INPUT', 'SELECT', 'TEXTAREA'].includes(s.tag));
      if (fields.length < 4) problems.push(`[${where}] only ${fields.length} fields reached before the button`);
      console.log(`send a buyer @${w}: ${fields.length} fields, each named and ringed, then "${stops.at(-1)?.name}"`);
    });
    await step(`keyboard: lo partnership health @${w}`, async () => {
      await lo.setViewportSize({ width: w, height: w < 640 ? 844 : 900 });
      await lo.goto(B + '/mlo/partners');
      await fromTop(lo);
      const inHealth = (a) => a.inMain && a.tag === 'A' && /^\/mlo\/partners\/pp_/.test(a.href ?? '');
      const r = await lo.evaluate(() => !!document.getElementById('health'));
      if (!r) throw new Error('no #health section');
      // Start just before the section, so the walk is about the section, not the whole menu bar.
      await lo.evaluate(() => { const h = document.getElementById('health'); const t = document.createElement('span'); t.tabIndex = -1; t.id = 'qa-start'; h.prepend(t); t.focus(); });
      const { found, stops } = await walk(lo, inHealth, 120);
      console.log(`lo health @${w}: reached "${found.name}" in ${stops.length} Tabs`);
      await lo.keyboard.press('Enter');
      await lo.waitForURL(/\/mlo\/partners\/pp_/);
    });
  }

  if (process.env.QA_JSON) fs.writeFileSync(process.env.QA_JSON, JSON.stringify(numbers, null, 2));
  const by = (k) => numbers.reduce((m, n) => (n[k] !== null && n[k] < m ? n[k] : m), Infinity);
  console.log(`\naudited ${numbers.length} page views: ${numbers.reduce((n, x) => n + x.controls, 0)} controls named, ${numbers.reduce((n, x) => n + x.targets, 0)} tap targets measured (${numbers.reduce((n, x) => n + x.inlineLinks, 0)} links inside sentences exempt), ${numbers.reduce((n, x) => n + x.texts, 0)} texts for contrast (lowest ${by('minContrast').toFixed(2)}:1; disabled controls' lowest ${Number.isFinite(by('disabledMin')) ? by('disabledMin').toFixed(2) : '—'}:1, exempt)`);
  for (const t of THEMES) console.log(`  ${t}: lowest text contrast ${numbers.filter((n) => n.theme === t).reduce((m, n) => (n.minContrast !== null && n.minContrast < m ? n.minContrast : m), Infinity).toFixed(2)}:1`);
  console.log('\nPROBLEMS:', problems.length ? '\n' + [...new Set(problems)].join('\n') : 'none');
  await b.close();
  process.exit(problems.length ? 1 : 0);
})();
