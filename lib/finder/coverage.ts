/**
 * lib/finder/coverage.ts — what Agent Finder can see in each of the 51 jurisdictions (D106). Pure.
 *
 * "Good": the state's real estate license list is on, plus your own files.
 * "Partial": no license list in use, but your own vendor feed or the state's loan officer file adds
 *   to your own files; Washington is always partial (RCW 42.56.070(8) bars commercial use of lists
 *   of individuals, so the stack there is your files, your vendor feed and agents who sign up).
 * "Own data only": only the agents on your own loans and in your contacts.
 * A state is never left blank: the row says what's used instead.
 *
 * ROSTER is how each state's real estate licensee list can be had (research of 2026-12-02;
 * "unknown" means not confirmed, not "none"). D106.1 adds the adapters for the free files.
 */
import { US_STATES } from "@/lib/us-states";
import { SOURCES, coversState, sourceSwitchOn } from "./sources";
import type { Coverage } from "./types";

export type RosterAccess = "free" | "purchase" | "request" | "barred" | "none" | "unknown";

export const ROSTER: Record<string, RosterAccess> = {
  AL: "purchase", AK: "unknown", AZ: "free", AR: "purchase", CA: "free", CO: "free", CT: "free", DE: "free", DC: "request", FL: "free",
  GA: "unknown", HI: "free", ID: "unknown", IL: "free", IN: "purchase", IA: "request", KS: "free", KY: "request", LA: "purchase", ME: "none",
  MD: "unknown", MA: "unknown", MI: "free", MN: "purchase", MS: "unknown", MO: "free", MT: "request", NE: "purchase", NV: "free", NH: "free",
  NJ: "request", NM: "unknown", NY: "free", NC: "purchase", ND: "unknown", OH: "free", OK: "unknown", OR: "request", PA: "purchase", RI: "unknown",
  SC: "unknown", SD: "unknown", TN: "unknown", TX: "free", UT: "purchase", VT: "unknown", VA: "free", WA: "barred", WV: "free", WI: "purchase", WY: "unknown",
};

/** States that publish a loan officer list of their own (the next adapters, D106.1). */
export const LO_FILE_STATES = ["CA", "CT", "FL", "DE", "HI", "NY"] as const;

/** States where no lawful bulk list of individual agents is available to us, so coverage is partial at best. */
export const NO_BULK_LIST = new Set(["WA"]);

export type StateCoverage = {
  state: string;
  level: Coverage;
  roster: RosterAccess;
  /** A real estate license list for this state is running. */
  rosterOn: boolean;
  /** A loan officer list for this state is running. */
  loFileOn: boolean;
  vendor: boolean;
};

export function coverageFor(state: string, ctx: { vendorConnected: boolean; env?: Record<string, string | undefined> }): StateCoverage {
  const st = state.toUpperCase();
  const env = ctx.env ?? process.env;
  const on = (kind: "re" | "lo") =>
    SOURCES.some((s) => s.kind === "state_file" && coversState(s, st) && sourceSwitchOn(s, env) && (kind === "lo" ? s.events.some((e) => e.startsWith("lo_")) : s.events.includes("new_licensee") && !s.events.some((e) => e.startsWith("lo_"))));
  const rosterOn = !NO_BULK_LIST.has(st) && on("re");
  const loFileOn = on("lo");
  const roster = ROSTER[st] ?? "unknown";
  let level: Coverage = "own";
  if (rosterOn) level = "good";
  else if (NO_BULK_LIST.has(st) || ctx.vendorConnected || loFileOn) level = "partial";
  return { state: st, level, roster, rosterOn, loFileOn, vendor: ctx.vendorConnected };
}

/** Every jurisdiction's row, or only the given states (the loan officer's licenses), in list order. */
export function coverageMap(states: string[] | "all", ctx: { vendorConnected: boolean; env?: Record<string, string | undefined> }): StateCoverage[] {
  const want = states === "all" ? US_STATES.map((s) => s.code) : [...new Set(states.map((s) => s.toUpperCase()))];
  return want.filter((s) => ROSTER[s]).map((s) => coverageFor(s, ctx));
}
