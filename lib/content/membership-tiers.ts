/**
 * lib/content/membership-tiers.ts — the words of Pilot and Paid (D105): the owner's "Pilot and paid" section on the
 * Pilot page, its previews, a loan officer's own line on Getting started, and the morning email's line.
 * Client-safe (no server imports). Information only: nothing here charges a card.
 */

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** "2026-01-15" → "Jan 15, 2026" (a calendar day, so no time zone shift). */
export const dayLabel = (day: string) => dateFmt.format(new Date(`${day}T12:00:00Z`));
export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
const s = (n: number) => (n === 1 ? "" : "s");

export const TIERS = {
  heading: "Pilot and paid",
  tipLabel: "What Pilot and Paid mean",
  tipTitle: "Pilot or Paid",
  tip: [
    "Pilot: the loan officer uses Command Center at no fee, on the AI plan you pick, until you move them to paid. An end date is a reminder for you; nothing switches on its own.",
    "Paid: their AI plan and monthly fee from the day you pick. It records their plan; nothing charges a card, so collect payment the way you do now.",
  ],
  intro: "Everyone you manage, and whether they're on pilot or paid. Move someone to paid when their pilot is done.",
  none: "No loan officers yet. Invite them to the pilot below, or add them on People & roles.",
  cols: { who: "Who", status: "Status", ends: "Pilot ends", plan: "AI plan", fee: "Monthly fee", actions: "Change" },
  badge: { pilot: "Pilot", paid: "Paid" },
  noEnd: "No end date",
  endedAgo: (n: number) => (n === 0 ? "Pilot ended today" : `Pilot ended ${n} day${s(n)} ago`),
  endsOn: (d: string) => `Ends ${dayLabel(d)}`,
  paidFrom: (d: string) => `From ${dayLabel(d)}`,
  notRecorded: "No membership recorded yet",
  perMonth: (cents: number) => `${dollars(cents)}/month`,
  pilotFee: "$0 while on pilot",
  select: (name: string) => `Select ${name}`,
  selectAll: (n: number) => `Select all ${n} on pilot`,
  clear: "Clear",
  picked: (n: number) => `${n} picked`,

  // Row actions
  setEnd: "Set end date",
  setEndTitle: (name: string) => `Pilot end date for ${name}`,
  setEndLabel: "Last day of their pilot",
  setEndNote: "A reminder for you. Nothing changes on its own when it passes; the Pilot page and your morning email say so. Leave it blank for no end date.",
  setEndSave: "Save end date",
  moveToPaid: "Move to paid",
  moveTitle: (n: number, name?: string) => (n === 1 && name ? `Move ${name} to paid` : `Move ${n} to paid`),
  moveLabel: (name: string) => `Move ${name} to paid: opens a preview`,
  moveBatch: (n: number) => `Move ${n} to paid`,
  moveBatchLabel: (n: number) => `Move ${n} to paid: opens a preview`,
  tier: "Tier",
  fee: "Monthly fee in dollars",
  /** A tier in the pickers: "Standard · $99/month". */
  planPick: (label: string, cents: number) => `${label} · ${dollars(cents)}/month`,
  feeHint: "Their earlier fee. Picking a tier fills in its price; you can type a different fee.",
  feeTier: "Picking a tier fills in its price. You can type a different fee for this person.",
  from: "Paid from",
  recordsOnly: "This records their plan. Nothing charges a card; collect payment the way you do now.",
  batchSame: "One tier, fee and start date for everyone picked.",
  holdOne: "Hold to move to paid",
  holdAll: (n: number) => `Hold to move all ${n}`,
  plainMove: "Move to paid (no hold)",
  putOnPilot: "Put on pilot",
  pilotTitle: (name: string) => `Put ${name} on pilot`,
  pilotLabel: (name: string) => `Put ${name} on pilot: opens a preview`,
  pilotWhat: (fee: string | null) => `Their fee is $0 while they're on pilot.${fee ? ` Their ${fee} fee is kept, so Move to paid offers it again.` : ""}`,
  pilotEnds: "Pilot ends (optional)",
  holdPilot: "Hold to put on pilot",
  plainPilot: "Put on pilot (no hold)",

  // Results (the 5-second line)
  movedOne: (name: string) => `${name} is on paid now.`,
  movedN: (n: number) => `${n} loan officer${s(n)} moved to paid.`,
  pilotedOne: (name: string) => `${name} is on pilot now.`,
  endSaved: (name: string) => `Saved ${name}'s pilot end date.`,
  endCleared: (name: string) => `${name}'s pilot has no end date now.`,

  // A loan officer's own line on Getting started ("Your details")
  mineLabel: "Membership",
  minePilot: (ends: string | null, ended = false) => (ends ? `Pilot · ${ended ? "ended" : "ends"} ${dayLabel(ends)}` : "Pilot · no end date set"),
  /** Under a pilot's own line: the tier they're on and its price, so they know what paid means. */
  minePilotPlan: (plan: string, cents: number) => `${plan} · $0 while on pilot (${plan} is ${dollars(cents)}/month)`,
  minePaid: (plan: string, cents: number, from: string | null) => `${plan} · ${dollars(cents)}/month${from ? ` from ${dayLabel(from)}` : ""}`,

  // The owner's morning email
  digest: (n: number) => `${n} pilot${s(n)} ended — move them to paid:`,
} as const;
