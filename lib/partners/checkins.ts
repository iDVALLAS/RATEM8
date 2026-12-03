/**
 * lib/partners/checkins.ts — the loan officer's "time to check in" reminders (D112). SERVER-ONLY except `checkInsDue`.
 *
 * An active agent the loan officer (or their assistant) hasn't written to in the portal for 30 days, counted from the
 * last message the loan officer's side sent (else the day the agent joined). Only a reminder: nothing is sent, nothing
 * of value is suggested, and it never looks at how many buyers an agent has sent. "Remind me in 2 weeks" moves one
 * agent's reminder 14 days out (`PartnerSettings.checkInAfter`).
 */
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { partnerStore, type Partner } from "./store";
import { loPortalOn, partnerBook } from "./invite";
import { portalOn } from "./switch";

export const CHECK_IN_DAYS = 30;
export const SNOOZE_DAYS = 14;
const DAY = 86_400_000;

export type CheckIn = { partnerId: string; name: string; first: string; days: number; never: boolean };

/** Pure: who is due, longest quiet first. `lastLo` maps a partner id to the last time the loan officer's side wrote. */
export function checkInsDue(partners: Pick<Partner, "id" | "status" | "partnerUserId" | "joinedAt" | "settings">[], lastLo: Map<string, string>, names: Map<string, string>, now: Date): CheckIn[] {
  const out: CheckIn[] = [];
  for (const p of partners) {
    if (p.status !== "active" || !p.partnerUserId || !p.joinedAt) continue;
    const after = p.settings?.checkInAfter;
    if (after && after > now.toISOString()) continue;
    const last = lastLo.get(p.id) ?? null;
    const since = last ?? p.joinedAt;
    const days = Math.floor((now.getTime() - Date.parse(since)) / DAY);
    if (!(days >= CHECK_IN_DAYS)) continue;
    const name = names.get(p.id) || "An agent";
    out.push({ partnerId: p.id, name, first: name.split(/\s+/)[0] ?? "", days, never: !last });
  }
  return out.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}

/** The loan officer's check-ins (an assistant sees their loan officer's). */
export async function checkInsFor(actor: User, now = new Date(), limit = 20): Promise<CheckIn[]> {
  if (!portalOn()) return [];
  const book = partnerBook(actor);
  if (!book || !(await loPortalOn(book))) return [];
  const partners = (await partnerStore().partnersOf(book)).filter((p) => p.ownerUserId === book && p.status === "active" && p.partnerUserId).slice(0, 200);
  const lastLo = new Map<string, string>();
  const names = new Map<string, string>();
  for (const p of partners) {
    const [msgs, u] = await Promise.all([partnerStore().messages(p.id), p.partnerUserId ? partnerStore().user(p.partnerUserId) : null]);
    const last = msgs.filter((m) => m.from === "lo").reduce<string | null>((a, m) => (!a || m.at > a ? m.at : a), null);
    if (last) lastLo.set(p.id, last);
    names.set(p.id, u?.name || p.email);
  }
  return checkInsDue(partners, lastLo, names, now).slice(0, limit);
}

/** "Remind me in 2 weeks": one agent's reminder moves 14 days out. */
export async function snoozeCheckIn(actor: User, partnerId: string, now = new Date()): Promise<{ ok: true; until: string } | { ok: false; error: string }> {
  const book = partnerBook(actor);
  const p = await partnerStore().partner(partnerId);
  if (!book || !p || p.ownerUserId !== book) return { ok: false, error: "No such partner in your book." };
  const until = new Date(now.getTime() + SNOOZE_DAYS * DAY).toISOString();
  await partnerStore().putPartner({ ...p, settings: { ...p.settings, checkInAfter: until } });
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "partner.checkin_snoozed", detail: { partnerId: p.id, until } });
  return { ok: true, until };
}
