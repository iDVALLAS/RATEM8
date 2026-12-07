/**
 * lib/cards/autopilot.ts — D118 "one sentence → cards mailed". Pure: no store, no I/O.
 *
 * The loan officer says "mail holiday cards to my agent list"; M8 builds the order from their own book, picks the
 * card's approved words and a design, and Thanks.io prices it. What happens next is their switch:
 *  - "approve" (Ask me first, the default): it waits for them to review and hold to buy.
 *  - "auto" (Full-auto): it goes to Thanks.io on its own, but only inside the budget they agreed to (per order and per
 *    month), only with words they've approved, and they get an email with Stop. Anything else comes back to them.
 *  - "off": M8 doesn't put card orders together on its own (asking still works).
 * Nothing here ever adds a gift or a gift card, and the paid email-to-address lookup stays off.
 */
import type { CardKind, PostcardSize } from "./store";

export type CardMode = "approve" | "auto" | "off";
export const CARD_MODES = ["approve", "auto", "off"] as const;
export const isCardMode = (x: unknown): x is CardMode => x === "approve" || x === "auto" || x === "off";

/** What the loan officer agreed to when they turned Full-auto on (kept with the settings; changing a budget asks again). */
export type CardConsent = { version: string; text: string; at: string; perOrderCents: number; monthlyCents: number };

export type CardSettings = {
  userId: string;
  mode: CardMode;
  /** The most one order may cost on its own. */
  perOrderCents: number;
  /** The most all Full-auto and hand-sent card orders together may cost in a calendar month (Pacific). */
  monthlyCents: number;
  /** Who gets the seasonal cards M8 puts together on its own (a list id: d-past = Past clients, d-agents = Agents). */
  listId: string;
  kind: CardKind;
  size: PostcardSize | null;
  consent: CardConsent | null;
  updatedAt: string;
};

export const CONSENT_VERSION = "cards-auto-2026-12";
export const PER_ORDER_MAX_CENTS = 200_000;
export const MONTHLY_MAX_CENTS = 500_000;
export const DEFAULT_PER_ORDER_CENTS = 30_000;
export const DEFAULT_MONTHLY_CENTS = 50_000;

export const defaultCardSettings = (userId: string): CardSettings => ({ userId, mode: "approve", perOrderCents: DEFAULT_PER_ORDER_CENTS, monthlyCents: DEFAULT_MONTHLY_CENTS, listId: "d-past", kind: "notecard", size: null, consent: null, updatedAt: "" });

export const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const wholeDollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

/** The words they tick to turn Full-auto on. Saved word for word with the time and the amounts. */
export function consentText(perOrderCents: number, monthlyCents: number): string {
  return [
    `I let M8 send card orders to Thanks.io on its own, paid from my own Thanks.io account, when an order costs ${wholeDollars(perOrderCents)} or less and my card orders this month stay at ${wholeDollars(monthlyCents)} or less.`,
    "Only words I've approved go out (the card library's words, or words I've sent before). Anything over budget, with new words, or with a gift comes back to me to review first.",
    "I get an email each time with a Stop button. I can turn this off at any time on Cards by mail.",
  ].join(" ");
}

/** Whether the saved agreement covers the current budgets (a budget changed since = ask again). */
export const consentCovers = (s: Pick<CardSettings, "consent" | "perOrderCents" | "monthlyCents">) =>
  !!s.consent && s.consent.version === CONSENT_VERSION && s.consent.perOrderCents === s.perOrderCents && s.consent.monthlyCents === s.monthlyCents;

export type AutoCheck = { estimateCents: number; wordsApproved: boolean; gift: boolean; monthSpentCents: number; testMode: boolean };
export type AutoDecision = { go: true } | { go: false; reason: string };

/** Full-auto's one rule: it sends only when every check passes; otherwise the order waits for the loan officer. */
export function autoDecision(s: CardSettings, o: AutoCheck): AutoDecision {
  if (s.mode !== "auto") return { go: false, reason: s.mode === "off" ? "M8 doesn't send cards on its own while it's off." : "You asked to review card orders before they're bought." };
  if (!consentCovers(s)) return { go: false, reason: "Your Full-auto budget changed since you agreed to it. Tick the agreement again on Cards by mail." };
  if (o.gift) return { go: false, reason: "It includes a gift, and gifts always wait for you." };
  if (!o.wordsApproved) return { go: false, reason: "The words are new, so you review them first." };
  if (!(o.estimateCents > 0)) return { go: false, reason: "Thanks.io didn't give a price, so it waits for you." };
  if (o.estimateCents > s.perOrderCents) return { go: false, reason: `It costs ${dollars(o.estimateCents)}, over your ${wholeDollars(s.perOrderCents)} limit per order.` };
  if (o.monthSpentCents + o.estimateCents > s.monthlyCents) return { go: false, reason: `It would take this month's card orders to ${dollars(o.monthSpentCents + o.estimateCents)}, over your ${wholeDollars(s.monthlyCents)} monthly limit.` };
  return { go: true };
}

/** Approved words: the card library's words exactly, or words this loan officer has bought cards with before. */
export function wordsApproved(message: string, library: readonly string[], sentBefore: readonly string[]): boolean {
  const norm = (t: string) => t.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
  const m = norm(message);
  return library.some((x) => norm(x) === m) || sentBefore.some((x) => norm(x) === m);
}

// ---- Occasions and seasons ----

export type Occasion = "holidays" | "thanksgiving" | "new-year";
export const OCCASIONS: { id: Occasion; label: string; noun: string }[] = [
  { id: "holidays", label: "Happy holidays", noun: "holiday" },
  { id: "thanksgiving", label: "Thanksgiving", noun: "Thanksgiving" },
  { id: "new-year", label: "New year", noun: "new year" },
];
export const isOccasion = (x: unknown): x is Occasion => OCCASIONS.some((o) => o.id === x);
export const occasionNoun = (o: string) => OCCASIONS.find((x) => x.id === o)?.noun ?? "";

/** When M8 puts a seasonal order together on its own (month-day, Pacific). The same windows as the Marketing agent's drive. */
export const SEASONS: { id: Occasion; from: string; to: string }[] = [
  { id: "thanksgiving", from: "11-01", to: "11-14" },
  { id: "holidays", from: "12-01", to: "12-12" },
  { id: "new-year", from: "12-27", to: "12-31" },
  { id: "new-year", from: "01-01", to: "01-08" },
];
export const seasonOn = (md: string): Occasion | null => SEASONS.find((s) => md >= s.from && md <= s.to)?.id ?? null;
/** "holidays:2026" (a new-year order made on Dec 28 counts for the coming year). */
export const seasonKey = (occasion: Occasion, md: string, year: number) => `${occasion}:${occasion === "new-year" && md >= "12-01" ? year + 1 : year}`;
/** The occasion a plain "cards" ask means today: the season's, else the holidays from mid-November, else none. */
export function occasionFor(md: string): Occasion | null {
  const s = seasonOn(md);
  if (s) return s;
  if (md >= "11-15" || md <= "01-08") return md >= "12-21" || md <= "01-08" ? "new-year" : "holidays";
  return null;
}

/** A design whose name fits the occasion, else the first one. */
const DESIGN_WORDS: Record<Occasion, RegExp> = {
  holidays: /\b(holiday|holidays|season|seasons|christmas|xmas|winter|snow|festive|merry|joy|greetings|cheer|lights?)\b/i,
  thanksgiving: /\b(thanksgiving|thankful|grateful|gratitude|autumn|fall|harvest)\b/i,
  "new-year": /\b(new ?year|20\d\d|cheers|celebrate|fireworks)\b/i,
};
export function pickDesign<T extends { name: string }>(designs: T[], occasion: Occasion): { design: T; fits: boolean } | null {
  if (!designs.length) return null;
  const fit = designs.find((d) => DESIGN_WORDS[occasion].test(d.name));
  return fit ? { design: fit, fits: true } : { design: designs[0], fits: false };
}

// ---- Reading the ask ----

export type ListName = { id: string; name: string };
export type CardAsk = { occasion: Occasion | null; listId: string | null; kind: CardKind | null; size: PostcardSize | null };

/** Gifts are never part of a card order (and never of value to an agent). */
export const GIFT_ASK = /\b(gift ?cards?|gifts?|starbucks|amazon card|visa card|cash|prepaid|presents?)\b/i;

/**
 * "mail holiday season cards to this real estate agent list" → holidays, Agents, notecard. A saved list named in the
 * words wins (longest name first); then agents / past clients. Never guesses a list: null means "pick who".
 */
export function parseCardAsk(text: string, lists: ListName[], md: string): CardAsk {
  const t = ` ${String(text ?? "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ")} `;
  const occasion: Occasion | null = /\bthanksgiving\b/.test(t)
    ? "thanksgiving"
    : /\bnew year'?s?\b|\bnew-year\b/.test(t)
      ? "new-year"
      : /\b(holiday|holidays|christmas|xmas|hanukkah|chanukah|season'?s greetings|festive|winter|end of (the )?year|year[- ]end)\b/.test(t)
        ? "holidays"
        : occasionFor(md);
  const named = [...lists].filter((l) => l.name.trim().length >= 3).sort((a, b) => b.name.length - a.name.length).find((l) => t.includes(` ${l.name.toLowerCase().trim()}`) || t.includes(`${l.name.toLowerCase().trim()} list`));
  const listId = named
    ? named.id
    : /\b(real estate agents?|realtors?|agents?|brokers?|agent list|partners?)\b/.test(t)
      ? "d-agents"
      : /\b(past clients?|former clients?|closed clients?|my clients|clients)\b/.test(t)
        ? "d-past"
        : null;
  const kind: CardKind | null = /\bpost ?cards?\b/.test(t) ? "postcard" : /\b(note ?cards?|handwritten|cards?)\b/.test(t) ? "notecard" : null;
  const size: PostcardSize | null = kind === "postcard" ? (/\b6 ?x ?9\b|\blarge\b|\bbig\b/.test(t) ? "6x9" : "4x6") : null;
  return { occasion, listId, kind, size };
}

/** The one line under a hold: what holding buys. "Buy 112 holiday notecards · $228.48 · charged to your Thanks.io". */
export function buyLine(count: number, kind: CardKind, size: PostcardSize | null, occasion: string | null, cents: number): string {
  const what = kind === "notecard" ? "notecard" : `${size ?? "4x6"} postcard`;
  const noun = occasion ? `${occasionNoun(occasion)} ` : "";
  return `Buy ${count.toLocaleString("en-US")} ${noun}${what}${count === 1 ? "" : "s"} · ${dollars(cents)} · charged to your Thanks.io`;
}

/** The Pacific month a time falls in ("2026-12"). */
export const pacificMonth = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(d).slice(0, 7);
/** The Pacific month-day ("12-07"). */
export const pacificMd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", month: "2-digit", day: "2-digit" }).format(d);
export const pacificYear = (d: Date) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric" }).format(d));

/** This month's card spend: hand-sent and Full-auto alike, cancelled ones not counted. */
export function monthSpent(orders: { status: string; sentAt: string | null; estimateCents: number }[], now: Date): number {
  const m = pacificMonth(now);
  return orders.filter((o) => o.status === "sent" && o.sentAt && pacificMonth(new Date(o.sentAt)) === m).reduce((a, o) => a + (o.estimateCents || 0), 0);
}

/** Stop shows for a day after sending (Thanks.io takes it back only while it's still "Reviewing", about an hour). */
export const STOP_SHOWN_MS = 24 * 3_600_000;
