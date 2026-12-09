/**
 * lib/content/record-permission.ts — D116: Record permission, with the people
 * you picked first (owner 2026-12-05). Internal Command Center copy, behind
 * sign-in. Rules in lib/contacts/pick-consent.ts.
 */
import type { How, PickGroup } from "@/lib/contacts/pick-consent";

const n = (x: number) => x.toLocaleString("en-US");
const people = (x: number) => `${n(x)} ${x === 1 ? "person" : "people"}`;

const GROUP: Record<PickGroup, { one: string; many: string; short: string }> = {
  past: { one: "past client", many: "past clients", short: "Past clients" },
  agents: { one: "agent", many: "agents", short: "Agents" },
  leads: { one: "lead", many: "leads", short: "Leads" },
  others: { one: "other person", many: "other people", short: "Everyone else" },
};
const groupCount = (g: PickGroup, x: number) => `${n(x)} ${x === 1 ? GROUP[g].one : GROUP[g].many}`;
const HOW_SHORT: Record<How, string> = { written: "Signed", web_form: "Online form", attested: "Your word" };

export const recordPermissionCopy = {
  title: {
    picked: (x: number) => `Permission for the ${people(x)} you picked`,
    import: (x: number) => `Permission for the ${people(x)} from this import`,
    book: "Record permission for past clients",
  },
  eyebrowPicked: "your picks",
  eyebrowImport: "your import",
  bookLead: "If your clients signed permission for calls and texts (for example, the consent in your loan application), record it here so your contact rules can see it. It never overrides anyone who said stop.",
  since: "Only loans closed in or after (optional)",
  sinceGo: "Update the count",
  tiles: { picked: "picked", book: "past clients", will: "will get this permission", stopped: "said stop · left alone", held: "on hold · left alone", notYours: "not in your book · left alone" },
  who: "Who they are:",
  seeThem: (x: number) => `See all ${n(x)}`,
  today: (have: number, none: number) => `Today: ${n(have)} already have text permission (kept as is) · ${n(none)} have none on file yet.`,
  nobody: "No one here can get permission recorded: everyone is on hold, said stop or isn't in your book.",
  group: GROUP,
  groupCount,
  step1: "What did they say yes to?",
  step2: "How do you know?",
  step3: "Record it",
  mixedLead: "You picked more than one kind of person (past clients, agents, leads), and what each kind agreed to, and how you know, can differ. So each kind has its own row: what you tick on a row is recorded for everyone in that row. Recording permission sends nothing to anyone.",
  include: (g: PickGroup, x: number) => `Include ${groupCount(g, x)}`,
  everything: "Everything below",
  texts: "Texts from me",
  calls: "Calls from me",
  purpose: (g: PickGroup) => (g === "agents" ? { service: "Deal updates", marketing: "Check-ins and news" } : { service: "About their loan", marketing: "Offers and check-ins" }),
  aiCall: "Recorded or AI-voice calls too (voicemail drops, M8)",
  aiCallNote: "Needs a signed or online yes that covers an artificial or AI voice.",
  aiCallChip: "AI-voice calls",
  how: {
    written: { label: "They signed it", note: "A loan application, a consent form, e-signed" },
    web_form: { label: "They ticked a box online", note: "Your website, an online application" },
    attested: { label: "They told me", note: "Your word" },
  } satisfies Record<How, { label: string; note: string }>,
  howShort: HOW_SHORT,
  howFor: (g: PickGroup) => `How you know (${GROUP[g].many})`,
  proof: "Where the proof is (saved on each person)",
  proofFor: (g: PickGroup) => `Where the proof is (${GROUP[g].many})`,
  wordOnly: (g: PickGroup) =>
    g === "agents"
      ? "On your word, check-in texts won't go out: they need a signed or online yes. Deal-update texts and your own calls can."
      : "On your word, offer and check-in texts won't go out: they need a signed or online yes. Texts about their loan and your own calls can.",
  leadsNote: "Leads usually bring their own permission from the vendor's form. Tick this row only if you have proof for them.",
  willShort: "will get it",
  rowOff: "row off",
  summary: (x: number, left: number) => `${people(x)} will get this permission${left ? ` · ${n(left)} left alone` : ""}.`,
  rules: "Anyone who says stop later is stopped at once. Do-not-call checks, quiet hours and your licensed states still apply.",
  open: (x: number) => `Record permission for ${people(x)}`,
  openLabel: (x: number) => `Record permission for ${people(x)}: opens a preview`,
  sheetTitle: (x: number) => `Record permission for ${people(x)}?`,
  sheetLine: (g: PickGroup, x: number, what: string, how: How) => `${groupCount(g, x)} get ${what} · ${HOW_SHORT[how].toLowerCase()}.`,
  sheetProof: (proof: string) => `Proof: “${proof}”`,
  sheetLeft: (l: { stopped: number; held: number; notYours: number }) =>
    [l.stopped ? `${n(l.stopped)} who said stop` : "", l.held ? `${n(l.held)} on hold` : "", l.notYours ? `${n(l.notYours)} not in your book` : ""].filter(Boolean).join(", "),
  sheetLeftLine: (list: string) => `Left alone: ${list}.`,
  sheetEach: "Each person's Permission tab shows the entry and where the proof is.",
  confirm: "This permission was given to me or my current company (not a previous employer), and I can show where it came from if asked.",
  confirmAi: "For AI-voice calls: it covers calls made with an artificial, prerecorded or AI voice.",
  hold: (x: number) => `Hold to record for ${n(x)}`,
  plain: "Record (no hold)",
  assistant: "Only the loan officer records permission for their clients.",
  done: (r: { people: number; already: number }) => `Recorded for ${people(r.people)}${r.already ? ` (${n(r.already)} already had it)` : ""}. Their pages show it under Permission, with where the proof is.`,
  err: {
    assistant: "Only the loan officer can record permission for their clients.",
    bad: "Something on the form didn't read right. Reload the page and try again.",
    none: "Tick at least one group with people in it.",
    kinds: "Pick what the permission covers: texts or calls, and what they're about.",
    proof: "Say where the proof is in a few words (12 to 400 letters).",
    confirm: "Tick the box confirming the permission was given to you or your current company.",
    aiVoice: "For AI-voice calls, confirm the permission covers an artificial or AI voice.",
  },
  checks: {
    title: (x: number | null) => (x === null ? "Before the first text: checks for your whole book" : `Before the first text: checks for these ${people(x)}`),
    line: "Phone type",
    lineNeed: (x: number, total: string) => `${people(x)} need a check · about ${total}`,
    lineOff: "Texting isn't set up yet, so phone-type checks are off.",
    dnc: "Do-not-call",
    dncNeed: (x: number) => `${people(x)} need a check from the last 31 days`,
    dncNote: "Upload the list to your DNC vendor (or the National Do Not Call Registry), including state lists such as Texas, then paste the results: one line each, phone, yes or no (yes = on a list).",
    rnd: "Reassigned numbers",
    rndNeed: (x: number) => `${people(x)} need a check · only for permission over 90 days old`,
    rndNote: "Check the FCC Reassigned Numbers Database (reassigned.us, or your vendor) from the date shown, then paste the results: one line each, phone, date checked from, answer (yes = disconnected since, no, or no data). A check is good for 30 days.",
    copy: (x: number) => `Copy ${n(x)} ${x === 1 ? "number" : "numbers"}`,
    paste: "Paste results",
    done: "Done",
    none: "None need one",
  },
  bookLink: "Doing your whole book instead? Record permission for all past clients",
} as const;
