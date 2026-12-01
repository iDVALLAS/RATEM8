"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/accounts/auth";
import { floatCopy as F } from "@/lib/content/concierge-float";
import { addIdeas, askFloat, brainstormFor, defaultGoal, draftBatch, drumUp, floatOpen, type AskAnswer, type BatchResult, type Brainstorm, type DrumItem, type FloatOpen } from "@/lib/concierge/float/service";
import { floatOn } from "@/lib/concierge/float/switch";
import { recordMiss } from "@/lib/concierge/float/misses";

/**
 * D98: the floating Concierge's server actions. Each signs the viewer in again and works only on their own book (an
 * assistant's: the book they work). Nothing here sends a message: drafts wait on the Concierge desk, ideas become
 * steps on Home, and asks hand off with a link. CC_CONCIERGE_FLOAT="false" refuses every one.
 */
async function me() {
  if (!floatOn()) return null;
  return currentUser().catch(() => null);
}

/** The panel opened on this page: the page's top job and what the panel needs. */
export async function floatOpenAction(path: string): Promise<FloatOpen & { goal?: string }> {
  const u = await me();
  if (!u) return { ok: false, error: F.signIn };
  const [r, goal] = await Promise.all([floatOpen(u, String(path ?? "/mlo")), defaultGoal(u).catch(() => F.brainstorm.goalDefault)]);
  return r.ok ? { ...r, goal } : r;
}

/** "Draft N notes", bound to the batch (anniversary, checkin or agents). The people are found again on the server. */
export async function draftBatchAction(topic: string): Promise<BatchResult> {
  const u = await me();
  if (!u) return { ok: false, error: F.signIn };
  const r = await draftBatch(u, String(topic ?? ""));
  revalidatePath("/mlo/concierge");
  revalidatePath("/mlo");
  return r;
}

export async function drumUpAction(): Promise<{ ok: true; items: DrumItem[] } | { ok: false; error: string }> {
  const u = await me();
  if (!u) return { ok: false, error: F.signIn };
  return drumUp(u);
}

export async function brainstormAction(goal: string): Promise<Brainstorm> {
  const u = await me();
  if (!u) return { ok: false, error: F.signIn };
  return brainstormFor(u, String(goal ?? ""));
}

/** "Add to Today", bound to the ideas' keys. The ideas are worked out again on the server; only those keys are added. */
export async function addIdeasAction(keys: string[]): Promise<{ ok: boolean; line: string }> {
  const u = await me();
  if (!u) return { ok: false, line: F.signIn };
  const r = await addIdeas(u, Array.isArray(keys) ? keys.map(String) : []);
  revalidatePath("/mlo");
  return r.ok ? { ok: true, line: F.brainstorm.addedLine(r.added, r.already) } : { ok: false, line: r.error };
}

/** D100: `context` is the panel's last topic, kept in its memory only; the server checks it against the known topics. */
export async function askFloatAction(question: string, path: string, context?: unknown): Promise<AskAnswer> {
  const u = await me();
  if (!u) return { ok: false, error: F.signIn };
  return askFloat(u, String(question ?? ""), String(path ?? "/mlo"), { context });
}

/** D100: "Not quite right" under an answer: the masked question, the page, where it went and how. Owner sees them on Pilot. */
export async function notRightAction(question: string, path: string, dest: string, by: string): Promise<{ ok: boolean }> {
  const u = await me();
  if (!u) return { ok: false };
  return recordMiss(u, { question, path, dest, by });
}
