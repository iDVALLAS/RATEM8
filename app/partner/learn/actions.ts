"use server";

/**
 * D112: the agent's Learn action (their portal session only): a question about a lesson goes to their loan officer
 * in Messages (D108's General thread, same checks). The lesson id is bound in.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace } from "@/lib/partners/service";
import { PP_LEARN } from "@/lib/content/partner-learn";

const ID = /^[a-z0-9-]{1,40}$/;

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

export async function askLessonAction(lessonId: string, form: FormData): Promise<void> {
  const user = await currentPartnerUser();
  if (!user) redirect("/partner/sign-in");
  const { current: ws } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!ws) redirect("/partner");
  if (!ID.test(lessonId)) redirect("/partner/learn");
  const path = `/partner/learn/${encodeURIComponent(lessonId)}`;
  const { askAboutLesson } = await import("@/lib/partners/learn");
  const r = await askAboutLesson(user, ws, lessonId, String(form.get("question") ?? ""), await origin());
  redirect(r.ok ? `${path}?ok=${encodeURIComponent(PP_LEARN.asked)}#ask` : `${path}?err=${encodeURIComponent(r.error)}#ask`);
}
