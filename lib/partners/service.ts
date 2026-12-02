/**
 * lib/partners/service.ts — the partner portal's everyday work (D107). SERVER-ONLY.
 *
 * Loan officer's side: the list of their own partners (never the platform's: an owner sees only their own, so
 * no one ever sees which other loan officers an agent works with), Pause / Resume / Remove (loan officers, team
 * leads and the owner for their own; assistants invite and resend only), the agents' suggestions waiting for a
 * decision, and the loan officer's own portal switch.
 *
 * Agent's side: which workspaces they may open (one per loan officer, joined and not paused), the one open now,
 * and suggesting another agent (the loan officer decides; nothing is earned, build prompt §7.2).
 */
import { randomBytes } from "node:crypto";
import type { User } from "@/lib/accounts/store";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { addContact } from "@/lib/contacts/manage";
import { incr } from "@/lib/m8/kv";
import { PARTNERS_PAGE as L, PORTAL as P, PORTAL_ERRORS as E } from "@/lib/content/partner-portal";
import { partnerStore, type AgentRequest, type Partner, type PartnerUser } from "./store";
import { EMAIL, openWorkspaces } from "./auth";
import { loPortalOn, partnerBook } from "./invite";
import { portalOn } from "./switch";

const nameOf = (c: Contact | null) => (c ? [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || "Agent" : "Agent");

export type PartnerRow = { partner: Partner; contact: Contact | null; name: string; brokerage: string | null; user: PartnerUser | null };

/** This loan officer's partners (an assistant sees their loan officer's), newest first, removed ones last. */
export async function partnersView(actor: User): Promise<PartnerRow[]> {
  const book = partnerBook(actor);
  if (!book) return [];
  const store = partnerStore();
  const all = await store.partnersOf(book);
  const contacts = new Map((await contactStore().getMany(all.map((p) => p.agentContactId))).map((c) => [c.id, c]));
  const rows = await Promise.all(
    all.map(async (p) => {
      const c = contacts.get(p.agentContactId) ?? null;
      const user = p.partnerUserId ? await store.user(p.partnerUserId) : null;
      return { partner: p, contact: c, name: c ? nameOf(c) : user?.name || p.email, brokerage: c?.agent?.brokerage ?? user?.brokerage ?? null, user };
    }),
  );
  const rank = (s: Partner["status"]) => (s === "removed" ? 1 : 0);
  return rows.sort((a, b) => rank(a.partner.status) - rank(b.partner.status) || b.partner.invitedAt.localeCompare(a.partner.invitedAt));
}

/** Agents in the book with an email who haven't been invited (or were removed), for the Invite list. */
export async function invitable(actor: User, limit = 50): Promise<Contact[]> {
  const book = partnerBook(actor);
  if (!book) return [];
  const taken = new Set((await partnerStore().partnersOf(book)).filter((p) => p.status !== "removed").map((p) => p.agentContactId));
  const { contacts } = await contactStore().list({ ownerUserId: book, kind: "agent", limit: 500 });
  return contacts.filter((c) => !!c.email && !taken.has(c.id) && !c.locked).slice(0, limit);
}

export type Manage = "pause" | "resume" | "remove";

/** Pause, resume or remove one of your own partners. Assistants can't (they invite and resend only). */
export async function setPartnerStatus(actor: User, partnerId: string, what: Manage, now = new Date()): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (actor.status !== "active") return { ok: false, error: E.noSee };
  if (actor.role === "assistant") return { ok: false, error: E.assistantManage };
  const store = partnerStore();
  const p = await store.partner(partnerId);
  if (!p || p.ownerUserId !== actor.id) return { ok: false, error: "No such partner." };
  const c = await contactStore().get(p.agentContactId);
  const name = nameOf(c);
  const next: Partner["status"] = what === "pause" ? "paused" : what === "remove" ? "removed" : p.partnerUserId ? "active" : "invited";
  if (what === "pause" && p.status !== "active" && p.status !== "invited") return { ok: false, error: "Only an active or invited partner can be paused." };
  if (what === "resume" && p.status !== "paused") return { ok: false, error: "Only a paused partner can be resumed." };
  if (what === "remove" && p.status === "removed") return { ok: true, message: L.removed(name) };
  // Removing or pausing also makes any outstanding invite link useless (its version no longer matches).
  await store.putPartner({ ...p, status: next, inviteVersion: what === "resume" ? p.inviteVersion : p.inviteVersion + 1 });
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: `partner.${what}`, detail: { partnerId } });
  return { ok: true, message: what === "pause" ? L.paused(name) : what === "resume" ? L.resumed(name) : L.removed(name) };
}

/** The loan officer's own switch. Off: invites can't go out and their agents see "not available". */
export async function setLoPortal(actor: User, on: boolean, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  if (actor.status !== "active" || actor.role === "assistant") return { ok: false, error: E.assistantManage };
  await partnerStore().putLoPortal({ id: actor.id, off: !on, updatedAt: now.toISOString(), updatedBy: actor.email });
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: "partner.portal_switch", detail: { on } });
  return { ok: true };
}

export async function waitingRequests(actor: User): Promise<AgentRequest[]> {
  const book = partnerBook(actor);
  if (!book) return [];
  return (await partnerStore().requestsOf(book)).filter((r) => r.status === "waiting").sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Approve: the suggested agent is added to the book as an agent (or found there by email) and the invite opens
 * for the loan officer to preview and hold to send, the same as any invite. Decline drops it. Loan officers only.
 */
export async function decideRequest(actor: User, requestId: string, approve: boolean, now = new Date()): Promise<{ ok: true; contactId: string | null; message: string } | { ok: false; error: string }> {
  if (actor.status !== "active" || actor.role === "assistant") return { ok: false, error: E.assistantManage };
  const store = partnerStore();
  const r = await store.request(requestId);
  if (!r || r.ownerUserId !== actor.id || r.status !== "waiting") return { ok: false, error: "That suggestion is gone." };
  let contactId: string | null = null;
  if (approve) {
    const [first, ...rest] = r.name.split(/\s+/);
    const from = await store.partner(r.fromPartnerId);
    const fromContact = from ? await contactStore().get(from.agentContactId) : null;
    const added = await addContact(actor, "agent", { firstName: first ?? r.name, lastName: rest.join(" "), email: r.email, provenance: "agent_partner", how: L.suggestedBy(nameOf(fromContact)), brokerage: r.brokerage ?? "" }, now);
    contactId = added.ok ? added.id : (added.existingId ?? null);
    if (!contactId) return { ok: false, error: Object.values(added.ok ? {} : added.errors)[0] ?? "Couldn't add them." };
  }
  await store.putRequest({ ...r, status: approve ? "approved" : "declined", decidedAt: now.toISOString(), decidedBy: actor.email });
  await accountStore().audit({ at: now.toISOString(), actor: actor.email, action: approve ? "partner.request_approve" : "partner.request_decline", detail: { requestId } });
  return { ok: true, contactId, message: approve ? "" : L.declined };
}

// ---- Agent's side ----

export type Workspace = { partner: Partner; lo: User; loFirst: string };

/** The agent's open workspaces (joined, not paused or removed, loan officer active with their portal on). */
export async function workspacesFor(user: PartnerUser): Promise<Workspace[]> {
  if (!portalOn()) return [];
  const out: Workspace[] = [];
  for (const p of openWorkspaces(await partnerStore().partnersFor(user.id))) {
    const lo = await accountStore().userById(p.ownerUserId);
    if (!lo || lo.status !== "active" || !(await loPortalOn(p.ownerUserId))) continue;
    out.push({ partner: p, lo, loFirst: (lo.name || "").split(/\s+/)[0] || "your loan officer" });
  }
  return out;
}

/** The workspace to show: the one asked for if it's theirs, else the first. Marks it seen (at most every 10 minutes). */
export async function pickWorkspace(user: PartnerUser, wanted: string | null | undefined, now = new Date()): Promise<{ current: Workspace | null; all: Workspace[] }> {
  const all = await workspacesFor(user);
  const current = all.find((w) => w.partner.id === wanted) ?? all[0] ?? null;
  if (current) {
    const last = current.partner.lastSeenAt ? Date.parse(current.partner.lastSeenAt) : 0;
    if (now.getTime() - last > 600_000) {
      const fresh = await partnerStore().partner(current.partner.id);
      if (fresh) await partnerStore().putPartner({ ...fresh, lastSeenAt: now.toISOString() });
    }
  }
  return { current, all };
}

/** "Suggest an agent": goes to this workspace's loan officer to decide. Five a day. Nothing is earned. */
export async function suggestAgent(user: PartnerUser, ws: Workspace, input: { name?: unknown; email?: unknown; brokerage?: unknown }, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const email = String(input.email ?? "").trim().toLowerCase().slice(0, 254);
  const brokerage = String(input.brokerage ?? "").replace(/\s+/g, " ").trim().slice(0, 100) || null;
  if (name.length < 2) return { ok: false, error: P.invite.errors.name };
  if (!EMAIL.test(email)) return { ok: false, error: P.invite.errors.email };
  if (email === user.email) return { ok: false, error: P.invite.errors.self };
  if ((await incr(`pp:suggest:${user.id}:${now.toISOString().slice(0, 10)}`, 90_000)) > 5) return { ok: false, error: P.invite.errors.many };
  const r: AgentRequest = { id: `ppr_${randomBytes(9).toString("base64url")}`, ownerUserId: ws.partner.ownerUserId, fromPartnerId: ws.partner.id, name, email, brokerage, at: now.toISOString(), status: "waiting", decidedAt: null, decidedBy: null };
  await partnerStore().putRequest(r);
  await accountStore().audit({ at: r.at, actor: `partner:${user.id}`, action: "partner.suggest", detail: { requestId: r.id, partnerId: ws.partner.id } });
  return { ok: true };
}
