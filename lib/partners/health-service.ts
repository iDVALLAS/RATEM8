/**
 * lib/partners/health-service.ts — partnership health for one loan officer's book (D113). SERVER-ONLY.
 *
 * Reads the loan officer's own portal (partners, messages, buyers sent, letters, co-marketing), their own book
 * (closed loans that name the agent; texts, emails and calls with the agent) and their own Agent Finder (closings,
 * brokerage changes, quiet partners, producers not in the portal yet). Nothing here goes to a model, and vendor
 * (RETR, MMI, Modex) or state-file facts are only ever shown to this loan officer.
 *
 * Never read by the agent's side, and never used to decide what an agent gets (lib/partners/health.ts).
 */
import type { User } from "@/lib/accounts/store";
import { contactStore, listAll, type Contact } from "@/lib/contacts/store";
import { touchStore } from "@/lib/messaging/store";
import { finderBook, finderOn, canManageFinder, readBook } from "@/lib/finder/service";
import { firmKey, producerTier, type Tier } from "@/lib/finder/signals";
import { stillLicensed } from "@/lib/finder/rank";
import { isVendorSource, type FinderAgent, type FinderEvent } from "@/lib/finder/types";
import { howWeKnow, reasonLine } from "@/lib/content/agent-finder";
import { PP_HEALTH as H } from "@/lib/content/partner-portal";
import { partnerStore, type CoMarketing, type LetterRequest, type Partner, type Referral } from "./store";
import { partnerBook } from "./invite";
import { portalOn } from "./switch";
import { sharedDeals } from "./deals";
import { buyerFacts, healthDigestText, healthNeeds, HEALTH_MOVED_DAYS, inNameOrder, newest, toSettle, unreadOld, waitingOn, type FinderNote, type HealthFacts, type HealthNeeds } from "./health";

const DAY = 86_400_000;
/** At most this many partners are read on one page view (a book with more shows the first 300 by name). */
export const HEALTH_PARTNERS_CAP = 300;
/** Producers to invite shown at once. */
export const PRODUCERS_SHOWN = 5;
const TIER_ORDER: Record<Tier, number> = { top: 0, strong: 1, rising: 2 };

export type Producer = { agentId: string; name: string; tier: Tier; firm: string | null };
export type HealthView = { rows: HealthFacts[]; needs: HealthNeeds; producers: Producer[]; finder: boolean };

const EMPTY: HealthView = { rows: [], needs: healthNeeds([], new Date()), producers: [], finder: false };

const nameOfContact = (c: Contact | null | undefined) => (c ? [c.firstName, c.lastName].filter(Boolean).join(" ").trim() : "");
const group = <T extends { partnerId: string }>(xs: readonly T[]) => {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(x.partnerId, [...(m.get(x.partnerId) ?? []), x]);
  return m;
};

/** A brokerage change for this partner: Agent Finder's own (a year), else the portal sign-up names a different firm. */
function movedNote(a: FinderAgent | null, events: readonly FinderEvent[], contactFirm: string | null, portalFirm: string | null, now: Date): FinderNote | null {
  if (a) {
    const e = events.filter((x) => (x.kind === "firm_change" || x.kind === "new_in_state") && now.getTime() - Date.parse(`${x.at.slice(0, 10)}T12:00:00Z`) <= HEALTH_MOVED_DAYS * DAY).sort((x, y) => y.at.localeCompare(x.at))[0];
    if (e) return { agentId: a.id, at: e.at, line: reasonLine(e, now), how: howWeKnow(e, now) };
  }
  if (contactFirm && portalFirm && firmKey(contactFirm) && firmKey(portalFirm) && firmKey(contactFirm) !== firmKey(portalFirm)) {
    return { agentId: a?.id ?? "", at: "", line: H.portalFirm(portalFirm), how: H.portalFirmHow(contactFirm, portalFirm) };
  }
  return null;
}

function quietNote(a: FinderAgent | null, events: readonly FinderEvent[], now: Date): FinderNote | null {
  if (!a) return null;
  const e = events.filter((x) => x.kind === "dormant_partner").sort((x, y) => y.at.localeCompare(x.at))[0];
  return e ? { agentId: a.id, at: e.at, line: reasonLine(e, now), how: howWeKnow(e, now) } : null;
}

/**
 * Partnership health for the viewer's book (an assistant sees their loan officer's). `producers`: also list
 * Agent Finder producers who aren't in the portal yet (only for someone who may invite: not assistants).
 */
export async function partnerHealth(actor: User, now = new Date(), opts: { producers?: boolean; partnerId?: string } = {}): Promise<HealthView> {
  if (!portalOn()) return EMPTY;
  const book = partnerBook(actor);
  if (!book) return EMPTY;
  const store = partnerStore();
  const all = (await store.partnersOf(book)).filter((p) => p.ownerUserId === book);
  const partners = (opts.partnerId ? all.filter((p) => p.id === opts.partnerId) : all).slice(0, HEALTH_PARTNERS_CAP);
  const contacts = new Map((await contactStore().getMany(partners.map((p) => p.agentContactId))).filter((c) => c.ownerUserId === book).map((c) => [c.id, c]));

  // Your closed loans that name the agent (the client's own "share updates with" choice, D10).
  const closedBy = new Map<string, Set<string>>();
  if (partners.length) {
    const { contacts: closed } = await listAll({ ownerUserId: book, kind: "contact", rule: { hasClosedDate: true } }).catch(() => ({ contacts: [] as Contact[] }));
    for (const c of closed) {
      const agent = c.partnerUpdates?.agentContactId;
      if (c.ownerUserId !== book || !agent || !c.loan?.closedOn) continue;
      closedBy.set(agent, (closedBy.get(agent) ?? new Set()).add(`c:${c.id}`));
    }
  }

  // Agent Finder in the same book: linked by the agent's contact.
  const finder = finderOn() && finderBook(actor) === book;
  const fb = finder ? await readBook(book).catch(() => null) : null;
  const byContact = new Map<string, FinderAgent>();
  for (const a of fb?.agents ?? []) if (a.contactId && !byContact.has(a.contactId)) byContact.set(a.contactId, a);

  const [refs, letters, pieces] = await Promise.all([store.referralsInBook(book), store.lettersInBook(book), store.piecesInBook(book)]);
  const refsBy = group<Referral>(refs.filter((r) => r.ownerUserId === book));
  const lettersBy = group<LetterRequest>(letters.filter((l) => l.ownerUserId === book));
  const piecesBy = group<CoMarketing>(pieces.filter((x) => x.ownerUserId === book));

  const rows: HealthFacts[] = [];
  for (const p of partners) {
    const c = contacts.get(p.agentContactId) ?? null;
    const user = p.partnerUserId ? await store.user(p.partnerUserId) : null;
    const name = nameOfContact(c) || user?.name || p.email;
    const live = p.status === "active" || p.status === "paused";
    const [msgs, deals, touches] = await Promise.all([store.messages(p.id), live ? sharedDeals(p, now) : Promise.resolve([]), touchStore().forContact(p.agentContactId, 50).catch(() => [])]);
    const a = byContact.get(p.agentContactId) ?? null;
    const events = a ? (fb?.events.get(a.id) ?? []) : [];
    const together = new Set(closedBy.get(p.agentContactId) ?? []);
    // Agent Finder's closings come from your own loans (CD page 5, imports, the loan sync); a vendor's never count here.
    for (const k of a?.closings ?? []) if (!isVendorSource(k.source)) together.add(k.contactId ? `c:${k.contactId}` : `l:${k.loanId ?? k.closedOn}`);
    const open = new Set(deals.filter((d) => !d.closed).map((d) => d.loanId));
    const b = buyerFacts(refsBy.get(p.id) ?? []);
    rows.push({
      partnerId: p.id,
      name,
      first: c?.firstName?.trim() || name.split(/\s+/)[0] || "",
      status: p.status,
      joinedAt: p.joinedAt,
      lastSeenAt: p.lastSeenAt,
      sharedOpen: open.size,
      buyersSent: b.sent,
      buyersYes: b.yes,
      closedTogether: together.size,
      lastContact: newest(...msgs.map((m) => m.at), ...touches.filter((t) => t.status !== "failed" && t.status !== "blocked" && t.status !== "undelivered").map((t) => t.at)),
      unreadOld: unreadOld(msgs, now),
      waiting: live ? waitingOn(msgs, lettersBy.get(p.id) ?? [], open) : 0,
      toSettle: (piecesBy.get(p.id) ?? []).filter(toSettle).length,
      moved: live ? movedNote(a, events, c?.agent?.brokerage ?? null, user?.brokerage ?? null, now) : null,
      quiet: live ? quietNote(a, events, now) : null,
      finderAgentId: a?.id ?? null,
    });
  }

  // Producers your own feed knows who aren't in Agent M8 (or were removed). Only for someone who may invite.
  const producers: Producer[] = [];
  if (opts.producers && fb && canManageFinder(actor)) {
    const inPortal = new Set(all.filter((p) => p.status !== "removed").map((p) => p.agentContactId));
    for (const a of fb.agents) {
      const tier = producerTier(a);
      if (!tier || a.hidden || (a.contactId && inPortal.has(a.contactId))) continue;
      if (!stillLicensed(fb.events.get(a.id) ?? [])) continue;
      producers.push({ agentId: a.id, name: [a.firstName, a.lastName].filter(Boolean).join(" ") || H.anAgent, tier, firm: a.firm });
    }
    producers.sort((x, y) => TIER_ORDER[x.tier] - TIER_ORDER[y.tier] || x.name.localeCompare(y.name));
  }

  const ordered = inNameOrder(rows);
  return { rows: ordered, needs: healthNeeds(ordered, now), producers: producers.slice(0, PRODUCERS_SHOWN), finder: !!fb };
}

/** Agent Finder's view of one agent: are they in your portal, and which workspace. */
export async function portalStatusFor(owner: string, contactId: string | null): Promise<Pick<Partner, "id" | "status"> | null> {
  if (!contactId || !portalOn()) return null;
  const p = await partnerStore().partnerForContact(owner, contactId).catch(() => null);
  return p && p.ownerUserId === owner ? { id: p.id, status: p.status } : null;
}

/** Every partner's status in a book, by agent contact (Agent Finder's cards). */
export async function portalStatuses(owner: string): Promise<Map<string, Pick<Partner, "id" | "status">>> {
  const out = new Map<string, Pick<Partner, "id" | "status">>();
  if (!portalOn()) return out;
  for (const p of await partnerStore().partnersOf(owner).catch(() => [] as Partner[])) if (p.ownerUserId === owner) out.set(p.agentContactId, { id: p.id, status: p.status });
  return out;
}

/** D113: the morning email's Agent M8 line (counts and first names), "" when nothing needs the loan officer. */
export async function partnerDigestLine(user: User, url: string, now = new Date()): Promise<string> {
  if (user.status !== "active" || user.role === "assistant" || !portalOn()) return "";
  const { loPortalOn } = await import("./invite");
  if (!(await loPortalOn(user.id))) return "";
  const v = await partnerHealth(user, now);
  return healthDigestText(v.needs, url);
}
