/**
 * lib/nav-progress.ts — D119: whether a clicked link opens another page in this tab (pure, for NavProgress and its test).
 * Yes for the same site with a different path or ?options; no for #anchors on the same page, other sites, tel:/mailto:/sms:,
 * file downloads and /api/ addresses (they don't change the page).
 */
export function navTarget(href: string, current: string): boolean {
  let to: URL;
  let here: URL;
  try {
    to = new URL(href, current);
    here = new URL(current);
  } catch {
    return false;
  }
  if (to.origin !== here.origin || !/^https?:$/.test(to.protocol)) return false;
  if (to.pathname.startsWith("/api/") || /\.[a-z0-9]{2,5}$/i.test(to.pathname)) return false;
  return to.pathname !== here.pathname || to.search !== here.search;
}
