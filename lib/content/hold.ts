/**
 * lib/content/hold.ts — the words of tap-and-hold (D104): the hold button's labels, the one-time tip, the
 * "Sending in 5s… Undo" line, the preview sheet's parts, and the quick tutorials ("i") beside each page's
 * main actions. Client-safe (no server imports).
 */

export const HOLD_COPY = {
  // The hold button always says what holding does.
  label: { send: "Hold to send", approve: "Hold to approve", delete: "Hold to delete", allow: "Hold to allow", add: "Hold to add", on: "Hold to turn on", disconnect: "Hold to disconnect", remove: "Hold to remove" },
  sendAll: (n: number) => `Hold to send all ${n}`,
  approveAll: (n: number) => `Hold to approve all ${n}`,
  addN: (n: number) => `Hold to add ${n}`,
  holding: "Hold…",
  keepHolding: "Keep holding",
  /** A tap that let go too soon. */
  tooShort: "Press and hold for a second. It fills up, then it goes.",
  writeFirst: "Write a message first",
  blocked: "Can't send this one",
  notYet: "Not allowed yet",
  readFirst: "Read it first",
  busy: "Sending…",
  ticksFirst: "Finish the steps above first",
  /** The plain button for keyboards and screen readers (visible when it has focus). */
  plainSend: "Send it (no hold)",
  plainApprove: "Approve it (no hold)",
  plainDelete: "Delete it (no hold)",
  plainDo: "Do it (no hold)",

  tip: {
    title: "First time?",
    body: "Press and hold the button for a second. It fills, then goes. You get 5 seconds to undo.",
    ok: "Got it",
  },

  // After the hold: nothing goes out for 5 seconds.
  toast: {
    sending: (s: number) => `Sending in ${s}s…`,
    deleting: (s: number) => `Deleting in ${s}s…`,
    approving: (s: number) => `Approving in ${s}s…`,
    working: (s: number) => `Going in ${s}s…`,
    undo: "Undo",
    undone: "Undone. Nothing went out.",
    undoneDelete: "Undone. Nothing was deleted.",
    undoneOther: "Undone. Nothing changed.",
    running: "Working…",
    failed: "That didn't work. Nothing went out. Try again.",
  },
  /** In every preview: the 5-second wait lives on this page. */
  delayNote: "After the hold, nothing goes out for 5 seconds, so you can undo. Close this page in those 5 seconds and nothing is sent.",
  delayNoteDelete: "After the hold, nothing is deleted for 5 seconds, so you can undo. Close this page in those 5 seconds and nothing is deleted.",
  cantUndo: "After those 5 seconds it can't be undone.",

  sheet: {
    close: "Close",
    by: { m8: "Written by M8, an AI. Read it before you send.", template: "Written from a template.", automation: "Written from your loan update recipe.", you: "Your words." },
    why: (w: string) => `Why: ${w}`,
    edit: "The message",
    subject: "Subject",
    channel: "How it goes",
    text: "Text",
    email: "Email",
    purpose: "What it's about",
    purposes: { service: "About their loan or account", marketing: "An offer or check-in" },
    ok: (what: string) => `OK to ${what}`,
    okText: "OK to text",
    okEmail: "OK to email",
    notOk: (why: string) => `Not allowed now: ${why}`,
    fixIt: "Fix it",
    segments: "Text segments",
    putBack: "Put back what I had",
    skip: "Skip this draft",
    notThisTime: "Not this time",
    loading: "Getting the draft…",
    loadFailed: "Couldn't get a draft. Open their page to write one.",
    openPage: "Open their page",
    noDraft: "Nothing to send to them from here.",
    textingOff: "Texting isn't connected, so text them from their page (Text from my phone).",
    textFoot: "Your first text, and every offer, ends with who it's from and “Reply STOP to opt out.”",
    emailFoot: "Your email signature and the required footer are added under it.",
    blanks: (list: string) => `It still has blanks: ${list}. Fill them in to send.`,
    toLabel: "To",
    addTo: "Add their email address.",
  },

  compose: { preview: "Preview and send" },

  batch: {
    review: (n: number) => `Review all ${n}`,
    title: (n: number) => `${n} drafts`,
    sub: "Each one is checked against your contact rules, one person at a time, when it goes out.",
    endNote: "That's all of them.",
    sent: (sent: number, of: number) => `Sent ${sent} of ${of}.`,
    stayed: (n: number, why: string) => `${n} stayed on your desk: ${why}`,
  },

  results: {
    sent: (first: string) => (first ? `Sent to ${first}.` : "Sent."),
    emailed: (first: string) => (first ? `Emailed ${first}. Replies go to your inbox.` : "Emailed. Replies go to your inbox."),
    skipped: "Skipped. It's off your desk.",
    approved: "Approved.",
    deleted: "Deleted.",
    removed: "Removed.",
    disconnected: "Disconnected.",
    done: "Done.",
  },
} as const;

/** The quick tutorials ("i") for tap-and-hold and each page's main actions (D104, owner 2026-12-02). */
export const HOLD_TIPS = {
  hold: {
    label: "How tap and hold works",
    title: "Tap, read, then hold",
    lines: [
      "Anything that reaches a person or can't be taken back (send, approve, allow, delete) opens a preview first.",
      "Read the words. You can change them, pick text or email, or skip it.",
      "Then press and hold the button for a second. It fills up, then goes.",
      "Nothing goes out for 5 seconds after that, so Undo can take it back. On a computer, Enter on the button works too.",
      "If your contact rules say no, the button is grey and the preview says why, with a link to fix it.",
    ],
  },
  reach: {
    label: "How Who to reach works",
    title: "Who to reach",
    lines: [
      "Today's people, most important first, each with one reason.",
      "The arrow button opens a draft for them. A dot means one is already written. Read it, then hold to send.",
      "Loan deadlines open the loan instead: opening a page never sends anything.",
    ],
  },
  desk: {
    label: "How drafts work",
    title: "Drafts for you",
    lines: [
      "Your Concierge writes these; nothing goes out until you send it.",
      "Tap a draft to read it, change it, switch to email, ask M8 for another version, or skip it.",
      "Review all opens every draft in one list, then one hold sends them all. Each person is still checked against your contact rules.",
    ],
  },
  compose: {
    label: "How sending works here",
    title: "Writing to them",
    lines: [
      "Write your message, or let M8 write one: it fills the box and sends nothing.",
      "Preview and send shows exactly what goes, with your sign-off or signature and whether your contact rules allow it.",
      "Hold the button in the preview to send. You get 5 seconds to undo.",
    ],
  },
  inbox: {
    label: "How replying works",
    title: "Replying",
    lines: [
      "Done and Snooze only tidy your inbox; they never send anything.",
      "The Concierge's draft, or your own reply, opens a preview first. Hold to send.",
    ],
  },
  calls: {
    label: "How the call session works",
    title: "Call session",
    lines: [
      "Call opens your phone and logs the call. Pick what happened to move to the next person.",
      "No answer? The message button beside Call writes a text instead: read it, then hold to send.",
      "“Asked not to be contacted” and “Wrong number” record a stop right away (stops are always one tap).",
    ],
  },
  contacts: {
    label: "How the Call and Text buttons work",
    title: "Call and Text",
    lines: [
      "Call checks your contact rules, logs it, then opens your phone.",
      "Text opens a preview right here: write it or let M8 write it, then hold to send.",
    ],
  },
  loa: {
    label: "How approving LOA emails works",
    title: "Waiting for your OK",
    lines: [
      "Tap an email to read it, check who it goes to, and change it.",
      "Hold to send. A letter that still has blanks can't be sent until they're filled in.",
      "Not this time sets it aside. Stop on anything going out on its own is always one tap.",
    ],
  },
  moves: {
    label: "How sending a move works",
    title: "Your assistants' messages",
    lines: [
      "Each message opens a preview with its words and who it goes to.",
      "Hold to send. Every message still goes through your contact rules.",
      "Not now sets it aside.",
    ],
  },
  playbooks: {
    label: "How approving a playbook works",
    title: "Approving a playbook",
    lines: [
      "Tap a playbook to read its words, edit them, ask M8 for new versions, or preview it with a real name.",
      "Hold to approve that exact wording. Your team can then send it when it fits, through your contact rules.",
      "Take back stays one tap.",
    ],
  },
  campaign: {
    label: "How turning a campaign on works",
    title: "Turning it on",
    lines: [
      "Turn it on shows what would go out first, and holds it back if texting or email isn't ready.",
      "The + adds people from a list, tag, import or group: only people your rules allow go in.",
      "Pause and Take out stay one tap. Deleting needs a red hold.",
    ],
  },
  deletes: {
    label: "How deleting works",
    title: "Deleting",
    lines: [
      "Delete opens a preview that says what goes and what stays.",
      "Hold the red button for a second and a half. Nothing is deleted for 5 seconds, so Undo can still stop it.",
      "Where you're asked to type a word or tick a box, that comes first.",
    ],
  },
} as const;

export type HoldTipKey = keyof typeof HOLD_TIPS;

/** D104: a campaign's Turn it on, Add people and Delete previews. */
export const campaignHoldCopy = {
  on: {
    button: "Turn it on",
    label: "Turn it on: opens a preview of what goes out first",
    title: (name: string) => `Turn on “${name}”`,
    sub: (people: number, steps: number) => `${people} ${people === 1 ? "person" : "people"} · ${steps} ${steps === 1 ? "step" : "steps"}`,
    first: (channel: string, wait: number) => `First up${wait ? ` after ${wait} ${wait === 1 ? "day" : "days"}` : ""}: ${channel === "task" ? "a task for you" : `a ${channel === "email" ? "email" : "text"}`} to each person in it.`,
    checked: "Each step is checked against your contact rules when it goes out; a step someone can't get is skipped, with the reason shown here.",
    notReady: (text: boolean, email: boolean, none: boolean) => `${none ? "Nothing can go out yet" : "Some steps would be skipped"}: ${[text ? "texting isn't connected" : "", email ? "email isn't set up" : ""].filter(Boolean).join(" and ")}.`,
    fixText: "Set up texting",
    fixEmail: "Connect email",
  },
  add: {
    label: "Add people: opens a preview",
    title: (name: string) => `Add people to “${name}”`,
    sub: "Pick who, then hold to add them.",
    note: "People already in it aren't added twice. Only people your contact rules allow for this campaign's messages go in, and every step is checked again when it goes out.",
  },
  del: {
    title: "Delete this campaign",
    stays: "Messages already sent stay on each person's page.",
    label: (name: string) => `Delete the campaign “${name}”: opens a preview`,
    confirm: (name: string) => `Delete “${name}”?`,
    what: "Everyone in it is taken out. Messages already sent stay on each person's page.",
  },
} as const;
