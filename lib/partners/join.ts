/**
 * lib/partners/join.ts — an invited agent joins (D107; build prompt §4 D107). SERVER-ONLY.
 *
 * /partner/join?t=… opens only for a genuine, unexpired link whose version is the workspace's current one, while
 * the workspace is waiting and both switches are on. The agent gives a name (phone, license state and number and
 * brokerage optional; the license is checked for format only, never looked up), agrees to the terms, and may tick
 * "Text me deal updates". Then the emailed code signs them in (lib/partners/auth.ts).
 *
 * Text updates (build prompt §7.3): the tick is recorded as consent on the loan officer's agent contact (text,
 * service, web form, with the box's exact words), and only when the phone they typed is that contact's phone (or
 * the contact has none yet, and then it becomes the contact's phone). Every text still goes through the gate,
 * so STOP and do-not-call win. Nothing else about the contact changes.
 */
import { randomBytes } from "node:crypto";
import { accountStore } from "@/lib/accounts/store";
import { contactStore } from "@/lib/contacts/store";
import { toE164 } from "@/lib/contacts/normalize";
import { US_STATES } from "@/lib/us-states";
import { TEXT_CONSENT, PORTAL as P } from "@/lib/content/partner-portal";
import { partnerStore, type Partner, type PartnerUser } from "./store";
import { readInviteToken, loPortalOn } from "./invite";
import { portalOn } from "./switch";
import { finderAgentFromPartner } from "@/lib/finder/service";

export type JoinView = { partner: Partner; email: string; loName: string; loFirst: string; existing: PartnerUser | null };

/** The workspace a join link opens, or null (expired, replaced, already used, or a switch is off). */
export async function joinView(token: string | null | undefined, now = Date.now()): Promise<JoinView | null> {
  if (!portalOn()) return null;
  const claim = readInviteToken(token, now);
  if (!claim) return null;
  const store = partnerStore();
  const p = await store.partner(claim.partnerId);
  if (!p || p.status !== "invited" || p.inviteVersion !== claim.version || p.email !== claim.email.toLowerCase()) return null;
  if (!(await loPortalOn(p.ownerUserId))) return null;
  const lo = await accountStore().userById(p.ownerUserId);
  if (!lo || lo.status !== "active") return null;
  const loName = lo.name || "your loan officer";
  return { partner: p, email: p.email, loName, loFirst: loName.split(/\s+/)[0] ?? loName, existing: await store.userByEmail(p.email) };
}

export type JoinInput = { name?: unknown; phone?: unknown; licenseState?: unknown; licenseNo?: unknown; brokerage?: unknown; agree?: unknown; textUpdates?: unknown };
type Field = "name" | "phone" | "state" | "license" | "agree";
export type JoinCheck = { ok: true; values: { name: string; phone: string | null; licenseState: string | null; licenseNo: string | null; brokerage: string | null; textUpdates: boolean } } | { ok: false; errors: Partial<Record<Field, string>> };

const STATE_CODES = new Set<string>(US_STATES.map((s) => s.code));
const s = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The form, checked. Pure. */
export function checkJoin(input: JoinInput): JoinCheck {
  const errors: Partial<Record<Field, string>> = {};
  const name = s(input.name, 80);
  if (name.length < 2) errors.name = P.join.errors.name;
  const phoneRaw = s(input.phone, 30);
  const phone = phoneRaw ? toE164(phoneRaw) : null;
  if (phoneRaw && !phone) errors.phone = P.join.errors.phone;
  const st = s(input.licenseState, 2).toUpperCase();
  if (st && !STATE_CODES.has(st)) errors.state = P.join.errors.state;
  const lic = s(input.licenseNo, 40);
  if (lic && !/^[A-Za-z0-9-]{3,20}$/.test(lic)) errors.license = P.join.errors.license;
  if (input.agree !== "yes" && input.agree !== true) errors.agree = P.join.errors.agree;
  const textUpdates = input.textUpdates === "yes" || input.textUpdates === true;
  if (textUpdates && !phone && !errors.phone) errors.phone = P.join.errors.textNoPhone;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, values: { name, phone, licenseState: st || null, licenseNo: lic || null, brokerage: s(input.brokerage, 100) || null, textUpdates } };
}

export type JoinOutcome = { ok: true; user: PartnerUser; partner: Partner; textRecorded: boolean } | { ok: false; errors: Partial<Record<Field | "form", string>> };

/** Joins: the agent's sign-in (new, or the one they already have for another loan officer) and this workspace. */
export async function completeJoin(token: string, input: JoinInput, now = new Date()): Promise<JoinOutcome> {
  const v = await joinView(token, now.getTime());
  if (!v) return { ok: false, errors: { form: P.join.bad } };
  const chk = checkJoin(input);
  if (!chk.ok) return chk;
  const store = partnerStore();
  const at = now.toISOString();
  const user: PartnerUser = v.existing
    ? { ...v.existing, name: chk.values.name, phone: chk.values.phone ?? v.existing.phone, licenseState: chk.values.licenseState ?? v.existing.licenseState, licenseNo: chk.values.licenseNo ?? v.existing.licenseNo, brokerage: chk.values.brokerage ?? v.existing.brokerage }
    : { id: `ppu_${randomBytes(9).toString("base64url")}`, email: v.email, name: chk.values.name, phone: chk.values.phone, licenseState: chk.values.licenseState, licenseNo: chk.values.licenseNo, brokerage: chk.values.brokerage, createdAt: at, status: "active" };
  if (user.status !== "active") return { ok: false, errors: { form: P.join.bad } };
  await store.putUser(user);
  const textRecorded = chk.values.textUpdates && chk.values.phone ? await recordTextYes(v.partner, user, chk.values.phone, now) : false;
  const partner: Partner = { ...v.partner, partnerUserId: user.id, status: "active", joinedAt: at, settings: { ...v.partner.settings, textUpdates: textRecorded } };
  await store.putPartner(partner);
  await accountStore().audit({ at, actor: `partner:${user.id}`, action: "partner.join", detail: { partnerId: partner.id, textUpdates: textRecorded } });
  // D113: the agent shows on the loan officer's Agent Finder (source "Agent M8 sign-ups"), linked to their agent
  // contact, with only what they typed here. Never sent to a model; a failure never stops the join.
  const [first, ...rest] = user.name.split(/\s+/);
  await finderAgentFromPartner(partner.ownerUserId, { firstName: first ?? "", lastName: rest.join(" "), brokerage: user.brokerage, licenseState: user.licenseState, licenseNumber: user.licenseNo, email: user.email, phone: user.phone, contactId: partner.agentContactId }, now).catch(() => null);
  return { ok: true, user, partner, textRecorded };
}

/** "Text me deal updates", recorded on the loan officer's agent contact when the phone is theirs. */
async function recordTextYes(p: Partner, user: PartnerUser, phone: string, now: Date): Promise<boolean> {
  const cs = contactStore();
  const c = await cs.get(p.agentContactId);
  if (!c || c.ownerUserId !== p.ownerUserId || c.kind !== "agent") return false;
  if (c.phone && c.phone !== phone) return false;
  const at = now.toISOString();
  if (!c.phone) await cs.put({ ...c, phone, updatedAt: at });
  await cs.addConsent({ contactId: c.id, channel: "text", purpose: "service", granted: true, evidence: "web_form", proof: TEXT_CONSENT.proof, at, actor: `partner:${user.id}` });
  return true;
}
