/**
 * lib/partners/learn.ts — the agent's lessons (D112). SERVER-ONLY.
 *
 * The lessons are fixed words (lib/content/partner-learn.ts): general financing education for every agent alike, never
 * tied to referrals, never a rate. "Ask <first>" posts the agent's question in the General thread with the lesson's
 * title in front (D108's `postAgentMessage`: same checks, same 60 a day, the loan officer emailed without the words).
 * No model reads it.
 */
import { lessonById, PP_LEARN } from "@/lib/content/partner-learn";
import type { PartnerUser } from "./store";
import type { Workspace } from "./service";
import { agentMessageIssue, GENERAL, MAX_MESSAGE, postAgentMessage } from "./messages";
import type { PortalMailer } from "./auth";

export async function askAboutLesson(user: PartnerUser, ws: Workspace, lessonId: string, raw: string, origin: string | null, now = new Date(), send?: PortalMailer): Promise<{ ok: true } | { ok: false; error: string }> {
  const lesson = lessonById(lessonId);
  if (!lesson) return { ok: false, error: PP_LEARN.noLesson };
  const prefix = PP_LEARN.askPrefix(lesson.title);
  const question = String(raw ?? "").trim();
  const issue = agentMessageIssue(question);
  if (issue) return { ok: false, error: issue };
  if (prefix.length + 2 + question.length > MAX_MESSAGE) return { ok: false, error: `Keep it under ${MAX_MESSAGE - prefix.length - 2} characters.` };
  return postAgentMessage(user, ws, GENERAL, `${prefix}\n\n${question}`, origin, now, send);
}
