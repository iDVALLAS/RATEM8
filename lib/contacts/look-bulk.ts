/**
 * lib/contacts/look-bulk.ts — working many "Needs a look" values at once
 * (D95). Client-safe and pure.
 *
 * The owner's file had hundreds of values like an Other phone of "1" ("9
 * digits short") or "(206) 123-1111" ("doesn't look like a real US number").
 * With more than 10 to look at, each gets a box, "Select all N" and "Select
 * all like this" (the same field and the same kind of problem), and the
 * picked ones can be skipped together (left blank and kept in notes as
 * written, the same as one Skip) or take the suggested fix worked out on the
 * device, where there is one. Nothing here sends anything anywhere.
 */
import type { DateOrder } from "./normalize";
import type { FixField, RowWarning } from "./mapping";
import { localSuggestion, reasonCode, type ReasonCode } from "./review";

/** Select-all shows when there are more than this many values to look at. */
export const BULK_AT = 10;

type LookLike = Pick<RowWarning, "field" | "code" | "reason" | "raw" | "keep"> & { key: string; itemId: string };
export type LookGroup = { id: string; field: FixField; reason: ReasonCode; keys: string[] };

/** The values grouped by field and kind of problem ("Other phone · too short"), most first; groups of one are left out. */
export function lookGroups(looks: readonly LookLike[]): LookGroup[] {
  const by = new Map<string, LookGroup>();
  for (const l of looks) {
    const reason = reasonCode(l);
    const id = `${l.field}|${reason}`;
    const g = by.get(id) ?? { id, field: l.field, reason, keys: [] };
    g.keys.push(l.key);
    by.set(id, g);
  }
  return [...by.values()].filter((g) => g.keys.length > 1).sort((a, b) => b.keys.length - a.keys.length || a.id.localeCompare(b.id));
}

/** The picked values that have a likely fix worked out on this device (the same one the row's box offers), each with it. */
export function suggestedFixes<L extends LookLike>(looks: readonly L[], dateOrderOf: (itemId: string) => DateOrder | undefined): { look: L; value: string }[] {
  const out: { look: L; value: string }[] = [];
  for (const l of looks) {
    if (l.field === "name" || l.field === "tags") continue;
    const v = localSuggestion(l.field, l.raw, { dateOrder: dateOrderOf(l.itemId) });
    if (v) out.push({ look: l, value: v });
  }
  return out;
}

/** What Skip writes for each picked value: blank (the value stays in notes as written), or the shortened tags. */
export const skipValues = <L extends LookLike>(looks: readonly L[]) => looks.map((l) => ({ look: l, value: l.keep ?? "" }));
