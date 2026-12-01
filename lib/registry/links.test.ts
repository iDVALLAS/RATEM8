import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAccountStore, setAccountStoreForTests, type User } from "@/lib/accounts/store";
import { ALL_MLOS, CONFIG, ccAllMlos, mloById, resetExtraMlosForTests, resetMloLinkOverridesForTests } from "@/lib/config";
import { myValues } from "@/lib/templates/service";
import { withSavedLinks } from "@/lib/route-context";
import type { MloContextValue } from "@/lib/mlo-match";
import { newMemorySignUpStore, setSignUpStoreForTests } from "./store";
import { resetRegistryForTests } from "./cache";
import { canEditLinks, ensureLinks, linkStore, myLinks, newMemoryLinkStore, resetLinksForTests, setLinkStoreForTests, updateMyLinks } from "./links";

/**
 * D100: every loan officer sets their own booking link, application link and phone in Command Center, the owner
 * (whose record comes from config) included. The saved value wins over the build-time one; a blank goes back to it.
 */
const T0 = Date.parse("2026-12-01T18:00:00Z");
const owner: User = { id: "u_owner", email: "owner@example.com", name: "Pat Owner", role: "owner", mloId: "mlo-001", status: "active", createdAt: "", createdBy: "" };
const teamLo: User = { id: "u_teamLo", email: "teamLo@example.com", name: "Ry Team", role: "lo", mloId: "mlo-002", status: "active", createdAt: "", createdBy: "" };
const helper: User = { id: "u_help", email: "help@example.com", name: "Al Assist", role: "assistant", mloId: "mlo-001", assistsUserId: "u_owner", status: "active", createdAt: "", createdBy: "" };
const staff: User = { id: "u_staff", email: "staff@example.com", name: "No Record", role: "lo", mloId: null, status: "active", createdAt: "", createdBy: "" };

let accounts: MemoryAccountStore;
beforeEach(async () => {
  accounts = new MemoryAccountStore();
  setAccountStoreForTests(accounts);
  setSignUpStoreForTests(newMemorySignUpStore());
  setLinkStoreForTests(newMemoryLinkStore());
  resetLinksForTests();
  resetRegistryForTests();
  resetExtraMlosForTests();
  resetMloLinkOverridesForTests();
  for (const u of [owner, teamLo, helper, staff]) await accounts.putUser(u);
});
afterEach(() => {
  setAccountStoreForTests(null);
  setSignUpStoreForTests(null);
  setLinkStoreForTests(null);
  resetMloLinkOverridesForTests();
  vi.unstubAllEnvs();
});

describe("D100 a loan officer's own links", () => {
  it("lets the owner (a config record) set a booking link, which wins over the build-time value everywhere", async () => {
    const built = CONFIG.principalMlo.calendly;
    expect(mloById("mlo-001")?.calendly).toBe(built);
    const r = await updateMyLinks(owner, { calendly: "https://calendly.com/owner-test" }, T0);
    expect(r).toEqual({ ok: true, changed: ["calendly"] });
    // Command Center's reads: the record, every record, templates and campaigns.
    expect(mloById("mlo-001")?.calendly).toBe("https://calendly.com/owner-test");
    expect(ccAllMlos().find((m) => m.id === "mlo-001")?.calendly).toBe("https://calendly.com/owner-test");
    expect(myValues(owner).bookingLink).toBe("https://calendly.com/owner-test");
    // The application link and phone kept their build-time values.
    expect(mloById("mlo-001")?.applicationUrl).toBe(CONFIG.principalMlo.applicationUrl);
    expect(mloById("mlo-001")?.phone).toBe(CONFIG.principalMlo.phone);
    // The public site's static list is never changed in place.
    expect(ALL_MLOS[0].calendly).toBe(built);
    const view = await myLinks(owner);
    expect(view).toMatchObject({ calendly: "https://calendly.com/owner-test", saved: { calendly: true, applicationUrl: false, phone: false }, canEdit: true });
  });

  it("a blank goes back to the default; the other fields are untouched", async () => {
    await updateMyLinks(owner, { calendly: "https://calendly.com/a", applicationUrl: "https://portal.example/apply", phone: "(206) 555-0142" }, T0);
    expect(mloById("mlo-001")).toMatchObject({ calendly: "https://calendly.com/a", applicationUrl: "https://portal.example/apply", phone: "206-555-0142" });
    const r = await updateMyLinks(owner, { calendly: "" }, T0);
    expect(r).toEqual({ ok: true, changed: ["calendly"] });
    expect(mloById("mlo-001")).toMatchObject({ calendly: CONFIG.principalMlo.calendly, applicationUrl: "https://portal.example/apply", phone: "206-555-0142" });
  });

  it("uses the same checks as the sign-up form: https only, a 10-digit phone", async () => {
    for (const bad of ["http://calendly.com/x", "javascript:alert(1)", "calendly.com/x", "https://x.example/<script>", "https://[APPLICATION URL]"]) {
      expect((await updateMyLinks(owner, { calendly: bad }, T0)).ok, bad).toBe(false);
    }
    expect(await updateMyLinks(owner, { phone: "555-12" }, T0)).toMatchObject({ ok: false, error: "Enter a 10-digit phone number." });
    expect(await updateMyLinks(owner, { applicationUrl: "ftp://x" }, T0)).toMatchObject({ ok: false, error: "Links must start with https://" });
    expect(await linkStore().list()).toEqual([]);
  });

  it("each person changes only their own record: never an assistant, never another loan officer's", async () => {
    expect(canEditLinks(owner)).toBe(true);
    expect(canEditLinks(helper)).toBe(false);
    expect(await updateMyLinks(helper, { calendly: "https://calendly.com/hijack" }, T0)).toMatchObject({ ok: false });
    expect(await updateMyLinks(staff, { calendly: "https://calendly.com/none" }, T0)).toMatchObject({ ok: false });
    expect(await updateMyLinks({ ...teamLo, status: "disabled" }, { calendly: "https://calendly.com/off" }, T0)).toMatchObject({ ok: false });
    expect((await updateMyLinks(teamLo, { calendly: "https://calendly.com/team-test" }, T0)).ok).toBe(true);
    // The team loan officer's save is on The team loan officer's record only.
    expect(mloById("mlo-002")?.calendly).toBe("https://calendly.com/team-test");
    expect(mloById("mlo-001")?.calendly).toBe(CONFIG.principalMlo.calendly);
    // The input can't name a record: only the account's own mloId is ever written.
    await updateMyLinks(teamLo, { calendly: "https://calendly.com/r2", mloId: "mlo-001" } as never, T0);
    expect((await linkStore().list()).map((r) => r.mloId)).toEqual(["mlo-002"]);
  });

  it("never touches licensing facts", async () => {
    const before = mloById("mlo-001")!;
    await updateMyLinks(owner, { calendly: "https://calendly.com/a", name: "Someone Else", nmls: "1", licenses: [] } as never, T0);
    const after = mloById("mlo-001")!;
    expect({ name: after.name, nmls: after.nmls, licenses: after.licenses }).toEqual({ name: before.name, nmls: before.nmls, licenses: before.licenses });
  });

  it("audits every change with ids and field names only", async () => {
    await updateMyLinks(owner, { calendly: "https://calendly.com/secret-slug", phone: "2065550142" }, T0);
    const log = (await accounts.recentAudit(10)).filter((e) => e.action === "mlo.links");
    expect(log).toHaveLength(1);
    expect(log[0].detail).toEqual({ mloId: "mlo-001", userId: "u_owner", fields: "calendly,phone" });
    expect(JSON.stringify(log)).not.toMatch(/secret-slug|555/);
  });

  it("loads saved links on a fresh server (ensureLinks), and keeps the last good set when the database fails", async () => {
    await linkStore().put({ mloId: "mlo-001", calendly: "https://calendly.com/stored", applicationUrl: "", phone: "", updatedAt: "", updatedBy: "u_owner" });
    resetMloLinkOverridesForTests();
    expect(mloById("mlo-001")?.calendly).toBe(CONFIG.principalMlo.calendly);
    await ensureLinks(T0);
    expect(mloById("mlo-001")?.calendly).toBe("https://calendly.com/stored");
    setLinkStoreForTests({ get: async () => null, put: async () => undefined, list: async () => { throw new Error("down"); } });
    resetLinksForTests();
    await ensureLinks(T0);
    expect(mloById("mlo-001")?.calendly).toBe("https://calendly.com/stored");
  });

  it("the public site's matched loan officer carries the saved links (per-request render)", async () => {
    await updateMyLinks(owner, { calendly: "https://calendly.com/public-test", applicationUrl: "https://portal.example/a" }, T0);
    const v: MloContextValue = { mlo: ALL_MLOS[0], source: "ip", status: "matched", state: "WA", stateCode: "WA", stateName: "Washington" } as MloContextValue;
    const out = await withSavedLinks(v);
    expect(out.mlo?.calendly).toBe("https://calendly.com/public-test");
    expect(out.mlo?.applicationUrl).toBe("https://portal.example/a");
    const choose = await withSavedLinks({ ...v, mlo: null, status: "choose", candidates: [...ALL_MLOS] } as MloContextValue);
    expect(choose.candidates?.[0].calendly).toBe("https://calendly.com/public-test");
    // Nothing to name: unchanged.
    const none = { mlo: null, source: "none", status: "off" } as MloContextValue;
    expect(await withSavedLinks(none)).toBe(none);
  });

  it("an env value still works as the default when nothing is saved", async () => {
    vi.stubEnv("NEXT_PUBLIC_CALENDLY_BORROWER", "https://calendly.com/from-env");
    vi.resetModules();
    const fresh = await import("@/lib/config");
    expect(fresh.mloById("mlo-001")?.calendly).toBe("https://calendly.com/from-env");
    fresh.setMloLinkOverrides([["mlo-001", { calendly: "https://calendly.com/saved" }]]);
    expect(fresh.mloById("mlo-001")?.calendly).toBe("https://calendly.com/saved");
    fresh.setMloLinkOverrides([]);
    expect(fresh.mloById("mlo-001")?.calendly).toBe("https://calendly.com/from-env");
  });
});
