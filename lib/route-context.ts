import { headers } from "next/headers";
import { CONFIG, withMloLinks } from "./config";
import { ensureLinksSoon } from "./registry/link-store";
import { NO_MLO, type MloContextValue } from "./mlo-match";
import { decodeRoute, ROUTE_HEADER } from "./routing";

/**
 * lib/route-context.ts — the per-request MloContext value (v15, Patch B),
 * read from the header middleware.ts sets. Server-only.
 *
 * With MLO_ROUTING off this returns NO_MLO without touching headers(), so
 * pages keep rendering statically. With it on, every page renders per
 * request so a page never shows one visitor's match to another.
 */
export async function routeContext(): Promise<MloContextValue> {
  if (!CONFIG.pricing.mloRouting) return NO_MLO;
  const h = await headers();
  return withSavedLinks(decodeRoute(h.get(ROUTE_HEADER)));
}

/**
 * D100: the matched loan officer's own booking link, application link and phone, as they set them in Command
 * Center (lib/registry/links.ts). These pages already render per request (routing on), so a change shows within a
 * minute without a rebuild. Waits at most a moment for the saved links; a slow or missing database leaves the
 * values from lib/config.ts.
 */
export async function withSavedLinks(v: MloContextValue): Promise<MloContextValue> {
  if (!v.mlo && !v.candidates?.length) return v;
  await ensureLinksSoon().catch(() => undefined);
  return { ...v, mlo: v.mlo ? withMloLinks(v.mlo) : v.mlo, ...(v.candidates ? { candidates: v.candidates.map(withMloLinks) } : {}) };
}
