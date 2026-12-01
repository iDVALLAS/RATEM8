/**
 * lib/content/my-links.ts — the words for a loan officer's own links on Getting started (D100): booking link,
 * secure application or document upload link, and phone. Client-safe: no data, no secrets.
 */
import type { LinkField } from "@/lib/registry/links";

export const MY_LINKS = {
  fields: {
    calendly: { label: "Booking link", box: "Your booking link (https://)", hint: "Your Calendly or other scheduling page. Clients, your client pages and M8 offer it to book time with you.", placeholder: "https://calendly.com/your-name" },
    applicationUrl: { label: "Application link", box: "Your secure application or document upload link (https://)", hint: "Your borrower portal (for example ARIVE). Application texts and document requests point here.", placeholder: "https://" },
    phone: { label: "Phone", box: "Your direct phone", hint: "Shown where clients can call you, like the Call button in M8 chat.", placeholder: "206-555-0100" },
  } satisfies Record<LinkField, { label: string; box: string; hint: string; placeholder: string }>,
  notSet: "Not set yet",
  add: (label: string) => `Add your ${label.toLowerCase()}`,
  edit: "Edit",
  editLabel: (label: string) => `Edit your ${label.toLowerCase()}`,
  save: "Save",
  cancel: "Cancel",
  clear: "Use the default",
  clearNote: "Leave the box empty and save to go back to the one set for you when the site was built.",
  savedHere: "Set by you here",
  fromBuild: "Set for you when the site was built",
  saved: (label: string) => `Saved your ${label.toLowerCase()}. New messages, your client pages and M8 use it now.`,
  savedPublicLive: "LoanM8.com shows it to borrowers matched to you within a minute.",
  savedPublicLater: "LoanM8.com's general booking button keeps the link it was built with until borrowers are matched to loan officers there.",
  intro: "Your booking link, application link and phone are yours to change: press Edit on any of them. Your name, NMLS ID, licenses and sponsor come from your NMLS record, so if one of those is wrong, report it and the owner fixes it.",
  publicLive: "Where these show: your messages, your client pages, M8 in Command Center, and LoanM8.com for borrowers matched to you (within a minute of saving).",
  publicLater: "Where these show: your messages, your client pages and M8 in Command Center, right away. On LoanM8.com, borrowers aren't matched to a loan officer yet, so its booking buttons keep the general link the site was built with; yours shows there once matching is on.",
  assistant: "These are the loan officer's own links; only they can change them.",
  ownerRouting: "Loan officer matching on LoanM8.com is off. To show each loan officer's own links there, set MLO_ROUTING to true in the hosting settings and redeploy (launch checklist, step 6).",
  reportWrong: "Something else wrong? Report it",
  errors: {
    https: "Links must start with https://",
    phone: "Enter a 10-digit phone number.",
    signIn: "Sign in with your email to change your links.",
    assistant: "Only the loan officer can change their own links.",
    noRecord: "Your account isn't linked to a loan officer record yet. Ask the owner to link it on People & roles.",
    check: "Check the link and try again.",
  },
};
