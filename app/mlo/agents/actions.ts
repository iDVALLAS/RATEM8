"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { runTeam, sendDueMoves } from "@/lib/agents/runner";
import { approveGift, closeMove, importListings, importNewAgents, saveTeamSettings, sendDraft, setPlaybook } from "@/lib/agents/service";
import { accountStore } from "@/lib/accounts/store";
import { askForList } from "@/lib/contacts/ask";
import { ListRuleSchema, cleanRule, type ListRule } from "@/lib/contacts/filter";
import { listById, saveList } from "@/lib/contacts/lists";
import { contactListsCopy } from "@/lib/content/contact-lists";
import { teamListsCopy as TL } from "@/lib/content/team-lists";
import { assignList, fitFor, isListAgent, previewRule, unassignList, type ListAgent, type Preview } from "@/lib/agents/lists";
import { addCustomPlaybook, removePlaybook, resetPlaybook, savePlaybookWords, setPlaybookTrigger } from "@/lib/agents/playbook-book";
import { brainstormPlaybooks, rewritePlaybook, type BrainstormResult, type RewriteResult } from "@/lib/agents/playbook-ai";
import { previewPlaybook, type PreviewResult } from "@/lib/agents/playbook-preview";
import { playbookCopy as PB } from "@/lib/content/playbooks";

const go = (target: string, ok: boolean, lines: string[]): never => {
  const [path, hash] = target.split("#");
  return redirect(`${path}${path.includes("?") ? "&" : "?"}f=${encodeURIComponent(encodeFlash({ ok, lines }))}${hash ? `#${hash}` : ""}`);
};
const me = async () => (await currentUser()) ?? redirect("/sign-in");
/** D103: where a playbook's card is (its own anchor; ?pb= puts the message on the card). */
const card = (id: string) => {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return `/mlo/agents/setup?pb=${safe}#pb-${safe}`;
};


export async function runNowAction(): Promise<void> {
  const u = await me();
  const r = await runTeam(u, new Date(), { send: true });
  go("/mlo/agents", true, [`Your team found ${r.added} new thing${r.added === 1 ? "" : "s"} to do${r.sent ? `, and sent ${r.sent} message${r.sent === 1 ? "" : "s"} from approved playbooks` : ""}${r.held ? `. Compliance held ${r.held}` : ""}${r.waiting ? `. ${r.waiting} wait for sending hours` : ""}.`]);
}

export async function sendDueAction(): Promise<void> {
  const u = await me();
  const r = await sendDueMoves(u);
  go("/mlo/agents", true, [`Sent ${r.sent}. ${r.waiting ? `${r.waiting} waiting for sending hours or today's limit. ` : ""}${r.refused ? `${r.refused} couldn't be sent (now tasks, with the reason).` : ""}`]);
}

export async function moveDoneAction(id: string): Promise<void> {
  await closeMove(await me(), id, "done");
  go("/mlo/agents", true, ["Done."]);
}

export async function moveDismissAction(id: string): Promise<void> {
  await closeMove(await me(), id, "dismissed");
  go("/mlo/agents", true, ["Set aside."]);
}

export async function sendDraftAction(id: string): Promise<void> {
  const r = await sendDraft(await me(), id);
  go("/mlo/agents", r.ok, [r.ok ? "Sent." : r.error]);
}

export async function giftAction(id: string, fd: FormData): Promise<void> {
  const r = await approveGift(await me(), id, Number(String(fd.get("dollars") ?? "").replace(/[^0-9.]/g, "")), String(fd.get("what") ?? ""));
  go("/mlo/agents", r.ok, [r.ok ? `Logged${r.expense ? " and added to your expenses" : ""}.` : r.error]);
}

export async function settingsAction(fd: FormData): Promise<void> {
  const u = await me();
  const n = (k: string) => Number(String(fd.get(k) ?? "").replace(/[^0-9.]/g, ""));
  const r = await saveTeamSettings(u, {
    enabled: fd.get("enabled") === "on",
    sources: fd.getAll("sources").map(String),
    area: String(fd.get("area") ?? ""),
    dailySends: n("dailySends"),
    gifts: fd.get("gifts") === "on",
    // D102: the setup form always carries this box, so an unticked box is a no.
    birthdays: fd.get("birthdays") === "on",
    giftCapDollars: n("giftCap"),
    goals: { yearlyIncome: n("yearlyIncome"), incomePerLoan: n("incomePerLoan"), appToClose: n("appToClose"), talkToApp: n("talkToApp"), partnerTouchesPerWeek: n("partnerTouchesPerWeek") },
  });
  go("/mlo/agents/setup", r.ok, [r.ok ? "Saved." : r.error]);
}

export async function playbookAction(id: string, on: boolean): Promise<void> {
  const r = await setPlaybook(await me(), id, on);
  go(card(id), r.ok, [r.ok ? (on ? "Approved. Your team may now send it on its own, through your contact rules." : "Approval taken back. It goes back to waiting for you each time.") : r.error]);
}

async function fileText(fd: FormData): Promise<string | null> {
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return null;
  if (f.size > 4 * 1024 * 1024) return "";
  return f.text();
}

export async function listingsAction(fd: FormData): Promise<void> {
  const u = await me();
  const t = await fileText(fd);
  if (!t) go("/mlo/agents/setup#lists", false, [t === "" ? "That file is over 4 MB." : "Pick a CSV file (save the spreadsheet as CSV)."]);
  const r = await importListings(u, t!);
  go("/mlo/agents/setup#lists", r.ok, [r.ok ? `Added ${r.added} listing${r.added === 1 ? "" : "s"} and ${r.agents} new agent${r.agents === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} rows skipped: no address or agent name)` : ""}. Your Partner will reach out to the listing agents.` : r.error]);
}

export async function newAgentsAction(fd: FormData): Promise<void> {
  const u = await me();
  const t = await fileText(fd);
  if (!t) go("/mlo/agents/setup#lists", false, [t === "" ? "That file is over 4 MB." : "Pick a CSV file (save the spreadsheet as CSV)."]);
  const r = await importNewAgents(u, t!);
  go("/mlo/agents/setup#lists", r.ok, [r.ok ? `Added ${r.added} new agent${r.added === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} skipped: already in your book, or no email or phone)` : ""}. Your Partner will welcome them.` : r.error]);
}

// ---- D101: Lists for your team ----

type AskOk = { ok: true; rule: ListRule; by: "m8" | "words"; preview: Preview };
type Fail = { ok: false; error: string };

/**
 * D101 "Ask M8 for a list" on Set up your team: the D80 ask (refusals first, then the request alone in a nonce
 * block with the field list, a zod-checked strict tool answer, else word matching), then the live count, the
 * first few people and how many can be texted today, in the viewer's own book. Nothing is saved or sent.
 */
export async function teamAskAction(request: string): Promise<AskOk | Fail> {
  const actor = await currentUser();
  if (!actor || actor.status !== "active") return { ok: false, error: TL.errors.signIn };
  const a = contactListsCopy.ask;
  const r = await askForList(actor, String(request ?? "").slice(0, 2000));
  await accountStore().audit({ at: new Date().toISOString(), actor: actor.email, action: "team.list.ask", detail: r.ok ? { by: r.by } : { refused: r.reason === "policy" ? `policy:${r.code}` : r.reason } }).catch(() => undefined);
  if (!r.ok) return { ok: false, error: r.reason === "policy" ? a.policy[r.code] : r.reason === "refused" ? a.refused : r.reason === "empty" ? a.empty : r.reason === "too_long" ? a.tooLong : a.unread };
  return { ok: true, rule: r.rule, by: r.by, preview: await previewRule(actor, r.rule) };
}

/** D101: a changed chip: the same count and preview for the edited rule (checked again here). */
export async function teamPreviewAction(raw: unknown): Promise<{ ok: true; rule: ListRule; preview: Preview } | Fail> {
  const actor = await currentUser();
  if (!actor || actor.status !== "active") return { ok: false, error: TL.errors.signIn };
  const p = ListRuleSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: TL.errors.failed };
  const rule = cleanRule(p.data);
  return { ok: true, rule, preview: await previewRule(actor, rule) };
}

/** D101 "Save as a list": a D78 saved list (it's on Contacts too), and who may take it by what's in it. */
export async function teamSaveListAction(name: string, raw: unknown): Promise<{ ok: true; id: string; name: string; members: ListAgent[]; canGive: boolean } | Fail> {
  const actor = await currentUser();
  if (!actor || actor.status !== "active") return { ok: false, error: TL.errors.signIn };
  const r = await saveList(actor, String(name ?? ""), raw);
  if (!r.ok) return { ok: false, error: r.error };
  const fit = await fitFor(actor, r.list);
  await accountStore().audit({ at: new Date().toISOString(), actor: actor.email, action: "team.list.save", detail: { list: r.list.id } }).catch(() => undefined);
  return { ok: true, id: r.list.id, name: r.list.name, members: fit.members, canGive: actor.role !== "assistant" };
}

/** D101 "Give it to …" (bound: the list and the member ride in the action, never in a form value). */
export async function assignListAction(listId: string, agent: string): Promise<void> {
  const u = await me();
  const r = await assignList(u, String(listId), String(agent));
  const name = isListAgent(agent) ? TL.member[agent] : "";
  const list = r.ok ? ((await listById(u, String(listId)))?.name ?? "") : "";
  go("/mlo/agents/setup#team-lists", r.ok, [r.ok ? TL.given(list, name) : r.error]);
}

/** D101 "Stop" (bound). */
export async function stopListAction(listId: string): Promise<void> {
  const r = await unassignList(await me(), String(listId));
  go("/mlo/agents/setup#team-lists", r.ok, [r.ok ? TL.stopped : r.error]);
}

// ---- D103: edit, write a new version, brainstorm and preview playbooks ----

const active = async () => {
  const u = await currentUser();
  return u && u.status === "active" ? u : null;
};

/** Edit → Save (bound: the playbook rides in the action; the words are the form's boxes). */
export async function savePlaybookAction(id: string, fd: FormData): Promise<void> {
  const r = await savePlaybookWords(await me(), String(id), { subject: String(fd.get("subject") ?? "").slice(0, 400), body: String(fd.get("body") ?? "").slice(0, 4000) });
  go(card(id), r.ok, [r.ok ? PB.edit.saved : r.error]);
}

/** "Put back the original" (bound). */
export async function resetPlaybookAction(id: string): Promise<void> {
  const r = await resetPlaybook(await me(), String(id));
  go(card(id), r.ok, [r.ok ? PB.edit.putBackDone : r.error]);
}

/** Remove one of the loan officer's own playbooks (bound). */
export async function removePlaybookAction(id: string): Promise<void> {
  const r = await removePlaybook(await me(), String(id));
  go("/mlo/agents/setup#playbooks", r.ok, [r.ok ? PB.remove.done : r.error]);
}

/** When a list or date playbook runs (bound: the playbook rides in the action; the list and date are the form's boxes). */
export async function playbookTriggerAction(id: string, fd: FormData): Promise<void> {
  const r = await setPlaybookTrigger(await me(), String(id), { listId: String(fd.get("listId") ?? ""), on: String(fd.get("on") ?? "") });
  go(card(id), r.ok, [r.ok ? PB.trigger.saved : r.error]);
}

/** Write a new version with M8: three checked versions for the editor. Nothing is saved. */
export async function rewritePlaybookAction(id: string): Promise<RewriteResult> {
  const u = await active();
  if (!u) return { ok: false, error: PB.errors.signIn };
  return rewritePlaybook(u, String(id ?? "").slice(0, 40));
}

/** Preview with a real name. Never sends. */
export async function previewPlaybookAction(id: string, contactId: string | null): Promise<PreviewResult> {
  const u = await active();
  if (!u) return { ok: false, error: PB.errors.signIn };
  return previewPlaybook(u, String(id ?? "").slice(0, 40), contactId ? String(contactId).slice(0, 60) : null);
}

/** Brainstorm with M8: five checked ideas. Nothing is saved. */
export async function brainstormAction(theme: string): Promise<BrainstormResult> {
  const u = await active();
  if (!u) return { ok: false, error: PB.errors.signIn };
  return brainstormPlaybooks(u, String(theme ?? "").slice(0, 400));
}

/** Add an idea as a playbook of the loan officer's own: checked again in full, unapproved. */
export async function addIdeaAction(idea: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const u = await active();
  if (!u) return { ok: false, error: PB.errors.signIn };
  return addCustomPlaybook(u, idea);
}
