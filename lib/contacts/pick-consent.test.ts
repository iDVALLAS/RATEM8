import { describe, expect, it } from "vitest";
import { DEFAULT_PROOF, defaultSettings, gridState, groupOf, pickEntries, pickPairs, pickProblem, presentGroups, sortPicked, toggleGrid, willGet, withHow, wordOnlyLimits, type Cells } from "./pick-consent";
import type { ConsentFact } from "./import-consent";

const person = (id: string, over: Partial<{ kind: "contact" | "agent"; relationship: string; locked: boolean; provenance: string; ownerUserId: string }> = {}) => ({ id, kind: "contact" as const, relationship: "past_client", locked: false, provenance: "personal", ownerUserId: "lo1", ...over });
const fact = (contactId: string, channel: string, purpose: string, evidence: string, granted = evidence !== "revoked", at = "2026-01-01T00:00:00Z"): ConsentFact => ({ contactId, channel, purpose, granted, evidence, at });
const ALL: Cells = { textService: true, textMarketing: true, callService: true, callMarketing: true, aiCall: false };
const yes = { ours: true, aiVoice: false };

describe("Record permission rules for the people you picked (D116)", () => {
  it("puts each person in one group: agents by kind or relationship, then past clients, leads, everyone else", () => {
    expect(groupOf({ kind: "agent", relationship: "past_client" })).toBe("agents");
    expect(groupOf({ kind: "contact", relationship: "agent" })).toBe("agents");
    expect(groupOf({ kind: "contact", relationship: "past_client" })).toBe("past");
    expect(groupOf({ kind: "contact", relationship: "lead" })).toBe("leads");
    expect(groupOf({ kind: "contact", relationship: "sphere" })).toBe("others");
  });

  it("leaves alone anyone not in your book, on hold, from a previous employer or who said stop; counts each once and who already has text permission", () => {
    const people = [person("a"), person("a"), person("b", { ownerUserId: "lo2" }), person("c", { locked: true }), person("d", { provenance: "prior_employer" }), person("e"), person("f", { kind: "agent", relationship: "agent" }), person("g", { relationship: "lead" })];
    const logs = [fact("e", "call", "service", "revoked"), fact("a", "text", "service", "written"), fact("f", "text", "marketing", "attested")];
    const s = sortPicked(people, logs, "lo1");
    expect(s.left).toEqual({ held: 2, stopped: 1, notYours: 1 });
    expect(s.groups.past.map((p) => p.id)).toEqual(["a"]);
    expect(s.groups.agents.map((p) => p.id)).toEqual(["f"]);
    expect(s.groups.leads.map((p) => p.id)).toEqual(["g"]);
    expect(s.have).toEqual({ past: 1, agents: 1, leads: 0, others: 0 });
  });

  it("a stop that was later granted again isn't a stop", () => {
    const s = sortPicked([person("a")], [fact("a", "text", "marketing", "revoked", false, "2026-01-01T00:00:00Z"), fact("a", "text", "marketing", "written", true, "2026-02-01T00:00:00Z")], "lo1");
    expect(s.left.stopped).toBe(0);
    expect(s.groups.past).toHaveLength(1);
  });

  it("starts a one-kind pick with that group ticked, and a mix with past clients and agents ticked, leads and everyone else not", () => {
    const one = defaultSettings({ past: 0, agents: 573, leads: 0, others: 0 });
    expect(one.agents).toEqual({ on: true, kinds: ALL, how: "attested", proof: DEFAULT_PROOF.agents.attested });
    expect(one.past.on).toBe(false);
    expect(defaultSettings({ past: 0, agents: 0, leads: 4, others: 0 }).leads).toMatchObject({ on: true, how: "web_form" });
    const mix = defaultSettings({ past: 3, agents: 2, leads: 4, others: 1 });
    expect([mix.past.on, mix.agents.on, mix.leads.on, mix.others.on]).toEqual([true, true, false, false]);
    expect(mix.past.how).toBe("written");
    expect(willGet(mix, { past: 3, agents: 2, leads: 4, others: 1 })).toBe(5);
    expect(presentGroups({ past: 0, agents: 2, leads: 4, others: 0 })).toEqual(["agents", "leads"]);
  });

  it("'Everything below' ticks all four or none, never AI-voice calls on its own", () => {
    expect(gridState(ALL)).toBe("all");
    expect(gridState({ ...ALL, callMarketing: false })).toBe("mixed");
    expect(toggleGrid({ ...ALL, callMarketing: false })).toEqual(ALL);
    expect(toggleGrid({ ...ALL, aiCall: true })).toEqual({ textService: false, textMarketing: false, callService: false, callMarketing: false, aiCall: false });
    expect(toggleGrid({ textService: false, textMarketing: false, callService: false, callMarketing: false, aiCall: false }).aiCall).toBe(false);
  });

  it("changing how you know swaps a starting proof line but keeps one you typed; your word turns AI-voice calls off", () => {
    const s = defaultSettings({ past: 1, agents: 0, leads: 0, others: 0 }).past;
    expect(withHow(s, "past", "attested").proof).toBe(DEFAULT_PROOF.past.attested);
    expect(withHow({ ...s, proof: "Signed form in my Dropbox folder" }, "past", "web_form").proof).toBe("Signed form in my Dropbox folder");
    expect(withHow({ ...s, kinds: { ...ALL, aiCall: true } }, "past", "attested").kinds.aiCall).toBe(false);
  });

  it("AI-voice calls only for the call purposes ticked, and never on your word", () => {
    expect(pickPairs({ kinds: { ...ALL, callMarketing: false, aiCall: true }, how: "written" }).map((p) => `${p.channel}.${p.purpose}`)).toEqual(["text.service", "text.marketing", "call.service", "ai_call.service"]);
    expect(pickPairs({ kinds: { ...ALL, aiCall: true }, how: "attested" }).some((p) => p.channel === "ai_call")).toBe(false);
  });

  it("keeps a pair already granted unless the new answer is stronger", () => {
    const base = { proof: "p", at: "2026-02-01T00:00:00Z", actor: "lo1@x.com", importId: null };
    const was = [fact("a", "text", "service", "written"), fact("a", "text", "marketing", "attested")];
    const word = pickEntries("a", { on: true, kinds: ALL, how: "attested", proof: "x" }, was, base);
    expect(word.map((e) => `${e.channel}.${e.purpose}`)).toEqual(["call.service", "call.marketing"]);
    const signed = pickEntries("a", { on: true, kinds: ALL, how: "written", proof: "x" }, was, base);
    expect(signed.map((e) => `${e.channel}.${e.purpose}`)).toEqual(["text.marketing", "call.service", "call.marketing"]);
    expect(signed[0]).toMatchObject({ granted: true, evidence: "written", importId: null });
    // A signed or online yes never gets replaced by another.
    expect(pickEntries("a", { on: true, kinds: ALL, how: "web_form", proof: "x" }, [fact("a", "text", "service", "recorded_call")], base).map((e) => e.channel + e.purpose)).not.toContain("textservice");
  });

  it("warns when check-in texts ride on your word", () => {
    expect(wordOnlyLimits({ on: true, kinds: ALL, how: "attested", proof: "x" })).toBe(true);
    expect(wordOnlyLimits({ on: true, kinds: { ...ALL, textMarketing: false }, how: "attested", proof: "x" })).toBe(false);
    expect(wordOnlyLimits({ on: true, kinds: ALL, how: "written", proof: "x" })).toBe(false);
  });

  it("says what's missing before recording, in order", () => {
    const counts = { past: 2, agents: 0, leads: 0, others: 0 };
    const s = defaultSettings(counts);
    expect(pickProblem(s, counts, yes)).toBeNull();
    expect(pickProblem({ ...s, past: { ...s.past, on: false } }, counts, yes)).toBe("none");
    // A ticked group with nobody in it doesn't count.
    expect(pickProblem({ ...s, past: { ...s.past, on: false }, agents: { ...s.agents, on: true } }, counts, yes)).toBe("none");
    expect(pickProblem({ ...s, past: { ...s.past, kinds: { ...ALL, textService: false, textMarketing: false, callService: false, callMarketing: false } } }, counts, yes)).toBe("kinds");
    expect(pickProblem({ ...s, past: { ...s.past, proof: "  short  " } }, counts, yes)).toBe("proof");
    expect(pickProblem({ ...s, past: { ...s.past, proof: "x".repeat(401) } }, counts, yes)).toBe("proof");
    expect(pickProblem(s, counts, { ours: false, aiVoice: false })).toBe("confirm");
    expect(pickProblem({ ...s, past: { ...s.past, kinds: { ...ALL, aiCall: true } } }, counts, yes)).toBe("aiVoice");
    expect(pickProblem({ ...s, past: { ...s.past, kinds: { ...ALL, aiCall: true } } }, counts, { ours: true, aiVoice: true })).toBeNull();
  });
});
