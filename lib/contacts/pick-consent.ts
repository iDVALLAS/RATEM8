/**
 * lib/contacts/pick-consent.ts — the rules behind Record permission for the
 * people you picked (D116). Pure: no store, no network, safe in the browser.
 *
 * Owner, 2026-12-05: "it should automatically put the 573 people that I
 * picked up top. It should let me dictate permissions for that group of
 * people that I picked, and it should be very simple … I should be able to
 * collectively change all of those permissions at once". Mockup A (one
 * screen, your picks first), with C's rows when a pick holds more than one
 * kind of person.
 *
 *  - The picked people split into four groups: past clients, agents, leads
 *    and everyone else. Each group has its own settings: what they said yes
 *    to (texts and calls, about their loan and check-ins), how you know
 *    (signed, online, or your word) and where the proof is.
 *  - Left alone and never changed: anyone on hold or from a previous
 *    employer's list, anyone who said stop to texts or calls, and anyone not
 *    in your own book.
 *  - Your word ("attested") is recorded as just that. The send gate still
 *    decides: offer and check-in texts, and recorded or AI-voice calls, need
 *    a signed or online yes, so they don't go out on your word.
 *  - Recorded or AI-voice calls are never part of "everything": their own box,
 *    only with a signed or online yes, and a separate confirmation.
 *  - A pair already granted is left as it is, unless the new answer is
 *    stronger (a signed or online yes replaces your word).
 */
import { latestOf, saidStop, type ConsentFact } from "./import-consent";

export const PICK_GROUPS = ["past", "agents", "leads", "others"] as const;
export type PickGroup = (typeof PICK_GROUPS)[number];
export const HOWS = ["written", "web_form", "attested"] as const;
export type How = (typeof HOWS)[number];

/** The grid: texts and calls, each about their loan (service) and check-ins (marketing); AI-voice calls extend the calls ticked. */
export type Cells = { textService: boolean; textMarketing: boolean; callService: boolean; callMarketing: boolean; aiCall: boolean };
export const GRID = ["textService", "textMarketing", "callService", "callMarketing"] as const;
export type GridCell = (typeof GRID)[number];
export type GroupSetting = { on: boolean; kinds: Cells; how: How; proof: string };

export type GridState = "all" | "none" | "mixed";
/** "Everything below": ticked, unticked, or mixed when only some of the four are. AI-voice calls are never part of it. */
export function gridState(k: Cells): GridState {
  const on = GRID.filter((c) => k[c]).length;
  return on === GRID.length ? "all" : on === 0 ? "none" : "mixed";
}
/** A click on "Everything below": a mixed or unticked box ticks all four; a ticked one unticks them (and AI-voice calls). */
export function toggleGrid(k: Cells): Cells {
  const on = gridState(k) !== "all";
  return { textService: on, textMarketing: on, callService: on, callMarketing: on, aiCall: on ? k.aiCall : false };
}
export type PickSettings = Record<PickGroup, GroupSetting>;

export type PickPersonFact = { id: string; kind: "contact" | "agent"; relationship: string; locked: boolean; provenance: string; ownerUserId: string; phone?: string | null };
export type PickLeft = { held: number; stopped: number; notYours: number };
export type PickSorted<P> = { groups: Record<PickGroup, P[]>; left: PickLeft; have: Record<PickGroup, number> };

export const PROOF_MIN = 12;
export const PROOF_MAX = 400;

/** Which group a person is in. */
export function groupOf(p: Pick<PickPersonFact, "kind" | "relationship">): PickGroup {
  if (p.kind === "agent" || p.relationship === "agent") return "agents";
  if (p.relationship === "past_client") return "past";
  if (p.relationship === "lead") return "leads";
  return "others";
}

const emptyGroups = <T>(f: () => T): Record<PickGroup, T> => ({ past: f(), agents: f(), leads: f(), others: f() });

/** Splits the picked people into the four groups and the ones left alone (each counted once, first reason wins). */
export function sortPicked<P extends PickPersonFact>(people: readonly P[], entries: readonly ConsentFact[], ownerId: string): PickSorted<P> {
  const byId = new Map<string, ConsentFact[]>();
  for (const e of entries) byId.set(e.contactId, [...(byId.get(e.contactId) ?? []), e]);
  const out: PickSorted<P> = { groups: emptyGroups<P[]>(() => []), left: { held: 0, stopped: 0, notYours: 0 }, have: emptyGroups(() => 0) };
  const seen = new Set<string>();
  for (const p of people) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const log = byId.get(p.id) ?? [];
    if (p.ownerUserId !== ownerId) out.left.notYours++;
    else if (p.locked || p.provenance === "prior_employer") out.left.held++;
    else if (saidStop(log)) out.left.stopped++;
    else {
      const g = groupOf(p);
      out.groups[g].push(p);
      const latest = latestOf(log);
      if (latest.get("text:service")?.granted || latest.get("text:marketing")?.granted) out.have[g]++;
    }
  }
  return out;
}

/** The proof line a group starts with, for each way of knowing. */
export const DEFAULT_PROOF: Record<PickGroup, Record<How, string>> = {
  past: { written: "Call and text consent in our loan application, e-signed at application", web_form: "Checked the call and text box on our online application", attested: "Asked me to keep in touch by text and phone" },
  agents: { written: "Signed our agent consent form for calls and texts", web_form: "Checked the call and text box on our agent sign-up form", attested: "Gave me their cell for texts while we worked deals together" },
  leads: { written: "Signed a consent form for calls and texts", web_form: "Checked the call and text box on the lead form", attested: "Asked me to call and text them" },
  others: { written: "Signed a consent form for calls and texts", web_form: "Checked the call and text box on our website form", attested: "Asked me to keep in touch by text and phone" },
};

const ALL_ON: Cells = { textService: true, textMarketing: true, callService: true, callMarketing: true, aiCall: false };

/**
 * Where each group starts. A pick of one kind of person: that group is ticked
 * (it's what you picked them for). A mix: past clients and agents ticked,
 * leads and everyone else unticked (leads bring their own permission).
 */
export function defaultSettings(counts: Record<PickGroup, number>): PickSettings {
  const kinds = PICK_GROUPS.filter((g) => counts[g] > 0);
  const single = kinds.length === 1;
  const how: Record<PickGroup, How> = { past: "written", agents: "attested", leads: "web_form", others: "attested" };
  const out = {} as PickSettings;
  for (const g of PICK_GROUPS) {
    const on = counts[g] > 0 && (single || g === "past" || g === "agents");
    out[g] = { on, kinds: { ...ALL_ON }, how: how[g], proof: DEFAULT_PROOF[g][how[g]] };
  }
  return out;
}

/** True when the proof line is one of the starting lines (so changing "how" may swap it). */
export const isDefaultProof = (g: PickGroup, proof: string) => HOWS.some((h) => DEFAULT_PROOF[g][h] === proof.trim());

/** Changing how a group knows: the starting proof line follows; one you typed stays. AI-voice calls go with your word. */
export function withHow(s: GroupSetting, g: PickGroup, how: How): GroupSetting {
  return { ...s, how, proof: isDefaultProof(g, s.proof) || !s.proof.trim() ? DEFAULT_PROOF[g][how] : s.proof, kinds: how === "attested" ? { ...s.kinds, aiCall: false } : s.kinds };
}

export type PickPair = { channel: "text" | "call" | "ai_call"; purpose: "service" | "marketing" };

/** The consent pairs one person gets. Recorded or AI-voice calls: for the call purposes ticked, and only with a signed or online yes. */
export function pickPairs(s: Pick<GroupSetting, "kinds" | "how">): PickPair[] {
  const k = s.kinds;
  const out: PickPair[] = [];
  if (k.textService) out.push({ channel: "text", purpose: "service" });
  if (k.textMarketing) out.push({ channel: "text", purpose: "marketing" });
  if (k.callService) out.push({ channel: "call", purpose: "service" });
  if (k.callMarketing) out.push({ channel: "call", purpose: "marketing" });
  if (k.aiCall && s.how !== "attested") {
    if (k.callService) out.push({ channel: "ai_call", purpose: "service" });
    if (k.callMarketing) out.push({ channel: "ai_call", purpose: "marketing" });
  }
  return out;
}

const RANK: Record<string, number> = { attested: 1, web_form: 2, written: 2 };

export type PickEntry = { contactId: string; channel: PickPair["channel"]; purpose: PickPair["purpose"]; granted: true; evidence: How; proof: string; at: string; actor: string; importId: string | null };

/** The entries to write for one person: a pair already granted stays, unless this answer is stronger (signed or online over your word). */
export function pickEntries(contactId: string, s: GroupSetting, existing: readonly ConsentFact[], base: { proof: string; at: string; actor: string; importId: string | null }): PickEntry[] {
  const latest = latestOf(existing);
  return pickPairs(s).flatMap(({ channel, purpose }) => {
    const was = latest.get(`${channel}:${purpose}`);
    if (was?.granted && (RANK[was.evidence] ?? 3) >= RANK[s.how]) return [];
    return [{ contactId, channel, purpose, granted: true as const, evidence: s.how, proof: base.proof, at: base.at, actor: base.actor, importId: base.importId }];
  });
}

/** On your word, offer and check-in texts can't go out (the send gate wants a signed or online yes). */
export const wordOnlyLimits = (s: GroupSetting) => s.how === "attested" && s.kinds.textMarketing;

export type PickProblem = "none" | "kinds" | "proof" | "aiVoice" | "confirm";

/** What's missing before recording, or null. `counts` are the people in each group. */
export function pickProblem(settings: PickSettings, counts: Record<PickGroup, number>, confirms: { ours: boolean; aiVoice: boolean }): PickProblem | null {
  const on = PICK_GROUPS.filter((g) => settings[g].on && counts[g] > 0);
  if (!on.length) return "none";
  for (const g of on) {
    const s = settings[g];
    if (!pickPairs(s).length) return "kinds";
    const proof = s.proof.trim();
    if (proof.length < PROOF_MIN || proof.length > PROOF_MAX) return "proof";
  }
  if (!confirms.ours) return "confirm";
  if (on.some((g) => pickPairs(settings[g]).some((p) => p.channel === "ai_call")) && !confirms.aiVoice) return "aiVoice";
  return null;
}

/** How many people get it: everyone in a ticked group. */
export const willGet = (settings: PickSettings, counts: Record<PickGroup, number>) => PICK_GROUPS.reduce((n, g) => n + (settings[g].on ? counts[g] : 0), 0);

/** The groups that have anyone in them, in order. */
export const presentGroups = (counts: Record<PickGroup, number>) => PICK_GROUPS.filter((g) => counts[g] > 0);
