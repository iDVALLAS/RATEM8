/**
 * lib/content/email-photo.ts — a photo inside an email (D122): the words on the "Add a photo" control used on a
 * contact's email box and on Email a list. Nothing here is sent to anyone.
 */
export const emailPhotoCopy = {
  add: "Add a photo",
  change: "Change photo",
  remove: "Remove photo",
  working: "Getting the photo ready…",
  alt: "What's in the photo? (optional)",
  altPh: "e.g. The front of the house on Maple Street",
  altNote: "Read aloud to people who can't see pictures, and shown when a mail app hides them.",
  shows: "Shows inside the email, under your message and above your signature.",
  rules: "The checks read your words, not words inside a picture, so leave rates, prices and payments out of photos. Photos of people in marketing fall under fair-housing advertising rules: a home, a neighborhood, you or your team is the safe choice.",
  privacy: "Shrunk on your device first; the phone's location and other details stored with the picture are left behind.",
  unreadable: "That picture couldn't be read. Try a JPEG or PNG photo.",
  tooBig: "That picture is too large even after shrinking. Try a smaller one.",
  failed: "The photo didn't upload. Try again.",
  imgAlt: "The photo in your email",
} as const;
