/**
 * lib/finder/mode.ts — whether Agent Finder shows the examples or the loan officer's own agents (D106). Pure.
 * Real as soon as the book has one agent of its own or a vendor feed is connected; never both on one page.
 */
export type FinderMode = "example" | "real";
export const finderMode = (v: { agents: readonly unknown[]; vendorConnected: boolean }): FinderMode => (v.agents.length > 0 || v.vendorConnected ? "real" : "example");
