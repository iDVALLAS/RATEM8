import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { checklist } from "@/lib/setup/checklist";
import { firstDay, liveStatus } from "@/lib/pilot/service";
import { NOT_ON_YET } from "@/lib/content/cc-pages";
import { LIVE_FIX, NOT_ON_WHAT, STATUS_FIX } from "@/lib/content/status-fixes";
import NotOnYet, { TechSteps } from "./NotOnYet";
import LinkRow from "./welcome/LinkRow";

/**
 * D100, the owner's rule: "if it says booking link not set and this goes for everything site wide - right from where
 * it's mentioned it should allow me to remedy". Every "not set" / "not on" status in Command Center has its fix right
 * beside it: an inline edit, a link to the exact place (with its #anchor), or, when only the owner can turn it on,
 * the owner's Technical steps (with Copy the steps) and "Ask the owner to turn this on" for everyone else.
 */
const ROOT = process.cwd();
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/^\s*\/\/.*$/gm, "");

/** A status that says something isn't set up or on. */
const STATUS = /not set yet|not on yet|isn'?t (set|turned on|connected|linked)|aren'?t turned on|not connected yet|"Not set"|"Not yet"/i;
/** What counts as its fix, within a few lines. */
const FIXED = /href="\/mlo|href=\{`\/mlo|href="#|href=\{(STATUS_FIX|fix)\.|<Link\b[^>]*href=|AskOwnerButton|<TechSteps|<NotOnYet|<LinkRow|<LiveFix|<CopySteps/;
/** Statuses that aren't a setup state (each with why). */
const NOT_A_SETUP: [string, RegExp, string][] = [
  ["app/mlo/agents/page.tsx", /"not yet"\)/, "the last time a team member ran"],
  ["app/mlo/email/page.tsx", /"not yet"\)/, "when the mailbox last sent"],
  ["app/mlo/academy/page.tsx", /"Not yet"/, "a trainee's conversations this week"],
];

describe("D100 every not-set status has its fix right where it's mentioned", () => {
  it("on every Command Center page", () => {
    const bad: string[] = [];
    for (const f of walk(join(ROOT, "app", "mlo"))) {
      const rel = relative(ROOT, f).split("\\").join("/");
      const lines = strip(readFileSync(f, "utf8")).split("\n");
      // Lines inside the owner's Technical steps are the fix themselves.
      let inSteps = 0;
      const steps = lines.map((l) => {
        if (/<TechSteps\b/.test(l)) inSteps++;
        const inside = inSteps > 0;
        if (/<\/TechSteps>/.test(l)) inSteps = Math.max(0, inSteps - 1);
        return inside;
      });
      lines.forEach((line, i) => {
        if (!STATUS.test(line) || steps[i]) return;
        if (NOT_A_SETUP.some(([file, re]) => file === rel && re.test(line))) return;
        const near = lines.slice(Math.max(0, i - 6), i + 11).join("\n");
        if (!FIXED.test(near)) bad.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(bad).toEqual([]);
  });

  it("the not-on-yet cards: the setup assistant for all, the owner's steps with Copy, an ask to the owner for others", () => {
    for (const k of Object.keys(NOT_ON_YET)) expect(NOT_ON_WHAT[k], k).toBeTruthy();
    const lo = renderToStaticMarkup(createElement(NotOnYet, { what: "videos", icon: "video", owner: false }, createElement("p", null, "steps")));
    expect(lo).toContain("/mlo/setup-help?topic=videos");
    expect(lo).toContain("Ask the owner to turn this on");
    expect(lo).not.toContain("steps</p>");
    const own = renderToStaticMarkup(createElement(NotOnYet, { what: "videos", icon: "video", owner: true }, createElement("p", null, "steps")));
    expect(own).toContain("steps</p>");
    expect(own).toContain("Copy the steps");
    expect(own).not.toContain("Ask the owner");
    expect(renderToStaticMarkup(createElement(TechSteps as (p: { owner: boolean; children?: ReactNode }) => ReactNode, { owner: false }, "x"))).toBe("");
  });

  it("an unset booking link shows Not set yet with Add your booking link opening the box right there", () => {
    const html = renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement(LinkRow, { field: "calendly", value: "", saved: false, canEdit: true }))));
    expect(html).toContain("Not set yet");
    expect(html).toContain('data-open-on="booking-link"');
    expect(html).toContain("Add your booking link");
    expect(html).toMatch(/<input[^>]+name="value"/);
    const set = renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement(LinkRow, { field: "calendly", value: "https://calendly.com/x", saved: true, canEdit: true }))));
    expect(set).toContain(">Edit<");
    expect(set).toContain('href="https://calendly.com/x"');
    // An assistant sees the value, not the box.
    const ro = renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement(LinkRow, { field: "calendly", value: "", saved: false, canEdit: false }))));
    expect(ro).not.toContain("<form");
  });

  it("What works right now: each off line has a link, or the owner's steps and an ask", () => {
    const u: User = { id: "u1", email: "lo@example.com", name: "L O", role: "lo", mloId: "mlo-002", status: "active", createdAt: "", createdBy: "" };
    for (const x of liveStatus(u)) {
      const fix = LIVE_FIX[x.key];
      expect(fix, x.key).toBeTruthy();
      expect(!!fix.href || !!fix.ownerSteps?.length, x.key).toBe(true);
      expect(fix.ownerSteps?.join(" ") ?? "", x.key).not.toMatch(/Vercel|X-CC-Key/);
    }
    expect(LIVE_FIX.texting.href).toBe("/mlo/text-setup");
  });

  describe("the setup checklist and first-day steps", () => {
    let accounts: MemoryAccountStore;
    beforeEach(() => {
      accounts = new MemoryAccountStore();
      setAccountStoreForTests(accounts);
      delete process.env.DATABASE_URL;
      delete process.env.POSTGRES_URL;
    });
    it("every step that isn't done links to where it's done, with the exact #anchor for your links", async () => {
      for (const role of ["owner", "lo"] as const) {
        const u: User = { id: `u_${role}`, email: `${role}@example.com`, name: "Pat", role, mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
        const items = await checklist(u);
        for (const i of items) expect(i.href, `${role}: ${i.id}`).toMatch(/^\/mlo/);
        expect(items.find((i) => i.id === "booking")?.href).toBe("/mlo/welcome#booking-link");
        expect(items.find((i) => i.id === "portal")?.href).toBe("/mlo/welcome#application-link");
        expect(items.find((i) => i.id === "texting")?.href).toBe(role === "owner" ? "/mlo/texting" : "/mlo/text-setup");
        const fd = await firstDay(u, items);
        for (const s of fd.steps) expect(s.href, s.id).toMatch(/^\/mlo/);
      }
    });
  });

  it("the campaign and launch fixes point at the exact boxes", () => {
    expect(STATUS_FIX.campaignField.bookingLink.href).toBe("/mlo/welcome#booking-link");
    expect(STATUS_FIX.campaignField.myPhone.href).toBe("/mlo/welcome#phone");
    expect(STATUS_FIX.launchLinks.href).toBe("/mlo/welcome#details");
    const row = readFileSync(join(ROOT, "app/mlo/welcome/LinkRow.tsx"), "utf8");
    for (const id of ["booking-link", "application-link", "phone"]) expect(row).toContain(`"${id}"`);
  });
});
