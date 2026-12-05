import { describe, expect, it } from "vitest";
import { NeonAccountStore } from "./store";

/**
 * D115: on a fresh server the account tables are set up side by side, so the first sign-in check waits
 * about two database trips instead of nine. Each index or column still waits for its own table.
 */
describe("account store setup on a fresh server", () => {
  it("starts every table at once and orders only what depends on a table", async () => {
    const started: string[] = [];
    const pending: (() => void)[] = [];
    const q = (text: string) => {
      started.push(text.replace(/\s+/g, " ").slice(0, 60));
      return new Promise<never[]>((res) => pending.push(() => res([])));
    };
    const store = new NeonAccountStore(q as never);
    const done = store.sessionUser("h", new Date(0).toISOString());
    await Promise.resolve();
    // Six tables are asked for before any answer comes back.
    expect(started.filter((t) => t.startsWith("CREATE TABLE")).length).toBe(6);
    expect(started.some((t) => t.startsWith("ALTER") || t.startsWith("CREATE INDEX"))).toBe(false);
    // Answer the tables; then the column and the two indexes go out, then the session lookup.
    let rounds = 0;
    while (pending.length && rounds++ < 10) {
      const now = pending.splice(0);
      now.forEach((r) => r());
      await new Promise((r) => setTimeout(r, 0));
    }
    await done;
    expect(started.filter((t) => t.startsWith("ALTER") || t.startsWith("CREATE INDEX")).length).toBe(3);
    expect(started.at(-1)).toMatch(/^SELECT user_id FROM cc_sessions/);
    expect(rounds).toBeLessThanOrEqual(3);
  });
});
