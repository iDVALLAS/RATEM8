import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { metadata as signIn } from "@/app/sign-in/layout";
import { metadata as signUp } from "@/app/sign-up/layout";
import { metadata as mlo } from "@/app/mlo/layout";
import { CONFIG } from "@/lib/config";
import { CC_TAGLINE } from "@/lib/content/command-center";
import { CC_OG_IMAGE } from "@/lib/content/mlo-command-meta";
import { isStealthPublic } from "@/lib/public-paths";
import { openWhileLocked } from "@/lib/site-lock";

type Og = { title?: string; description?: string; siteName?: string; images?: { url: string; width: number; height: number }[] };
type Tw = { card?: string; title?: string; description?: string; images?: string[] };

/** D97: a shared Command Center link shows MLO Command Center, not LoanM8's consumer card. */
describe("Command Center link previews (D97)", () => {
  const cases = [
    ["/sign-in", signIn, "MLO Command Center · Sign in"],
    ["/sign-up", signUp, "MLO Command Center · Sign up"],
    ["/mlo", mlo, "MLO Command Center"],
  ] as const;
  for (const [path, m, title] of cases) {
    it(`${path} has its own Open Graph and Twitter card`, () => {
      const og = m.openGraph as Og;
      const tw = m.twitter as Tw;
      expect(og.title).toBe(title);
      expect(og.description).toBe(CC_TAGLINE);
      expect(og.siteName).toBe("MLO Command Center");
      expect(og.images?.[0]).toMatchObject({ url: CC_OG_IMAGE.url, width: 1200, height: 630 });
      expect(tw).toMatchObject({ card: "summary_large_image", title, description: CC_TAGLINE, images: [CC_OG_IMAGE.url] });
      // The tab title template and the icons stay.
      expect(m.title).toMatchObject({ template: "%s — MLO Command Center" });
      expect(m.icons).toBeTruthy();
    });
  }

  it("the description is the Command Center pitch, not the consumer tagline", () => {
    expect(CC_TAGLINE).toBe("Quit renting your CRM and start owning it.");
    for (const m of [signIn, signUp, mlo]) {
      expect(JSON.stringify(m.openGraph)).not.toContain(CONFIG.tagline);
      expect((m.openGraph as Og).siteName).not.toBe(CONFIG.brandName);
    }
  });

  it("the image is a real 1200×630 PNG in /brand/, which preview bots can read in stealth and while locked", () => {
    const buf = fs.readFileSync(new URL(`../../public${CC_OG_IMAGE.url}`, import.meta.url));
    expect(buf.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);
    for (const p of [CC_OG_IMAGE.url, "/sign-in", "/sign-up"]) {
      expect(isStealthPublic(p), p).toBe(true);
      expect(openWhileLocked(p), p).toBe(true);
    }
    // Command Center pages themselves stay out of the stealth list (they need a sign-in).
    expect(isStealthPublic("/mlo")).toBe(false);
  });
});
