/**
 * lib/content/write-with-m8.ts — "Write it with M8" on a contact's page (D97):
 * the button, the ask box, what the draft says about itself, and the plain
 * drafts used without the AI. Every plain draft passes the same checks a
 * send does (a test runs them all).
 */
import type { Purpose } from "@/lib/contacts/store";

export const WRITE_TOPICS = ["birthday", "check_in", "thank_you", "market_update", "home_anniversary", "loan_update", "agent_check_in", "agent_thanks", "listing_help"] as const;
export type WriteTopic = (typeof WRITE_TOPICS)[number];

/** Quick picks: clients, then agents. Never anything of value for referrals. */
export const CLIENT_TOPICS: WriteTopic[] = ["birthday", "check_in", "thank_you", "market_update", "home_anniversary", "loan_update"];
export const AGENT_TOPICS: WriteTopic[] = ["agent_check_in", "agent_thanks", "listing_help"];

export const TOPIC_LABELS: Record<WriteTopic, string> = {
  birthday: "Birthday",
  check_in: "Check in",
  thank_you: "Thank you",
  market_update: "Market update",
  home_anniversary: "Home anniversary",
  loan_update: "Loan update",
  agent_check_in: "Check in",
  agent_thanks: "Thank you for working together",
  listing_help: "New listing help",
};

/** Which permission a quick pick needs: only a loan update is about their loan or account. */
export const TOPIC_PURPOSE: Record<WriteTopic, Purpose> = {
  birthday: "marketing",
  check_in: "marketing",
  thank_you: "marketing",
  market_update: "marketing",
  home_anniversary: "marketing",
  loan_update: "service",
  agent_check_in: "marketing",
  agent_thanks: "marketing",
  listing_help: "marketing",
};

/** What the model is told each pick is about (constants, written here). */
export const TOPIC_BRIEF: Record<WriteTopic, string> = {
  birthday: "Wish them a happy birthday. Warm and short. Nothing about their age.",
  check_in: "A friendly check-in: how they and the home are doing, and that the MLO is here if they have questions.",
  thank_you: "Thank them for trusting the MLO with their home loan.",
  market_update: "A short note that the housing market has been moving and the MLO is happy to talk through what it means for their home or plans. No rates, numbers or predictions.",
  home_anniversary: "Wish them a happy home anniversary and offer help if their plans for the home have changed.",
  loan_update: "A short note about their loan in process: the MLO is keeping an eye on it and they can reach out with any questions. No dates, figures or promises; the MLO adds specifics.",
  agent_check_in: "A friendly check-in with a real estate agent the MLO works with: how business is going, and that the MLO is around if their buyers have financing questions.",
  agent_thanks: "Thank the agent for working together on a recent transaction and say the MLO enjoyed it.",
  listing_help: "Offer to answer financing questions from buyers interested in the agent's new listing. Nothing of value and no paying for any marketing.",
};

/** A gate reason as a clause (the gate's reasons are sentences ending in a period). */
const clause = (s: string) => s.trim().replace(/[.\s]+$/, "");

export const writeCopy = {
  button: "Write it with M8",
  close: "Close",
  heading: "What's it about?",
  disclosure: "M8 is an AI. Your Marketing assistant writes a draft from what you pick or type here and their first name, never their numbers, rates or files. Nothing is sent: you read it, change what you like and press Send.",
  askLabel: "Or say it in your own words",
  askPlaceholder: "For example: congratulate them on finishing the kitchen",
  go: "Write the draft",
  working: "Writing…",
  undo: "Put back what I had",
  permissionHeading: "Permission right now",
  byM8: "Drafted by your Marketing assistant · check it before you send.",
  byTemplate: (why: string) => `A plain starting draft from your Marketing assistant (${why}). Check it and make it yours before you send.`,
  noAiWhy: "the AI isn't available right now",
  heldWhy: "M8's draft didn't pass the message checks",
  // D106: agents whose facts came from a vendor feed are written without AI.
  vendorWhy: "this agent came from your vendor feed, and vendor data never goes to AI",
  pickOrType: "Pick a topic or type a few words first.",
  failed: "That didn't work. Try again.",
  replaces: "The draft replaces what's in the boxes; you can put it back.",
  stop: (first: string) => `${first} said stop, so nothing is written or sent to them.`,
  held: "They're on hold (from a list you haven't released), so nothing is written or sent to them.",
  personal: (first: string) => `Reply to ${first} personally. Their latest message is one the Concierge stays out of, so M8 won't draft for them.`,
  noAddress: (channel: "email" | "text") => (channel === "email" ? "There's no email address for them." : "There's no phone number for them."),
  notAllowed: (channel: "email" | "text", purpose: Purpose, reason: string) => `${channel === "email" ? "Email" : "A text"} ${purpose === "service" ? "about their loan or account" : "with an offer or check-in"} isn't allowed for them right now: ${clause(reason)}. Nothing was written.`,
  refusedValue: "M8 won't write that: nothing of value is ever offered for referrals (RESPA section 8). Pick another topic.",
  refusedRate: "Rates stay out of messages M8 writes. Price it yourself, then call or write it by hand.",
  refusedTopic: (topic: string) => `M8 stays out of ${topic}. Write this one yourself.`,
  refusedOther: (why: string) => `M8 won't write that: it ${why}.`,
  permissionLine: (label: string, ok: boolean, reason: string | null) => `${label}: ${ok ? "allowed now" : `not now${reason ? ` (${clause(reason)})` : ""}`}`,
  purposeLabel: { service: "About their loan or account", marketing: "An offer or check-in" } as Record<Purpose, string>,
};

/** Plain drafts without the AI. `first` is their first name. Emails stay well under the 640-character send limit. */
export const WRITE_TEMPLATES: Record<WriteTopic, (first: string) => { subject: string; body: string; text: string }> = {
  birthday: (f) => ({
    subject: `Happy birthday, ${f}`,
    body: `Hi ${f},\n\nHappy birthday! I hope you have a great day and a good year ahead.\n\nIf anything comes up with your home or your plans, I'm always glad to help.`,
    text: `Hi ${f}, happy birthday! Hope you have a great day.`,
  }),
  check_in: (f) => ({
    subject: "Checking in",
    body: `Hi ${f},\n\nJust checking in to see how everything is going with you and the house.\n\nIf you're thinking about any projects or changes this year, or have a question about your loan, I'm here to help.`,
    text: `Hi ${f}, just checking in. How's everything with the house? If you have any questions, I'm here to help.`,
  }),
  thank_you: (f) => ({
    subject: "Thank you",
    body: `Hi ${f},\n\nThank you for trusting me with your home loan. It was a pleasure working with you.\n\nIf you ever have a question about your loan or your home, I'm glad to help.`,
    text: `Hi ${f}, thank you for trusting me with your home loan. It was a pleasure working with you.`,
  }),
  market_update: (f) => ({
    subject: "A quick note on the housing market",
    body: `Hi ${f},\n\nThe housing market has been moving lately, and I wanted to check in.\n\nIf you'd like to talk through what it means for your home or your plans, I'm happy to walk through it with you.`,
    text: `Hi ${f}, the housing market has been moving lately. If you'd like to talk through what it means for your home or plans, I'm happy to help.`,
  }),
  home_anniversary: (f) => ({
    subject: "Happy home anniversary",
    body: `Hi ${f},\n\nHappy home anniversary! I hope the house is treating you well.\n\nIf anything has changed with your plans for it, I'm happy to help.`,
    text: `Hi ${f}, happy home anniversary! Hope the house is treating you well.`,
  }),
  loan_update: (f) => ({
    subject: "Your loan",
    body: `Hi ${f},\n\nI wanted to give you a quick update: I'm keeping a close eye on your loan and will let you know as soon as there's news.\n\nIf you have any questions in the meantime, just reply or give me a call.`,
    text: `Hi ${f}, quick update: I'm keeping a close eye on your loan and will let you know as soon as there's news. Any questions, just reply.`,
  }),
  agent_check_in: (f) => ({
    subject: "Checking in",
    body: `Hi ${f},\n\nI hope business is going well. I wanted to check in and see how things are on your end.\n\nIf any of your buyers have financing questions, I'm always glad to talk them through their options.`,
    text: `Hi ${f}, hope business is going well. If any of your buyers have financing questions, I'm glad to help.`,
  }),
  agent_thanks: (f) => ({
    subject: "Thank you for working together",
    body: `Hi ${f},\n\nThank you for working together on our recent transaction. I enjoyed it, and I appreciate how smoothly it went on your side.\n\nI hope we get to work together again soon.`,
    text: `Hi ${f}, thank you for working together on our recent transaction. I enjoyed it and hope we get to do it again.`,
  }),
  listing_help: (f) => ({
    subject: "Your new listing",
    body: `Hi ${f},\n\nCongratulations on the new listing. If buyers who are interested in it have financing questions, I'm glad to talk them through their options.\n\nJust let me know.`,
    text: `Hi ${f}, congrats on the new listing. If interested buyers have financing questions, I'm glad to talk them through their options.`,
  }),
};
