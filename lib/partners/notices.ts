/**
 * lib/partners/notices.ts — milestone notices to an agent in the partner portal (D108; build prompt §4 D108, owner
 * decision §7.3). SERVER-ONLY.
 *
 * When the loan system moves a shared buyer's loan to a new stage, the agent (joined, active, their loan
 * officer's portal on) gets an email. Texts are the existing D10/D71 agent stage update ("Text me deal updates"
 * at join is that text permission; the gate decides each one), so this adds the email and nothing else.
 *
 * Whether it goes out on its own or waits for the loan officer is the switches they already have, nothing new:
 *  - the D10 recipe for that stage (`agent_<stage>`) is on, else nothing;
 *  - the LOA's "Status updates to the buyer's agent" for this loan (D70, the same switch as Automations' row):
 *    Full-auto sends now through `sendEmail`; LO-Auth puts an email draft on the Concierge desk; Off does nothing.
 * Words come from fixed templates (`NOTICE`), never from AI, and pass the same checks as any email. Each stage
 * notifies once per loan (`pp:<stage>:<loan>`, claimed like the automations).
 */
import { randomBytes } from "node:crypto";
import { accountStore } from "@/lib/accounts/store";
import { contactStore } from "@/lib/contacts/store";
import { agentFor } from "@/lib/automations/engine";
import { stageOf } from "@/lib/automations/recipes";
import { automationStore } from "@/lib/automations/store";
import { checkDraft } from "@/lib/concierge/guard";
import { conciergeStore } from "@/lib/concierge/store";
import { capByKey, capRow, purposeKind } from "@/lib/loa/autonomy";
import { autonomyOf } from "@/lib/loa/service";
import { emptyFile, loaStore } from "@/lib/loa/store";
import { checkSubject, sendEmail, type ResendMsg } from "@/lib/messaging/email";
import type { Loan } from "@/lib/pipeline/store";
import { CONFIG } from "@/lib/config";
import { MILESTONE_LABELS, NOTICE } from "@/lib/content/partner-portal";
import { loPortalOn } from "./invite";
import { partnerStore } from "./store";
import { portalOn } from "./switch";
import { shortName } from "./deals";

/** The stages that notify, with the portal milestone each one reads as. */
export const NOTICE_STAGES = { application: "application", appraisal: "appraisal_ordered", clear_to_close: "clear_to_close", closed: "closed" } as const;
type NoticeStage = keyof typeof NOTICE_STAGES;

export type NoticeOutcome = { kind: "none"; why: string } | { kind: "sent" } | { kind: "drafted" } | { kind: "failed"; why: string };

const firstOf = (s: string | null | undefined) => (s || "").trim().split(/\s+/)[0] ?? "";

/** Pure: the notice's words, checked like any email (null when a check fails). */
export function noticeWords(stage: string, agentFirst: string, client: string, loFirst: string): { subject: string; body: string } | null {
  const line = NOTICE.line[stage];
  if (!line) return null;
  const s = checkSubject(NOTICE.subject(client));
  const d = checkDraft(NOTICE.body(agentFirst, client, line, loFirst), { names: [agentFirst, client, loFirst] });
  return s.ok && d.ok ? { subject: s.text, body: d.text } : null;
}

/** Called by the loan sync after a stage change (lib/pipeline/intake.ts). Never throws into the sync. */
export async function onPortalMilestone(loan: Loan, previousMilestone: string | null, now = new Date(), opts: { origin?: string | null; send?: (m: ResendMsg) => Promise<{ ok: boolean; id: string | null }> } = {}): Promise<NoticeOutcome> {
  const stage = stageOf(loan.milestone);
  if (!stage || stage === stageOf(previousMilestone) || loan.dead || !loan.contactId) return { kind: "none", why: "no new stage" };
  if (!(stage in NOTICE_STAGES)) return { kind: "none", why: "this stage doesn't notify" };
  if (!portalOn() || !(await loPortalOn(loan.ownerUserId))) return { kind: "none", why: "portal off" };
  const [lo, buyer] = await Promise.all([accountStore().userById(loan.ownerUserId), contactStore().get(loan.contactId)]);
  if (!lo || lo.status !== "active" || !buyer || buyer.ownerUserId !== lo.id) return { kind: "none", why: "no buyer" };
  // The buyer's yes, read now (agentFor checks it names an agent in the same book).
  const agent = await agentFor(buyer);
  if (!agent) return { kind: "none", why: "no yes from the buyer" };
  const partner = await partnerStore().partnerForContact(lo.id, agent.id);
  if (!partner || partner.status !== "active") return { kind: "none", why: "agent not in the portal" };
  // The D10 switch for this stage.
  const recipeId = `agent_${stage}`;
  const auto = await automationStore().settings(lo.id).catch(() => ({ enabled: [] as string[] }));
  if (!auto.enabled.includes(recipeId)) return { kind: "none", why: "agent updates off for this stage" };
  // The D70 switch for this loan.
  const [file0, a] = await Promise.all([loaStore().file(loan.id).catch(() => null), autonomyOf(lo.id)]);
  const file = file0 ?? emptyFile(loan.id, loan.ownerUserId);
  const row = capRow(capByKey("agent_updates"), { file, purpose: purposeKind(loan, file), agentOk: true }, { modes: a.modes, pausedUntil: a.pausedUntil }, now);
  if (!row.applies || row.mode === "off") return { kind: "none", why: "switched off on this loan" };
  const label = MILESTONE_LABELS[NOTICE_STAGES[stage as NoticeStage]];
  const words = noticeWords(stage, agent.firstName, shortName(buyer), firstOf(lo.name));
  if (!words) return { kind: "none", why: "the words didn't pass the checks" };
  const at = now.toISOString();
  if (!(await automationStore().claim({ key: `pp:${stage}:${loan.id}`, ownerUserId: lo.id, recipeId: "pp.notice", contactId: agent.id, loanId: loan.id, outcome: row.mode === "auto" ? "auto" : "approve", at }))) return { kind: "none", why: "already sent" };
  if (row.mode === "auto") {
    const base = (opts.origin || process.env.PORTAL_BASE_URL?.trim() || CONFIG.siteUrl).replace(/\/$/, "");
    const r = await sendEmail(lo, agent.id, words.subject, words.body, "service", now, opts.send, { origin: "template", after: { text: NOTICE.after(`${base}/partner/deals`), note: NOTICE.logNote } });
    await accountStore().audit({ at, actor: "automations", action: "partner.notice", detail: { partnerId: partner.id, loanId: loan.id, stage, sent: r.ok } });
    return r.ok ? { kind: "sent" } : { kind: "failed", why: r.error };
  }
  // LO-Auth: an email draft on the Concierge desk (sent through the gate when approved).
  await conciergeStore().putProposal({ id: `p_${randomBytes(9).toString("base64url")}`, ownerUserId: lo.id, contactId: agent.id, kind: "text", purpose: "service", subject: words.subject, body: words.body, why: NOTICE.why(label), source: "automation", status: "pending", gate: { allowed: false, reason: NOTICE.emailInstead }, createdAt: at, decidedAt: null, decidedBy: null });
  await accountStore().audit({ at, actor: "automations", action: "partner.notice", detail: { partnerId: partner.id, loanId: loan.id, stage, drafted: true } });
  return { kind: "drafted" };
}
