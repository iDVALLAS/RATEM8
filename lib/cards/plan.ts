/**
 * lib/cards/plan.ts — D118 "one sentence → cards mailed". SERVER-ONLY.
 *
 * `assembleCards`: from a list in the loan officer's own book, the occasion's library words and a design from their
 * Thanks.io library, an order priced by Thanks.io (nothing charged). People who can't get a card are left out with the
 * reason; agents from a data vendor's or a state's file are never mailed by M8. No gifts, ever.
 *
 * `decideAndMaybeSend`: the switch (lib/cards/autopilot.ts). Ask me first (the default) = it waits, with an email
 * saying it's ready to review. Full-auto = inside the agreed budget with approved words it goes to Thanks.io on its
 * own (once: the send is keyed by the order), with an email that has Stop; anything else waits the same way.
 *
 * `runCardAutopilot`: the morning run, in the season's window, once per season per loan officer.
 */
import { z } from "zod";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { automationStore } from "@/lib/automations/store";
import { CONFIG } from "@/lib/config";
import { listsFor, peopleIn, type ListRef } from "@/lib/contacts/lists";
import { retrAgent } from "@/lib/agents/lists";
import { AGENT_VALUE } from "@/lib/concierge/write";
import { resendMail, type Mailer } from "@/lib/pilot/service";
import { CARD_STARTERS } from "./library";
import { cardStore, type CardKind, type CardOrder, type CardPlan, type PostcardSize, type Skipped } from "./store";
import { cardsOn } from "./thanks";
import { designsFor, MAX_CARDS, prepareCards, recipientFor, sendCards, stylesFor, thanksStatus } from "./service";
import {
  autoDecision,
  buyLine,
  CONSENT_VERSION,
  consentCovers,
  consentText,
  defaultCardSettings,
  dollars,
  GIFT_ASK,
  isCardMode,
  isOccasion,
  monthSpent,
  MONTHLY_MAX_CENTS,
  occasionNoun,
  pacificMd,
  pacificYear,
  PER_ORDER_MAX_CENTS,
  pickDesign,
  seasonKey,
  seasonOn,
  wordsApproved,
  type CardSettings,
  type Occasion,
} from "./autopilot";

const iso = (d: Date) => d.toISOString();
const base = () => CONFIG.siteUrl.replace(/\/$/, "");
export const orderUrl = (id: string) => `${base()}/mlo/cards?d=${encodeURIComponent(id)}`;
/** Assistants never spend: card orders and their switches are the loan officer's. */
export const canOrderCards = (u: Pick<User, "role" | "status">) => u.status === "active" && u.role !== "assistant";

// ---- Settings ----

export async function cardSettingsFor(user: Pick<User, "id">): Promise<CardSettings> {
  const s = await cardStore().settings(user.id).catch(() => null);
  return s ? { ...defaultCardSettings(user.id), ...s } : defaultCardSettings(user.id);
}

const SettingsInput = z.object({
  mode: z.string().refine(isCardMode),
  perOrderDollars: z.coerce.number().int().min(1).max(PER_ORDER_MAX_CENTS / 100),
  monthlyDollars: z.coerce.number().int().min(1).max(MONTHLY_MAX_CENTS / 100),
  listId: z.string().min(1).max(80),
  card: z.enum(["notecard", "4x6", "6x9"]),
  agree: z.boolean(),
});

/** Saves the switch, the budgets and who gets seasonal cards. Full-auto needs the agreement ticked (saved word for word). */
export async function saveCardSettings(user: User, raw: unknown, now = new Date()): Promise<{ ok: true; settings: CardSettings } | { ok: false; error: string }> {
  if (!canOrderCards(user)) return { ok: false, error: "Only the loan officer changes card orders." };
  const p = SettingsInput.safeParse(raw);
  if (!p.success) return { ok: false, error: `Enter a limit per order from $1 to ${dollars(PER_ORDER_MAX_CENTS)} and a monthly limit up to ${dollars(MONTHLY_MAX_CENTS)}.` };
  const x = p.data;
  const perOrderCents = x.perOrderDollars * 100;
  const monthlyCents = x.monthlyDollars * 100;
  if (monthlyCents < perOrderCents) return { ok: false, error: "The monthly limit can't be below the limit per order." };
  const lists = await listsFor(user);
  if (!lists.some((l) => l.id === x.listId)) return { ok: false, error: "Pick who gets the seasonal cards." };
  const old = await cardSettingsFor(user);
  const next: CardSettings = { ...old, mode: x.mode as CardSettings["mode"], perOrderCents, monthlyCents, listId: x.listId, kind: x.card === "notecard" ? "notecard" : "postcard", size: x.card === "notecard" ? null : x.card, updatedAt: iso(now) };
  if (next.mode === "auto") {
    if (x.agree) next.consent = { version: CONSENT_VERSION, text: consentText(perOrderCents, monthlyCents), at: iso(now), perOrderCents, monthlyCents };
    else if (!consentCovers(next)) return { ok: false, error: "To turn on Full-auto, tick the agreement under the limits." };
  }
  await cardStore().putSettings(next);
  await accountStore().audit({ at: iso(now), actor: user.email, action: "cards.autopilot", detail: { mode: next.mode, perOrderCents, monthlyCents, listId: next.listId, kind: next.kind, size: next.size, agreed: next.mode === "auto" && x.agree ? CONSENT_VERSION : null } });
  return { ok: true, settings: next };
}

// ---- Putting an order together ----

export type AssembleInput = { occasion: string; listId: string; card: string; ask?: string };
export type AssembleResult = { ok: true; order: CardOrder; sent: boolean } | { ok: false; error: string; skipped?: Skipped[] };

const cardOf = (card: string): { kind: CardKind; size: PostcardSize | null } => (card === "4x6" || card === "6x9" ? { kind: "postcard", size: card } : { kind: "notecard", size: null });
export const cardValue = (kind: CardKind, size: PostcardSize | null) => (kind === "notecard" ? "notecard" : size === "6x9" ? "6x9" : "4x6");

/** Words this loan officer bought cards with by their own hold (they've approved them). */
async function wordsSentBefore(userId: string): Promise<string[]> {
  const orders = await cardStore().ordersFor(userId, 100).catch(() => []);
  return orders.filter((o) => o.status === "sent" && o.sentBy !== "auto").map((o) => o.message);
}

export async function assembleCards(user: User, input: AssembleInput, now = new Date(), opts: { season?: string | null; list?: ListRef } = {}): Promise<AssembleResult> {
  if (!canOrderCards(user)) return { ok: false, error: "Only the loan officer orders cards." };
  const ask = String(input.ask ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (ask && GIFT_ASK.test(ask)) return { ok: false, error: "Cards only: M8 never adds a gift or a gift card, and nothing of value goes to real estate agents." };
  if (!isOccasion(input.occasion)) return { ok: false, error: "Pick the occasion." };
  const occasion: Occasion = input.occasion;
  const list = opts.list ?? (await listsFor(user)).find((l) => l.id === input.listId);
  if (!list) return { ok: false, error: "Pick who gets the cards." };
  const { kind, size } = cardOf(input.card);
  const starter = CARD_STARTERS.find((s) => s.id === occasion);
  if (!starter) return { ok: false, error: "Pick the occasion." };

  // The list, live, in the loan officer's own book.
  const everyone = (await peopleIn(user, list.rule, 5_000, now)).filter((c) => c.ownerUserId === user.id);
  if (!everyone.length) return { ok: false, error: `Nobody is on "${list.name}" right now.` };
  const preSkipped: Skipped[] = [];
  const mailable: string[] = [];
  for (const c of everyone) {
    const name = [c.firstName, c.lastName].filter(Boolean).join(" ") || "(no name)";
    const why = retrAgent(c) ? "from a data vendor's or a state's file: M8 doesn't mail them (pick them yourself)" : c.locked ? "on hold (a previous employer's list)" : c.noMail ? "asked for no cards by mail" : !recipientFor(c) ? "no full mailing address" : null;
    if (why) preSkipped.push({ contactId: c.id, name, reason: why });
    else mailable.push(c.id);
  }
  if (!mailable.length) return { ok: false, error: `Nobody on "${list.name}" can get a card: they're missing mailing addresses or asked for no mail.`, skipped: preSkipped };
  const agents = everyone.some((c) => c.kind === "agent");
  if (agents && AGENT_VALUE.test(starter.message)) return { ok: false, error: "Those words offer something of value to agents, so M8 won't use them." };

  const [designs, styles] = await Promise.all([designsFor(user, kind, size, now), stylesFor(user, now)]);
  if (!designs.ok) return { ok: false, error: designs.error };
  const pick = pickDesign(designs.value, occasion);
  if (!pick) return { ok: false, error: `Add a ${kind === "notecard" ? "notecard" : "postcard"} design in your Thanks.io library first (Image Templates), then ask again.` };

  const plan: CardPlan = { occasion, listId: list.id, listName: list.name.slice(0, 60), season: opts.season ?? null, ask, auto: "review", reason: "", designFits: pick.fits, over: Math.max(0, mailable.length - MAX_CARDS) };
  const r = await prepareCards(user, { kind, size, designId: pick.design.id, designImage: pick.design.image, styleId: styles.ok ? styles.value[0]?.id ?? null : null, message: starter.message, contactIds: mailable.slice(0, MAX_CARDS), plan, preSkipped: preSkipped.slice(0, 400) }, now);
  if (!r.ok) return r;
  await accountStore().audit({ at: iso(now), actor: opts.season ? "cards-autopilot" : user.email, action: "cards.assemble", detail: { order: r.order.id, listId: list.id, occasion, count: r.order.contactIds.length, estimateCents: r.order.estimateCents, season: opts.season ?? null } });
  return decideAndMaybeSend(user, r.order, now);
}

/** Full-auto's check, then either the send (once) or "waiting for you" with the plain reason. */
export async function decideAndMaybeSend(user: User, order: CardOrder, now: Date): Promise<AssembleResult> {
  const settings = await cardSettingsFor(user);
  const orders = await cardStore().ordersFor(user.id, 200).catch(() => []);
  const spent = monthSpent(orders, now);
  const d = autoDecision(settings, { estimateCents: order.estimateCents, wordsApproved: wordsApproved(order.message, CARD_STARTERS.map((s) => s.message), await wordsSentBefore(user.id)), gift: false, monthSpentCents: spent, testMode: order.testMode });
  const plan = order.plan!;
  if (d.go) {
    const sent = await sendCards(user, order.id, now, { auto: { maxCents: Math.min(settings.perOrderCents, settings.monthlyCents - spent) } });
    if (sent.ok) {
      const after = (await cardStore().order(order.id)) ?? order;
      return { ok: true, order: after, sent: true };
    }
    const waiting = { ...order, plan: { ...plan, auto: "review" as const, reason: `Full-auto couldn't send it: ${sent.error}` } };
    if ((await cardStore().order(order.id))?.status === "draft") await cardStore().putOrder(waiting);
    return { ok: true, order: waiting, sent: false };
  }
  const waiting: CardOrder = { ...order, plan: { ...plan, auto: "review", reason: settings.mode === "auto" ? d.reason : "" } };
  await cardStore().putOrder(waiting);
  return { ok: true, order: waiting, sent: false };
}

// ---- The morning run ----

export type AutopilotOutcome = "off" | "none" | "claimed" | "review" | "sent" | "failed";

/** In a season's window, once per season: M8 puts the seasonal order together, then the switch decides. */
export async function runCardAutopilot(user: User, now = new Date(), mail: Mailer = resendMail): Promise<AutopilotOutcome> {
  if (!cardsOn() || !canOrderCards(user)) return "off";
  const settings = await cardSettingsFor(user);
  if (settings.mode === "off") return "off";
  const md = pacificMd(now);
  const occasion = seasonOn(md);
  if (!occasion) return "none";
  if (!(await thanksStatus(user)).connected) return "off";
  const season = seasonKey(occasion, md, pacificYear(now));
  const claimed = await automationStore().claim({ key: `cards:season:${user.id}:${season}`, ownerUserId: user.id, recipeId: "cards_season", contactId: null, loanId: null, outcome: "planned", at: iso(now) });
  if (!claimed) return "claimed";
  const lists = await listsFor(user);
  const list = lists.find((l) => l.id === settings.listId) ?? lists.find((l) => l.id === "d-past");
  const noun = occasionNoun(occasion);
  const r = list ? await assembleCards(user, { occasion, listId: list.id, card: cardValue(settings.kind, settings.size) }, now, { season, list }) : ({ ok: false, error: "The list for seasonal cards is gone. Pick one on Cards by mail." } as const);
  if (!r.ok) {
    await mail({ to: user.email, subject: `M8 couldn't put your ${noun} cards together`, text: [`M8 tried to put your ${noun} cards together this morning and stopped: ${r.error}`, "", `Open Cards by mail: ${base()}/mlo/cards#ask`, "", "Nothing was bought."].join("\n") }).catch(() => false);
    return "failed";
  }
  await mail({ ...(r.sent ? sentNotice(r.order) : reviewNotice(r.order)), to: user.email }).catch(() => false);
  return r.sent ? "sent" : "review";
}

/** The email for an order waiting for the loan officer: counts and the price only (no names). */
export function reviewNotice(o: CardOrder): { subject: string; text: string } {
  const noun = o.plan ? occasionNoun(o.plan.occasion) : "";
  return {
    subject: `Your ${noun} cards are ready to review`,
    text: [
      `M8 put your ${noun} cards together: ${o.contactIds.length} to "${o.plan?.listName ?? "your list"}", ${dollars(o.estimateCents)} (priced by Thanks.io; nothing was charged).`,
      o.plan?.reason ? `It's waiting for you because: ${o.plan.reason}` : "",
      "",
      `Review the card and the people, change anything, then hold to buy: ${orderUrl(o.id)}`,
    ].filter((x) => x !== "").join("\n"),
  };
}

/** The email after Full-auto sent an order: the price and Stop (Thanks.io takes it back only while it's still reviewing). */
export function sentNotice(o: CardOrder): { subject: string; text: string } {
  const noun = o.plan ? occasionNoun(o.plan.occasion) : "";
  return {
    subject: `${o.contactIds.length} ${noun} cards went to Thanks.io`,
    text: [
      `Full-auto sent your ${noun} cards: ${o.contactIds.length} to "${o.plan?.listName ?? "your list"}", ${dollars(o.estimateCents)} from your Thanks.io account.`,
      o.testMode ? "Your Thanks.io account is in test mode, so Thanks.io cancels them instead of mailing." : "",
      "",
      `Stop them (Thanks.io can take them back for about an hour): ${orderUrl(o.id)}`,
      "",
      "You turned on Full-auto for cards on Cards by mail. Turn it off there any time.",
    ].filter((x) => x !== "").join("\n"),
  };
}

/** Orders M8 put together that wait for the loan officer (two weeks at most). */
export async function waitingForYou(user: Pick<User, "id">, now = new Date()): Promise<CardOrder[]> {
  const orders = await cardStore().ordersFor(user.id, 50).catch(() => []);
  return orders.filter((o) => o.status === "draft" && o.plan && now.getTime() - Date.parse(o.createdAt) < 14 * 86_400_000);
}

/** The morning email's line: "Your holiday cards are ready to review: 112 cards, $228.48." + the link. */
export async function cardDigestLine(user: User, now = new Date()): Promise<string> {
  const w = (await waitingForYou(user, now))[0];
  if (!w) return "";
  return `Your ${occasionNoun(w.plan!.occasion)} cards are ready to review: ${w.contactIds.length} cards, ${dollars(w.estimateCents)}. ${orderUrl(w.id)}`;
}

/** The hold's one line for an order. */
export const orderBuyLine = (o: CardOrder) => buyLine(o.radius ? o.radius.found : o.contactIds.length, o.kind, o.size, o.plan?.occasion ?? null, o.estimateCents);
