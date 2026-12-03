/**
 * lib/partners/store.ts — the partner portal's records (D107; build prompt §3). SERVER-ONLY.
 *
 * Neon tables when DATABASE_URL is set, else memory (the same switch every Command Center store uses). Each
 * table is (id, a, b, data jsonb): `a` and `b` are the two columns it's looked up by, indexed.
 *
 *  pp_users        an agent's own sign-in, one per email, across every loan officer they work with (a = email)
 *  pp_partners     one per loan officer–agent pair: the workspace (a = loan officer's user id, b = pp user id)
 *  pp_login_tokens emailed links and codes, stored only as hashes (a = user id)
 *  pp_sessions     sign-ins, stored only as hashes (a = user id)
 *  pp_requests     an agent suggesting another agent; the loan officer decides (a = loan officer's user id)
 *  pp_settings     each loan officer's own portal switch (id = their user id)
 *  pp_messages     D108: messages about a shared deal (a = partner id, b = loan id)
 *  pp_referrals    D109: a buyer an agent sent, and the buyer's own answer (a = partner id, b = loan officer's user id)
 *  pp_letters      D110: an agent asking for a pre-approval letter, and the letter sent (a = partner id, b = loan officer's user id)
 *  pp_preapprovals D110: what the loan officer approved, on file per loan (id = loan id, a = loan officer's user id)
 *  pp_comarketing  D111: a shared marketing piece, each side's fair share and the agreement (a = partner id, b = loan officer's user id)
 *  pp_notes        D112: a loan officer's monthly market note for their agents (a = loan officer's user id, b = month)
 *
 * Seams for later patches are types only (lib/partners/future.ts): pp_events (D113).
 */
import { neon } from "@neondatabase/serverless";
import { databaseUrl } from "@/lib/m8/server";
import { BUYER_CHANNELS, PRICE_RANGES, TIMELINES, type BuyerChannel, type PriceRange, type Timeline } from "./referral-fields";

export type PartnerUser = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  licenseState: string | null;
  licenseNo: string | null;
  brokerage: string | null;
  createdAt: string;
  status: "active" | "disabled";
};

export type PartnerStatus = "invited" | "active" | "paused" | "removed";
export const PARTNER_STATUSES: readonly PartnerStatus[] = ["invited", "active", "paused", "removed"];

export type PartnerSettings = {
  /** The agent ticked "Text me deal updates" and the consent was recorded on the loan officer's agent contact. */
  textUpdates: boolean;
  /** D108: bumping it revokes the agent's calendar link. */
  icalVersion: number;
  /** D112: "Remind me in 2 weeks" on a check-in: no reminder for this agent before this time. */
  checkInAfter?: string | null;
};

export type Partner = {
  id: string;
  /** The loan officer whose book the agent contact is in. */
  ownerUserId: string;
  agentContactId: string;
  partnerUserId: string | null;
  /** The address the invite went to (lowercase). */
  email: string;
  status: PartnerStatus;
  invitedAt: string;
  invitedBy: string;
  joinedAt: string | null;
  lastSeenAt: string | null;
  /** Resend bumps it: an older link no longer opens the join page. */
  inviteVersion: number;
  settings: PartnerSettings;
};

export type LoginToken = { id: string; userId: string; expiresAt: string; used: boolean };
export type Session = { id: string; userId: string; expiresAt: string };

export type AgentRequest = {
  id: string;
  ownerUserId: string;
  fromPartnerId: string;
  name: string;
  email: string;
  brokerage: string | null;
  at: string;
  status: "waiting" | "approved" | "declined";
  decidedAt: string | null;
  decidedBy: string | null;
};

export type LoPortal = { id: string; off: boolean; updatedAt: string; updatedBy: string };

/** D108: a message about one shared deal (or the general thread, loanId "general"). */
export type PortalMessage = { id: string; partnerId: string; loanId: string; from: "lo" | "agent"; by: string; body: string; at: string; readAt: string | null; /** D110: the letter request this message is about. */ letterId?: string | null };

/**
 * D110: what the loan officer approved for a loan, recorded by them from their loan system. A pre-approval letter can
 * never state a higher price or a later date than this. Never a rate, a loan amount or anything from the credit file.
 */
export type PreApproval = { id: string; ownerUserId: string; maxPriceCents: number; goodThrough: string; setAt: string; setBy: string };

/** D110: an agent's ask for a pre-approval letter on a shared deal, and what the loan officer did with it. */
export type LetterRequest = {
  id: string;
  partnerId: string;
  ownerUserId: string;
  loanId: string;
  contactId: string;
  /** The purchase price the agent asked for, in cents. */
  askedCents: number;
  address: string | null;
  at: string;
  /** The agent's portal sign-in that asked. */
  by: string;
  status: "waiting" | "sent" | "closed";
  /** The PDF, in the loan's forms (lib/forms). */
  formId: string | null;
  sentCents: number | null;
  goodThrough: string | null;
  sentAddress: string | null;
  sentAt: string | null;
  sentBy: string | null;
  closedAt: string | null;
  /** The loan officer opened it (Home's card goes away only when it's answered). */
  seenAt: string | null;
};

/** D111: what a shared marketing piece is. */
export const COMARKETING_KINDS = ["open_house", "class", "mailer", "social_post", "email", "event"] as const;
export type CoMarketingKind = (typeof COMARKETING_KINDS)[number];
/** D111: whose a cost line is: both sides' (split by the fair share), only the loan officer's, or only the agent's. */
export type CostWhose = "shared" | "lo" | "agent";
export type CostLine = { label: string; cents: number; whose: CostWhose };
/** D111: who pays the vendor: each side pays its own share directly, or one pays and the other pays them back. */
export type PaidBy = "each" | "lo_first" | "agent_first";

/**
 * D111: a co-marketing piece planned by a loan officer with one agent. Each side pays its fair share of the piece by
 * how much of it is theirs (50/50 by default), never by buyers or loans it brings. The agent agrees to the exact terms
 * (`terms` is their hash); any change after that needs their yes again. `log` is the agreement record.
 */
export type CoMarketing = {
  id: string;
  partnerId: string;
  ownerUserId: string;
  kind: CoMarketingKind;
  title: string;
  /** YYYY-MM-DD, or null. */
  date: string | null;
  time: string | null;
  /** The listing's address, or the area. */
  place: string | null;
  /** Who it's aimed at, by place and interest in homes only (mailers, emails, posts). */
  audience: string | null;
  lines: CostLine[];
  /** The loan officer's fair share of the shared lines, 0–100 (their part of the space or the use). */
  loPct: number;
  /** Why that split is fair (needed when it isn't 50/50). Never about buyers, loans or referrals. */
  basis: string | null;
  paidBy: PaidBy;
  /** The piece's words, with fields in braces ({address}, {date}); both sign-offs are added when it's shown. */
  words: string;
  status: "draft" | "proposed" | "agreed" | "declined" | "cancelled" | "done";
  /** Hash of the terms the agent was shown and agreed to. */
  terms: string | null;
  proposedAt: string | null;
  agreedAt: string | null;
  /** The agent's portal sign-in that agreed. */
  agreedBy: string | null;
  /** The loan officer's share, as a draft in their Expenses (D37). */
  expenseId: string | null;
  /** Whoever paid first was paid back the other side's share. */
  settledAt: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  /** The agreement record: what happened, when and by whom (ids and sums only). */
  log: { at: string; what: string; by: string }[];
};

export { BUYER_CHANNELS, PRICE_RANGES, TIMELINES, type BuyerChannel, type PriceRange, type Timeline };

/**
 * D112: a loan officer's monthly market note for the agents in their portal. Never a rate or a rate forecast; nothing
 * of value. Agents see it only once the loan officer shares it (preview + hold); one share a month.
 */
export type MarketNote = {
  id: string;
  ownerUserId: string;
  /** "YYYY-MM" (Pacific): one note a month. */
  month: string;
  title: string;
  /** The area it's about, as the loan officer wrote it ("North Seattle"). */
  area: string;
  body: string;
  status: "draft" | "shared" | "withdrawn";
  /** How the words came to be: typed, drafted by M8 from the loan officer's notes, or the plain template. */
  source: "typed" | "m8" | "template";
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  sharedAt: string | null;
  sharedBy: string | null;
  /** Emails that went to agents when it was shared, and the ones the gate held. */
  emailed: number;
  held: number;
};

/**
 * D109: a buyer an agent sent. The agent's tick ("my buyer asked me to connect them with you") is never consent:
 * `answer` is the buyer's own, from their own link. No SSN, birth date or account number is ever kept here.
 */
export type Referral = {
  id: string;
  partnerId: string;
  ownerUserId: string;
  /** The agent's portal sign-in that sent it. */
  partnerUserId: string;
  /** The buyer's contact in the loan officer's book (made by this referral, or already there). */
  contactId: string;
  /** This referral added the contact to the book (it wasn't there before). */
  created: boolean;
  buyerFirst: string;
  buyerLast: string;
  buyerEmail: string;
  buyerPhone: string | null;
  /** Two-letter state they're buying in; the gate's time zone and state rules read it from the contact. */
  buyerState: string | null;
  timeline: Timeline;
  priceRange: PriceRange | null;
  notes: string | null;
  at: string;
  /** The confirmation email to the buyer went out (else why not, in plain words). */
  emailed: boolean;
  emailNote: string | null;
  /** Bumped to retire an older confirmation link. */
  linkVersion: number;
  /** The buyer's own answer from their link. */
  answer: { yes: boolean; channels: BuyerChannel[]; shareUpdates: boolean; at: string } | null;
  /** The loan officer opened it (Home's card goes away). */
  seenAt: string | null;
  /** The last "Send their link again". */
  resentAt: string | null;
};

type Table<T extends { id: string }> = {
  get(id: string): Promise<T | null>;
  put(doc: T): Promise<void>;
  del(id: string): Promise<void>;
  by(col: "a" | "b", v: string, limit?: number): Promise<T[]>;
};
type Keys<T> = { a?: (d: T) => string | null; b?: (d: T) => string | null };

function memoryTable<T extends { id: string }>(keys: Keys<T>): Table<T> {
  const m = new Map<string, T>();
  const copy = (d: T) => JSON.parse(JSON.stringify(d)) as T;
  return {
    async get(id) {
      const d = m.get(id);
      return d ? copy(d) : null;
    },
    async put(d) {
      m.set(d.id, copy(d));
    },
    async del(id) {
      m.delete(id);
    },
    async by(col, v, limit = 5000) {
      const k = keys[col];
      return k ? [...m.values()].filter((d) => k(d) === v).slice(0, limit).map(copy) : [];
    },
  };
}

type Q = (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
function neonTable<T extends { id: string }>(q: Q, name: string, keys: Keys<T>): Table<T> {
  let ready: Promise<unknown> | null = null;
  const init = () =>
    (ready ??= (async () => {
      await q(`CREATE TABLE IF NOT EXISTS ${name} (id text PRIMARY KEY, a text, b text, data jsonb NOT NULL)`);
      await q(`CREATE INDEX IF NOT EXISTS ${name}_a ON ${name} (a)`);
      await q(`CREATE INDEX IF NOT EXISTS ${name}_b ON ${name} (b)`);
    })().catch((e) => {
      ready = null;
      throw e;
    }));
  const row = (r: Record<string, unknown>) => (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as T;
  return {
    async get(id) {
      await init();
      const r = await q(`SELECT data FROM ${name} WHERE id = $1`, [id]);
      return r[0] ? row(r[0]) : null;
    },
    async put(d) {
      await init();
      await q(`INSERT INTO ${name} (id, a, b, data) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET a = EXCLUDED.a, b = EXCLUDED.b, data = EXCLUDED.data`, [d.id, keys.a?.(d) ?? null, keys.b?.(d) ?? null, JSON.stringify(d)]);
    },
    async del(id) {
      await init();
      await q(`DELETE FROM ${name} WHERE id = $1`, [id]);
    },
    async by(col, v, limit = 5000) {
      await init();
      return (await q(`SELECT data FROM ${name} WHERE ${col === "a" ? "a" : "b"} = $1 LIMIT ${Math.max(1, Math.min(5000, Math.floor(limit)))}`, [v])).map(row);
    },
  };
}

const KEYS = {
  users: { a: (d: PartnerUser) => d.email } as Keys<PartnerUser>,
  partners: { a: (d: Partner) => d.ownerUserId, b: (d: Partner) => d.partnerUserId } as Keys<Partner>,
  tokens: { a: (d: LoginToken) => d.userId } as Keys<LoginToken>,
  sessions: { a: (d: Session) => d.userId } as Keys<Session>,
  requests: { a: (d: AgentRequest) => d.ownerUserId } as Keys<AgentRequest>,
  settings: {} as Keys<LoPortal>,
  messages: { a: (d: PortalMessage) => d.partnerId, b: (d: PortalMessage) => d.loanId } as Keys<PortalMessage>,
  referrals: { a: (d: Referral) => d.partnerId, b: (d: Referral) => d.ownerUserId } as Keys<Referral>,
  letters: { a: (d: LetterRequest) => d.partnerId, b: (d: LetterRequest) => d.ownerUserId } as Keys<LetterRequest>,
  preapprovals: { a: (d: PreApproval) => d.ownerUserId } as Keys<PreApproval>,
  comarketing: { a: (d: CoMarketing) => d.partnerId, b: (d: CoMarketing) => d.ownerUserId } as Keys<CoMarketing>,
  notes: { a: (d: MarketNote) => d.ownerUserId, b: (d: MarketNote) => d.month } as Keys<MarketNote>,
};

type Tables = {
  users: Table<PartnerUser>;
  partners: Table<Partner>;
  tokens: Table<LoginToken>;
  sessions: Table<Session>;
  requests: Table<AgentRequest>;
  settings: Table<LoPortal>;
  messages: Table<PortalMessage>;
  referrals: Table<Referral>;
  letters: Table<LetterRequest>;
  preapprovals: Table<PreApproval>;
  comarketing: Table<CoMarketing>;
  notes: Table<MarketNote>;
};

export class PartnerStore {
  constructor(private t: Tables) {}
  // ---- Agents' own sign-ins ----
  user(id: string) {
    return this.t.users.get(id);
  }
  async userByEmail(email: string) {
    return (await this.t.users.by("a", email.trim().toLowerCase(), 1))[0] ?? null;
  }
  putUser(u: PartnerUser) {
    return this.t.users.put({ ...u, email: u.email.trim().toLowerCase() });
  }
  // ---- Workspaces (one per loan officer–agent pair) ----
  partner(id: string) {
    return this.t.partners.get(id);
  }
  partnersOf(ownerUserId: string) {
    return this.t.partners.by("a", ownerUserId);
  }
  partnersFor(partnerUserId: string) {
    return this.t.partners.by("b", partnerUserId, 200);
  }
  async partnerForContact(ownerUserId: string, agentContactId: string) {
    return (await this.partnersOf(ownerUserId)).find((p) => p.agentContactId === agentContactId) ?? null;
  }
  putPartner(p: Partner) {
    return this.t.partners.put(p);
  }
  // ---- Emailed links and codes (hashes only) ----
  putToken(hash: string, userId: string, expiresAt: string) {
    return this.t.tokens.put({ id: hash, userId, expiresAt, used: false });
  }
  /** Single use: the user id if the token is live, and it's spent either way. */
  async consumeToken(hash: string, nowIso: string): Promise<string | null> {
    const t = await this.t.tokens.get(hash);
    if (!t) return null;
    await this.t.tokens.del(hash);
    return !t.used && t.expiresAt > nowIso ? t.userId : null;
  }
  // ---- Sessions (hashes only) ----
  putSession(hash: string, userId: string, expiresAt: string) {
    return this.t.sessions.put({ id: hash, userId, expiresAt });
  }
  async sessionUser(hash: string, nowIso: string): Promise<string | null> {
    const s = await this.t.sessions.get(hash);
    return s && s.expiresAt > nowIso ? s.userId : null;
  }
  deleteSession(hash: string) {
    return this.t.sessions.del(hash);
  }
  async deleteSessionsFor(userId: string): Promise<number> {
    const all = await this.t.sessions.by("a", userId);
    for (const s of all) await this.t.sessions.del(s.id);
    return all.length;
  }
  // ---- Agents suggesting agents (the loan officer decides) ----
  requestsOf(ownerUserId: string) {
    return this.t.requests.by("a", ownerUserId, 500);
  }
  request(id: string) {
    return this.t.requests.get(id);
  }
  putRequest(r: AgentRequest) {
    return this.t.requests.put(r);
  }
  // ---- Each loan officer's switch ----
  loPortal(ownerUserId: string) {
    return this.t.settings.get(ownerUserId);
  }
  putLoPortal(x: LoPortal) {
    return this.t.settings.put(x);
  }
  // ---- D108: messages about a shared deal ----
  messages(partnerId: string) {
    return this.t.messages.by("a", partnerId, 2000);
  }
  putMessage(m: PortalMessage) {
    return this.t.messages.put(m);
  }
  // ---- D109: buyers an agent sent ----
  referral(id: string) {
    return this.t.referrals.get(id);
  }
  referralsOf(partnerId: string) {
    return this.t.referrals.by("a", partnerId, 2000);
  }
  referralsInBook(ownerUserId: string) {
    return this.t.referrals.by("b", ownerUserId, 5000);
  }
  putReferral(r: Referral) {
    return this.t.referrals.put(r);
  }
  // ---- D110: pre-approval letters ----
  letter(id: string) {
    return this.t.letters.get(id);
  }
  lettersOf(partnerId: string) {
    return this.t.letters.by("a", partnerId, 2000);
  }
  lettersInBook(ownerUserId: string) {
    return this.t.letters.by("b", ownerUserId, 5000);
  }
  putLetter(l: LetterRequest) {
    return this.t.letters.put(l);
  }
  preApproval(loanId: string) {
    return this.t.preapprovals.get(loanId);
  }
  putPreApproval(x: PreApproval) {
    return this.t.preapprovals.put(x);
  }
  // ---- D111: co-marketing ----
  piece(id: string) {
    return this.t.comarketing.get(id);
  }
  piecesOf(partnerId: string) {
    return this.t.comarketing.by("a", partnerId, 500);
  }
  piecesInBook(ownerUserId: string) {
    return this.t.comarketing.by("b", ownerUserId, 5000);
  }
  putPiece(x: CoMarketing) {
    return this.t.comarketing.put(x);
  }
  // ---- D112: market notes ----
  note(id: string) {
    return this.t.notes.get(id);
  }
  notesOf(ownerUserId: string) {
    return this.t.notes.by("a", ownerUserId, 500);
  }
  putNote(x: MarketNote) {
    return this.t.notes.put(x);
  }
}

const memoryTables = (): Tables => ({
  users: memoryTable(KEYS.users),
  partners: memoryTable(KEYS.partners),
  tokens: memoryTable(KEYS.tokens),
  sessions: memoryTable(KEYS.sessions),
  requests: memoryTable(KEYS.requests),
  settings: memoryTable(KEYS.settings),
  messages: memoryTable(KEYS.messages),
  referrals: memoryTable(KEYS.referrals),
  letters: memoryTable(KEYS.letters),
  preapprovals: memoryTable(KEYS.preapprovals),
  comarketing: memoryTable(KEYS.comarketing),
  notes: memoryTable(KEYS.notes),
});

let override: PartnerStore | null = null;
let neonStore: PartnerStore | null = null;
const g = globalThis as unknown as { __lm8PartnerMemory?: PartnerStore };
export const newMemoryPartnerStore = () => new PartnerStore(memoryTables());
export const setPartnerStoreForTests = (s: PartnerStore | null) => void (override = s);

export function partnerStore(): PartnerStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return (g.__lm8PartnerMemory ??= newMemoryPartnerStore());
  if (!neonStore) {
    const sql = neon(url);
    const q: Q = (t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>;
    neonStore = new PartnerStore({
      users: neonTable(q, "pp_users", KEYS.users),
      partners: neonTable(q, "pp_partners", KEYS.partners),
      tokens: neonTable(q, "pp_login_tokens", KEYS.tokens),
      sessions: neonTable(q, "pp_sessions", KEYS.sessions),
      requests: neonTable(q, "pp_requests", KEYS.requests),
      settings: neonTable(q, "pp_settings", KEYS.settings),
      messages: neonTable(q, "pp_messages", KEYS.messages),
      referrals: neonTable(q, "pp_referrals", KEYS.referrals),
      letters: neonTable(q, "pp_letters", KEYS.letters),
      preapprovals: neonTable(q, "pp_preapprovals", KEYS.preapprovals),
      comarketing: neonTable(q, "pp_comarketing", KEYS.comarketing),
      notes: neonTable(q, "pp_notes", KEYS.notes),
    });
  }
  return neonStore;
}
