/**
 * lib/content/card-plan.ts — the words for D118 "one sentence → cards mailed" on Cards by mail.
 * Plain, calm, no pressure. Money is only ever the loan officer's own Thanks.io account.
 */
export const CARD_PLAN = {
  ask: {
    title: "Ask M8 to put a mailing together",
    lead: "Say who and what, like \"mail holiday cards to my agent list\". M8 builds the list from your own contacts, uses the card library's words with your NMLS sign-off, picks a design from your Thanks.io library and gets the exact price. Nothing is bought until you hold to buy.",
    words: "In your words (optional)",
    placeholder: "Mail holiday cards to my agent list",
    occasion: "Occasion",
    who: "Who gets them",
    card: "Card",
    whoUnsure: "Pick who: your words didn't name a list.",
    go: "Put it together",
    goAuto: "Full-auto is on: if it fits your limits and the words are approved, it goes to Thanks.io right away and you get an email with Stop.",
    noGifts: "Cards only. M8 never adds a gift or a gift card.",
  },
  cards: { notecard: "Notecard (handwritten style)", "4x6": "4 × 6 postcard", "6x9": "6 × 9 postcard" } as Record<string, string>,
  waiting: {
    title: "Ready to review",
    line: (noun: string, n: number, price: string, list: string) => `${noun ? `${noun[0].toUpperCase()}${noun.slice(1)} cards` : "Cards"}: ${n} to "${list}", ${price}`,
    open: "Review",
  },
  review: {
    byM8: (ask: string) => (ask ? `Put together by M8 from your words: "${ask}".` : "Put together by M8 for the season."),
    why: (reason: string) => `Waiting for you: ${reason}`,
    design: "M8 picked the first design in your library (none had a name that fits the occasion). Pick another on the Cards page if you like.",
    over: (n: number) => `${n.toLocaleString("en-US")} more people on the list have an address; an order holds 500. Send this one, then ask again for the rest.`,
    repriced: "Thanks.io priced it again just now (the earlier price was over 30 minutes old).",
    change: "Change the card, the words or the people",
  },
  sent: {
    title: (n: number) => `${n.toLocaleString("en-US")} card${n === 1 ? "" : "s"} sent to Thanks.io`,
    byAuto: "Full-auto sent these inside your limits.",
    stop: "Stop these cards",
    stopNote: "Thanks.io takes an order back and returns the credits only while it's still being reviewed, about an hour after it's sent.",
    cancelled: "Stopped. Thanks.io took this order back.",
  },
  auto: {
    title: "M8 and your card orders",
    lead: "In each card season (Thanksgiving, the holidays, the new year) M8 puts an order together for you. Choose what happens next.",
    modes: {
      approve: { label: "Ask me first", sub: "M8 puts it together and emails you. You review it, change anything, and hold to buy. (Recommended)" },
      auto: { label: "Full-auto", sub: "Inside your limits, with approved words, it goes to Thanks.io on its own and you get an email with Stop. Anything else waits for you." },
      off: { label: "Off", sub: "M8 doesn't put card orders together on its own. You can still ask it." },
    },
    who: "Who gets seasonal cards",
    card: "Card",
    perOrder: "Most one order may cost ($)",
    monthly: "Most card orders may cost in a month ($)",
    agree: "I agree:",
    agreed: (at: string) => `You agreed to these limits on ${at}.`,
    spent: (spent: string, cap: string) => `This month so far: ${spent} of ${cap}.`,
    save: "Save",
    gifts: "Gifts and gift cards are never part of Full-auto (or of any card order M8 makes), and the paid email-to-address lookup stays off.",
  },
} as const;
