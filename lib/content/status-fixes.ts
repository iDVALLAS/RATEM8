/**
 * lib/content/status-fixes.ts — the words beside every "not set" or "not on" status in Command Center (D100):
 * the fix right where the status is. Client-safe: no data, no secrets. Owner-only technical text is under keys that
 * start with `owner` (app/mlo/plain-language.test.ts skips them).
 */

export const FIX = {
  setUp: "Set it up",
  fixThis: "Fix this",
  askOwner: "Ask the owner to turn this on",
  askMessage: (what: string) => `Please turn on ${what} for Command Center. I saw it marked as not on yet.`,
  copySteps: "Copy the steps",
  copied: "Copied.",
  selected: "Selected: press copy on your keyboard.",
  ownerOnly: "Only the owner can turn this on.",
};

/** "What works right now" on Getting started (lib/pilot/service.ts liveStatus): each off line's fix. */
export type LiveKey = "db" | "email" | "ai" | "texting" | "dictation" | "recruit" | "production";
export const LIVE_FIX: Record<LiveKey, { what: string; href?: string; label?: string; ownerSteps?: string[] }> = {
  db: { what: "saving work (the database)", ownerSteps: ["Add a Neon database to the project from the hosting dashboard's Storage tab; it sets DATABASE_URL for you.", "Redeploy."] },
  email: { what: "email sending", ownerSteps: ["Add RESEND_API_KEY (Sensitive), LOANM8_FROM_EMAIL (a verified sending address) and MLO_NOTIFICATION_EMAIL in the hosting settings.", "Redeploy. The launch checklist has the details (step 1, Email)."] },
  ai: { what: "AI help", ownerSteps: ["Add CC_ANTHROPIC_API_KEY (Sensitive), Command Center's own AI key, in the hosting settings.", "Redeploy. The launch checklist has the details (step 1, AI for Command Center)."] },
  texting: { what: "texting", href: "/mlo/text-setup", label: "Set up texting for your company", ownerSteps: ["Open Texting setup and register the company, or add the Twilio keys from the launch checklist (step 1, Texting).", "Texts start once the carriers approve the company's campaign."] },
  dictation: { what: "dictation (talking instead of typing)", ownerSteps: ["Add CC_GOOGLE_CLOUD_API_KEY (Sensitive) with Speech-to-Text on, in the hosting settings.", "Redeploy. The launch checklist has the details (step 1, Voice and the mic)."] },
  recruit: { what: "recruiting credit", ownerSteps: ["After counsel clears the membership plan, set RECRUIT_REWARDS to true in the hosting settings.", "Redeploy."] },
  production: { what: "the production share", ownerSteps: ["After counsel and the sponsoring company approve it, set PRODUCTION_OVERRIDE to true in the hosting settings.", "Redeploy."] },
};

/** A not-on-yet card (app/mlo/NotOnYet.tsx): what a loan officer asks the owner to turn on. */
export const NOT_ON_WHAT: Record<string, string> = {
  texting: "texting for my company",
  videos: "video messages",
  voicemail: "voicemail drops",
  cards: "cards by mail",
  mailbox: "connecting my own Gmail or Microsoft 365",
  clientpage: "client pages",
};

/** Other statuses' fixes. */
export const STATUS_FIX = {
  clientPage: { href: "/mlo/setup-help?topic=clientpage", label: "Set it up with the assistant" },
  membership: { what: "my membership (area and fee)" },
  receipts: { label: "Add the receipts", href: "/mlo/expenses#tell" },
  campaignField: {
    bookingLink: { line: "Your booking link isn't set, so steps that use it are skipped.", label: "Add your booking link", href: "/mlo/welcome#booking-link" },
    myPhone: { line: "Your phone isn't set, so steps that use it are skipped.", label: "Add your phone", href: "/mlo/welcome#phone" },
  },
  template: { bookingLink: "Your booking link isn't set: set it once and every template fills it in", myPhone: "Your phone isn't set: set it once and every template fills it in" },
  launchLinks: { set: "Set in Command Center", label: "Set them on Getting started", href: "/mlo/welcome#details" },
};
