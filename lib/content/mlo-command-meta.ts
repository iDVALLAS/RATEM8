import type { Metadata } from "next";
import { CC_TAGLINE } from "@/lib/content/command-center";

/** The MLO Command Center tab and home-screen icon: the owner's black rounded-square artwork (2026-11-20). */
export const MLO_COMMAND_ICONS: Metadata["icons"] = {
  icon: [
    { url: "/brand/mlo-command-center-icon-32.png", sizes: "32x32", type: "image/png" },
    { url: "/brand/mlo-command-center-icon-48.png", sizes: "48x48", type: "image/png" },
    { url: "/brand/mlo-command-center-icon-192.png", sizes: "192x192", type: "image/png" },
  ],
  apple: [{ url: "/brand/mlo-command-center-icon-180.png", sizes: "180x180", type: "image/png" }],
};

/** D97: the name on a shared link's preview card. */
export const CC_SITE_NAME = "MLO Command Center";

/**
 * D97: the link preview (iMessage, Slack, email). A static 1200×630 card in
 * /brand/ (public in stealth and while the site is locked): the owner's lime
 * MLO Command Center logo, only scaled and placed on a Night card, with the
 * tagline under it. Not a route-made image, so no new path has to be opened.
 */
export const CC_OG_IMAGE = { url: "/brand/mlo-command-center-og.png", width: 1200, height: 630, alt: "MLO Command Center, powered by LoanM8" } as const;

/** D97: what a shared link to a Command Center page shows. `page` is "Sign in", "Sign up" or nothing (the rest of Command Center). */
export function ccShareMeta(page: "Sign in" | "Sign up" | null, path: string): Pick<Metadata, "openGraph" | "twitter"> {
  const title = page ? `${CC_SITE_NAME} · ${page}` : CC_SITE_NAME;
  return {
    openGraph: { title, description: CC_TAGLINE, url: path, siteName: CC_SITE_NAME, type: "website", locale: "en_US", images: [CC_OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description: CC_TAGLINE, images: [CC_OG_IMAGE.url] },
  };
}
