import { describe, expect, it } from "vitest";
import { navTarget } from "./nav-progress";

const HERE = "https://loanm8.com/mlo/settings?x=1#top";

describe("navTarget (D119)", () => {
  it("counts another page or new ?options on this site", () => {
    expect(navTarget("/mlo", HERE)).toBe(true);
    expect(navTarget("https://loanm8.com/mlo/contacts?tag=Agent", HERE)).toBe(true);
    expect(navTarget("/mlo/settings?x=2", HERE)).toBe(true);
  });
  it("leaves alone #anchors, the same page, other sites, phone links, files and /api/", () => {
    expect(navTarget("#notify", HERE)).toBe(false);
    expect(navTarget("/mlo/settings?x=1#other", HERE)).toBe(false);
    expect(navTarget("https://thanks.io/", HERE)).toBe(false);
    expect(navTarget("tel:+15555550100", HERE)).toBe(false);
    expect(navTarget("mailto:a@example.com", HERE)).toBe(false);
    expect(navTarget("/api/cc/forms/abc", HERE)).toBe(false);
    expect(navTarget("/sig/abc.jpg", HERE)).toBe(false);
  });
});
