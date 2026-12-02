import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/lib/accounts/store";

/** D105: Pilot and the Launch checklist (requireOwnerPage): the owner and the shared login; a team lead goes Home. */

const state = vi.hoisted(() => ({ user: null as User | null, basic: null as string | null }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/lib/accounts/auth", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/accounts/auth")>();
  return { ...orig, currentUser: async () => state.user };
});
vi.mock("./auth", () => ({ adminActor: async () => state.basic }));
vi.mock("@/lib/accounts/mfa", () => ({ mfaOn: async () => true, mfaRequired: () => false }));

const { requireAdminPage, requireOwnerPage, requireViewer } = await import("./page-auth");

const mk = (role: User["role"], status: User["status"] = "active"): User => ({ id: `u_${role}`, email: `${role}@x.com`, name: role, role, mloId: null, status, createdAt: "", createdBy: "" });

beforeEach(() => {
  state.user = null;
  state.basic = null;
});

describe("D105 owner-only pages", () => {
  it("a team lead is sent Home from Pilot and Launch, and keeps the other admin pages", async () => {
    state.user = mk("team_lead");
    await expect(requireOwnerPage()).rejects.toThrow("REDIRECT /mlo");
    await expect(requireAdminPage()).resolves.toMatchObject({ admin: true, owner: false });
  });

  it("loan officers and assistants are sent Home too", async () => {
    for (const role of ["lo", "assistant"] as const) {
      state.user = mk(role);
      await expect(requireOwnerPage()).rejects.toThrow("REDIRECT /mlo");
    }
  });

  it("the owner and the shared login (it's the owner's) get in", async () => {
    state.user = mk("owner");
    await expect(requireOwnerPage()).resolves.toMatchObject({ admin: true, owner: true });
    state.user = null;
    state.basic = "admin";
    await expect(requireOwnerPage()).resolves.toMatchObject({ user: null, admin: true, owner: true });
  });

  it("nobody signed in goes to sign in", async () => {
    await expect(requireViewer()).rejects.toThrow("REDIRECT /sign-in");
    await expect(requireOwnerPage()).rejects.toThrow("REDIRECT /sign-in");
  });
});
