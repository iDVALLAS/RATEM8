/**
 * lib/hold/policy.ts — when the hold button may be held (D104 owner rules 6–8), pure and client-safe.
 *
 * In order: a send the contact rules block (rule 7), a step that's still open (ticks, a typed word: rule 6), nothing
 * written yet, words that haven't been shown (rule 8: never hold-send an unseen draft), and one already waiting or
 * running (a typed send stays disabled while it's in flight).
 */

export type HoldCheck = {
  /** The contact rules said no (the reason shows in the preview). */
  blocked?: boolean;
  /** A required tick box or typed word isn't done yet. */
  needs?: boolean;
  /** No words to send. */
  empty?: boolean;
  /** The words have been visible in the preview. */
  seen: boolean;
  /** This one is already waiting its 5 seconds, or sending. */
  busy?: boolean;
  /** Still loading (a draft being written). */
  loading?: boolean;
};

export type HoldWhy = "blocked" | "needs" | "empty" | "unseen" | "busy" | "loading";

export function holdState(c: HoldCheck): { ok: true } | { ok: false; why: HoldWhy } {
  if (c.loading) return { ok: false, why: "loading" };
  if (c.blocked) return { ok: false, why: "blocked" };
  if (c.needs) return { ok: false, why: "needs" };
  if (c.empty) return { ok: false, why: "empty" };
  if (!c.seen) return { ok: false, why: "unseen" };
  if (c.busy) return { ok: false, why: "busy" };
  return { ok: true };
}

/** "[property address]"-style blanks still in a letter (LOA drafts), in the order they appear, once each. */
export function blanksIn(...texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) for (const m of t.matchAll(/\[([a-z][a-z0-9 '/-]{1,40})\]/gi)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** A typed confirmation word matches (trimmed, any case): DELETE, UNDO, a tag's name. */
export const typedOk = (typed: string, word: string) => typed.trim().toLowerCase() === word.trim().toLowerCase() && word.trim() !== "";

/** An exact-match `pattern` for a typed confirmation box (a tag's name), safe for the browser's v-flag regex. */
export const exactPattern = (word: string) => word.trim().replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
