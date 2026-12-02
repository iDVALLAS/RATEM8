import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * D104 (owner, 2026-12-02: "don't lose any functionality"): every card and composer that moved into a tap-and-hold
 * preview still offers what it did before, inside the preview: Edit, Skip / Not this time, text or email, why this
 * person, segments, the signature/footer line, M8's other versions, and each old action stays wired as the no-JS
 * fallback. Stops, Text from my phone, call logging and settings saves stay plain taps.
 */
const read = (p: string) => readFileSync(p, "utf8");
const has = (src: string, ...needles: (string | RegExp)[]) => {
  for (const n of needles) expect(src, String(n)).toMatch(typeof n === "string" ? new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : n);
};

describe("the shared preview keeps every draft and composer part", () => {
  const send = read("app/mlo/hold/SendPreview.tsx");
  it("channel choice, why, who wrote it, segments, footer, edit box, M8 versions with put back, Skip, plain button", () => {
    has(send, "cc-pv__chan", "aria-pressed", "H.sheet.why(", "H.sheet.by[", "segmentLabel(", "spec?.foot", '<textarea', "WriteWithM8", "H.sheet.putBack", "skip.label", "HoldBar", "plainLabel={H.plainSend}");
  });
  it("a blocked send shows the reason and its fix, and only a hold or the plain button submits", () => {
    has(send, "block.reason", "block.fix", "if (!armed.current) return", "holdState(");
  });
});

describe("each place keeps what it did", () => {
  it("Home: the call/text pill stays; a draft button beside it", () => {
    const s = read("app/mlo/page.tsx");
    has(s, "cc-row__go", "HomeDraftButton", "cardTopic(card, c)", 'me.role !== "assistant"', "Call session");
  });

  it("Concierge desk: approve, approve by email, skip, approve all, edit and M8 versions in the preview", () => {
    const s = read("app/mlo/concierge/page.tsx");
    has(s, "approveDraftNowAction.bind(null, d.id)", "approveAction", "approveEmailAction", "skipDraftNowAction", "dismissAction", "BatchPreview", "approveAllAction.bind(", "writeWithM8Action.bind(null, d.contactId", "taskDoneAction", "keepAction", "forgetFromDeskAction", "sweepAction", "settingsAction");
  });

  it("a contact's page: the suggestion, both composers (Write it with M8, Text from my phone), stops and the delete", () => {
    const s = read("app/mlo/contacts/[id]/page.tsx");
    has(s, "approveHereAction.bind(null, c.id)", "skipHereAction.bind(null, c.id)", "sendTextAction", "sendEmailAction", 'formId="compose-text"', 'formId="compose-email"', "<WriteWithM8", "<PhoneText", "phoneStopAction", "contactRepliedAction", "deleteContactAction", "deleteContactNowAction.bind(null, c.id)", "ConfirmHold", "remindAction", "campaignAddAction", "dialAction");
  });

  it("Inbox: Done, Snooze, the draft (approve, skip), Draft a reply for me, both replies, Text from my phone", () => {
    const s = read("app/mlo/inbox/page.tsx");
    has(s, "doneAction", "snoozeAction", "unsnoozeAction", "notDoneAction", "approveDraftAction.bind(null, c.id, tab, draft.id)", "skipDraftAction.bind(null, c.id, tab, draft.id)", "draftReplyAction", "replyTextAction", "replyEmailAction", "inboxReplyNowAction", "<PhoneText");
  });

  it("call session: Call, Build their script and every call result stay; Text instead is added", () => {
    const s = read("app/mlo/calls/page.tsx");
    has(s, "tel:", "buildScriptAction", "CALL_RESULTS.map", "logCallAction", 'mode="calltext"');
  });

  it("Contacts list: Call, Text (a preview when texting is on, else their page), the bulk bar", () => {
    const s = read("app/mlo/contacts/ContactsTable.tsx");
    has(s, "dialAction", "<TextButton", "#compose-text", "bulkContactsAction", 'value="delete"');
  });

  it("LOA: Approve, Edit, Not this time in the preview; Stop and Send in 15 minutes stay plain", () => {
    const s = read("app/mlo/loa/page.tsx");
    has(s, "approveLoaDraft.bind(null, loanId, d.id)", "notThisTimeAction.bind(null, loanId, d.id)", "loaSkipNowAction", "#drafts", "stopQueuedAction", "sendSoonAction", "removeOverlayAction", "addOverlayAction");
    const panel = read("app/mlo/loa/LoaPanel.tsx");
    has(panel, "sendDraftAction.bind(null, loan.id, d.id)", "discardDraftAction.bind(null, loan.id, d.id)", "loaSendNowAction.bind(null, loan.id, d.id)", "makeDraftAction", "stopQueuedAction");
  });

  it("AI assistants: Send / Send now in a preview, Not now, Done, gifts and the playbook link", () => {
    const s = read("app/mlo/agents/page.tsx");
    has(s, "sendDraftAction.bind(null, m.id)", "moveSendNowAction.bind(null, m.id)", "moveDismissAction", "moveDoneAction", "giftAction", "runNowAction", "/mlo/agents/setup#playbooks");
  });

  it("Playbooks: Approve (hold), Take back (one tap), Edit, Write a new version, Preview, when it runs, Remove, deep links", () => {
    const s = read("app/mlo/agents/setup/Playbooks.tsx");
    has(s, "playbookAction.bind(null, p.id, false)", "playbookAction.bind(null, p.id, true)", "playbookApproveNowAction.bind(null, p.id)", 'toggle("edit")', 'toggle("write")', 'toggle("preview")', "<PlaybookPanel", "<TriggerForm", "removePlaybookAction.bind(null, p.id)", "pb-(edit|write|preview)", "approveTip");
  });

  it("a campaign: Turn it on and Add them (holds), Pause and Take out (one tap), Save, Delete (red hold)", () => {
    const s = read("app/mlo/campaigns/[id]/page.tsx");
    has(s, 'campaignStatusAction.bind(null, c.id, "active")', 'campaignStatusAction.bind(null, c.id, "paused")', "campaignOnNowAction", "enrollFromAction.bind(null, c.id)", "campaignAddNowAction", "stopEnrollmentAction", "saveCampaignAction", "deleteCampaignAction.bind(null, c.id)", "ConfirmHold");
  });
});

describe("stops never get harder (owner rule)", () => {
  it("Stop, They asked to stop, Pause, Take out and Take back stay plain one-tap forms", () => {
    expect(read("app/mlo/contacts/[id]/page.tsx")).toMatch(/<form action=\{phoneStopAction\.bind\(null, c\.id\)\}[^>]*>\s*<button type="submit"/);
    expect(read("app/mlo/loa/page.tsx")).toMatch(/<form action=\{stopQueuedAction\.bind\([^)]*\)\}><button type="submit"/);
    expect(read("app/mlo/campaigns/[id]/page.tsx")).toMatch(/<form action=\{campaignStatusAction\.bind\(null, c\.id, "paused"\)\}><button type="submit"/);
    expect(read("app/mlo/campaigns/[id]/page.tsx")).toMatch(/<form action=\{stopEnrollmentAction\.bind\(null, c\.id, e\.id\)\}><button type="submit"/);
    expect(read("app/mlo/agents/setup/Playbooks.tsx")).toMatch(/<form action=\{playbookAction\.bind\(null, p\.id, false\)\}><button type="submit"/);
  });
});

describe("motion and layout rules", () => {
  const css = read("app/mlo/hold/hold.css");
  it("the fill and the line move with transforms and opacity only, and stop under reduced motion", () => {
    expect(css).not.toMatch(/transition:[^;]*(width|height|left|right|top|bottom|background)/);
    expect(css).not.toMatch(/filter:/);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/\.cc-hold__fill \{[^}]*transform: scaleX\(0\)/);
  });
  it("hold buttons and icon buttons are 44px or more, with no long-press menu or text selection", () => {
    expect(css).toMatch(/\.cc-ib \{[^}]*width: 44px; height: 44px/);
    expect(css).toMatch(/\.cc-hold \{[^}]*min-height: 56px[^}]*touch-action: none[^}]*user-select: none[^}]*-webkit-touch-callout: none/);
  });
});

describe("every delete asks first, and the typed words and ticks stay (owner rule 6)", () => {
  const places: [string, string[]][] = [
    ["app/mlo/contacts/[id]/page.tsx", ["deleteContactAction", "removePropertyAction.bind(null, c.id, x.id)", "forgetAction"]],
    ["app/mlo/contacts/page.tsx", ["deleteListAction.bind(null, current.id, kind)", "deleteTagAction.bind(null, kind, t.tag)"]],
    ["app/mlo/videos/page.tsx", ["deleteVideoAction.bind(null, x.id)"]],
    ["app/mlo/voicemail/page.tsx", ["deleteVoicemailAction.bind(null, x.id)"]],
    ["app/mlo/templates/page.tsx", ["removeTemplateAction.bind(null, t.id)"]],
    ["app/mlo/expenses/page.tsx", ["removeEntryAction.bind(null, d.id)", "removeEntryAction.bind(null, e.id)"]],
    ["app/mlo/pipeline/[id]/forms/page.tsx", ["removeFormAction.bind(null, loan.id, x.id)"]],
    ["app/mlo/loa/page.tsx", ["removeOverlayAction.bind(null, o.id)", "removeFormAction.bind(null, null, x.id)"]],
    ["app/mlo/connections/page.tsx", ["removeConnectionAction.bind(null, s.key)", "removeHookAction.bind(null, h.id)", "deleteKeyAction"]],
    ["app/mlo/cards/page.tsx", ["disconnectThanksAction"]],
    ["app/mlo/email/page.tsx", ["disconnectMailAction"]],
    ["app/mlo/campaigns/[id]/page.tsx", ["deleteCampaignAction.bind(null, c.id)"]],
    ["app/mlo/concierge/page.tsx", ["forgetFromDeskAction"]],
    ["app/mlo/contacts/import/history/page.tsx", ["undoImportAction.bind(null, r.id)"]],
    ["app/mlo/contacts/cleanup/page.tsx", ["undoCleanupAction.bind(null, r.id)"]],
  ];
  it.each(places)("%s: each delete opens ConfirmHold, with the old action as its no-JS fallback", (file, fallbacks) => {
    const s = read(file);
    expect(s).toMatch(/<ConfirmHold/);
    for (const f of fallbacks) expect(s, f).toContain(`fallback={${f}}`);
    // No delete is one tap any more.
    expect(s).not.toMatch(/<button type="submit"[^>]*>(Delete|Delete contact|Delete campaign|Remove|Disconnect)<\/button>/);
  });
  it("the typed tag name, DELETE and UNDO are still required before the hold unlocks", () => {
    expect(read("app/mlo/contacts/page.tsx")).toMatch(/name="confirm"[^>]*required pattern=\{exactPattern\(t\.tag\)\}/);
    for (const f of ["app/mlo/contacts/import/history/page.tsx", "app/mlo/contacts/cleanup/page.tsx", "app/mlo/contacts/import/ImportWizard.tsx"]) expect(read(f), f).toMatch(/name="confirm" required pattern="\[Uu\]\[Nn\]\[Dd\]\[Oo\]"/);
    const table = read("app/mlo/contacts/ContactsTable.tsx");
    expect(table).toMatch(/disabled=\{pending \|\| confirm\.trim\(\) !== lc\.deleteWord/);
    expect(table).toMatch(/op: "delete", confirm: word/);
  });
  it("the server still checks the typed words itself", () => {
    const a = read("app/mlo/hold-actions.ts");
    expect(a).toMatch(/deleteTagNowAction[\s\S]*?confirm[\s\S]*?!== String\(tag\)\.trim\(\)/);
    expect(a).toMatch(/undoImportNowAction[\s\S]*?confirmWord/);
    expect(a).toMatch(/undoRun\(u, String\(runId\), str\(fd, "confirm"/);
  });
  it("the D96 permission pop-up and Record permission are untouched (no hold replaces a tick box)", () => {
    expect(read("app/mlo/contacts/import/PermissionDialog.tsx")).not.toMatch(/HoldButton|ConfirmHold/);
  });
});
