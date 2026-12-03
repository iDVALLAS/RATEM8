/**
 * lib/finder/store.ts — Agent Finder's records (D106). SERVER-ONLY. Neon (`cc_finder_*`) when
 * DATABASE_URL is set, in memory otherwise.
 *
 * Agents and their events are kept per loan officer's book (`owner_user_id`) and read only by
 * book. Public-file events are kept once, as "platform" rows, with no book's data in them. The
 * removal list is the only data that reaches across books, and it holds a license key and a
 * hash of the email, never the address.
 *
 * D106.1: a state's list can hold 400,000 people, so its snapshot is kept in parts
 * (`cc_finder_snapshot_parts`), and platform events carry their license and state as columns, so a
 * book reads only the ones about its own agents, its partner loan officers or its states.
 */
import { neon } from "@neondatabase/serverless";
import { databaseUrl } from "@/lib/m8/server";
import type { Snapshot } from "./engine";
import type { FinderAgent, FinderEvent, VendorId } from "./types";

export type FinderKey = { hash: string; ownerUserId: string; vendor: VendorId; label: string; createdAt: string; lastUsedAt: string | null };
export type RemovalStatus = "pending" | "review" | "confirmed" | "rejected";
export type Removal = {
  id: string;
  licenseKey: string | null;
  emailHash: string;
  state: string;
  /** The last characters of the license number, for the owner's review list. */
  licenseHint: string;
  status: RemovalStatus;
  tokenHash: string | null;
  createdAt: string;
  decidedAt: string | null;
};
/** A request suppresses at once, before it's confirmed; only "Not genuine" (rejected) lets the agent back. */
export const SUPPRESSING: readonly RemovalStatus[] = ["pending", "review", "confirmed"];

export interface FinderStore {
  agents(owner: string): Promise<FinderAgent[]>;
  agent(owner: string, id: string): Promise<FinderAgent | null>;
  putAgents(list: FinderAgent[]): Promise<void>;
  deleteAgent(owner: string, id: string): Promise<void>;
  /** Across every book: agents with this license key or email hash. Returns how many went. */
  deleteMatching(licenseKey: string | null, emailHash: string | null): Promise<number>;
  events(owner: string): Promise<FinderEvent[]>;
  /** Replaces the book's worked-out events (own files and public-file joins); vendor deliveries stay. */
  replaceDerived(owner: string, events: FinderEvent[]): Promise<void>;
  addEvents(events: FinderEvent[]): Promise<void>;
  platformEvents(since: string): Promise<FinderEvent[]>;
  /** D106.1: platform events since a date about these licenses (core keys, NMLS IDs), or in these states. */
  platformEventsFor(q: PlatformQuery): Promise<FinderEvent[]>;
  /** D106.1: drops platform events older than this date; returns how many. */
  prunePlatform(before: string): Promise<number>;
  snapshot(source: string): Promise<Snapshot | null>;
  putSnapshot(s: Snapshot): Promise<void>;
  putKey(k: FinderKey): Promise<void>;
  key(hash: string): Promise<FinderKey | null>;
  touchKey(hash: string, at: string): Promise<void>;
  keys(owner: string): Promise<FinderKey[]>;
  deleteKey(owner: string, hash: string): Promise<void>;
  addRemoval(r: Removal): Promise<void>;
  removals(): Promise<Removal[]>;
  setRemoval(id: string, status: RemovalStatus, at: string): Promise<Removal | null>;
  meta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
}

const clone = <T>(x: T): T => structuredClone(x);

/** Keys or states (one query each, joined); at most PLATFORM_CAP rows, newest first. */
export type PlatformQuery = { since: string; keys?: string[]; states?: string[]; /** Loan officer events only, from these states' files. */ loStates?: string[] };
export const PLATFORM_CAP = 50000;
/** A snapshot is kept in parts of this many people (a state's list can hold 400,000). */
export const SNAPSHOT_PART = 20000;
const platformMatch = (e: FinderEvent, q: PlatformQuery, keys: Set<string> | null, states: Set<string> | null, loStates: Set<string> | null) =>
  e.ownerUserId === "platform" &&
  e.at >= q.since &&
  ((keys !== null && ((!!e.subject && keys.has(e.subject.key)) || (!!e.detail.fromKey && keys.has(e.detail.fromKey)))) ||
    (states !== null && states.has(e.detail.state ?? "")) ||
    (loStates !== null && e.subject?.kind === "lo" && loStates.has(e.detail.state ?? "")));

export class MemoryFinderStore implements FinderStore {
  private a = new Map<string, FinderAgent>();
  private e = new Map<string, FinderEvent>();
  private snaps = new Map<string, Snapshot>();
  private k = new Map<string, FinderKey>();
  private r = new Map<string, Removal>();
  private m = new Map<string, string>();
  async agents(owner: string) {
    return [...this.a.values()].filter((x) => x.ownerUserId === owner).map(clone);
  }
  async agent(owner: string, id: string) {
    const x = this.a.get(id);
    return x && x.ownerUserId === owner ? clone(x) : null;
  }
  async putAgents(list: FinderAgent[]) {
    for (const x of list) this.a.set(x.id, clone(x));
  }
  async deleteAgent(owner: string, id: string) {
    if (this.a.get(id)?.ownerUserId !== owner) return;
    this.a.delete(id);
    for (const [k, ev] of this.e) if (ev.agentId === id) this.e.delete(k);
  }
  async deleteMatching(licenseKey: string | null, emailHash: string | null) {
    let n = 0;
    for (const [id, x] of this.a) {
      if ((licenseKey && x.licenseKey === licenseKey) || (emailHash && x.emailHashes.includes(emailHash))) {
        this.a.delete(id);
        for (const [k, ev] of this.e) if (ev.agentId === id) this.e.delete(k);
        n++;
      }
    }
    return n;
  }
  async events(owner: string) {
    return [...this.e.values()].filter((x) => x.ownerUserId === owner).map(clone);
  }
  async replaceDerived(owner: string, events: FinderEvent[]) {
    for (const [k, ev] of this.e) if (ev.ownerUserId === owner && ev.origin !== "delivery") this.e.delete(k);
    for (const ev of events) this.e.set(ev.id, clone(ev));
  }
  async addEvents(events: FinderEvent[]) {
    for (const ev of events) if (!this.e.has(ev.id)) this.e.set(ev.id, clone(ev));
  }
  async platformEvents(since: string) {
    return [...this.e.values()].filter((x) => x.ownerUserId === "platform" && x.at >= since).map(clone);
  }
  async platformEventsFor(q: PlatformQuery) {
    const keys = q.keys ? new Set(q.keys) : null;
    const states = q.states ? new Set(q.states) : null;
    const loStates = q.loStates ? new Set(q.loStates) : null;
    return [...this.e.values()]
      .filter((x) => platformMatch(x, q, keys, states, loStates))
      .sort((x, y) => y.at.localeCompare(x.at))
      .slice(0, PLATFORM_CAP)
      .map(clone);
  }
  async prunePlatform(before: string) {
    let n = 0;
    for (const [k, ev] of this.e) if (ev.ownerUserId === "platform" && ev.at < before && this.e.delete(k)) n++;
    return n;
  }
  async snapshot(source: string) {
    const s = this.snaps.get(source);
    return s ? clone(s) : null;
  }
  async putSnapshot(s: Snapshot) {
    this.snaps.set(s.source, clone(s));
  }
  async putKey(k: FinderKey) {
    this.k.set(k.hash, clone(k));
  }
  async key(hash: string) {
    const x = this.k.get(hash);
    return x ? clone(x) : null;
  }
  async touchKey(hash: string, at: string) {
    const x = this.k.get(hash);
    if (x) x.lastUsedAt = at;
  }
  async keys(owner: string) {
    return [...this.k.values()].filter((x) => x.ownerUserId === owner).map(clone);
  }
  async deleteKey(owner: string, hash: string) {
    if (this.k.get(hash)?.ownerUserId === owner) this.k.delete(hash);
  }
  async addRemoval(r: Removal) {
    this.r.set(r.id, clone(r));
  }
  async removals() {
    return [...this.r.values()].map(clone).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  }
  async setRemoval(id: string, status: RemovalStatus, at: string) {
    const x = this.r.get(id);
    if (!x) return null;
    x.status = status;
    x.decidedAt = at;
    if (status === "confirmed" || status === "rejected") x.tokenHash = null;
    return clone(x);
  }
  async meta(key: string) {
    return this.m.get(key) ?? null;
  }
  async setMeta(key: string, value: string) {
    this.m.set(key, value);
  }
}

type Row = Record<string, unknown>;
type Query = (text: string, params?: unknown[]) => Promise<Row[]>;
const json = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

export class NeonFinderStore implements FinderStore {
  private ready: Promise<void> | null = null;
  constructor(private q: Query) {}
  private init() {
    if (!this.ready) {
      this.ready = (async () => {
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_agents (id text PRIMARY KEY, owner_user_id text NOT NULL, license_key text, body jsonb NOT NULL, updated_at timestamptz NOT NULL)`);
        await this.q(`CREATE INDEX IF NOT EXISTS cc_finder_agents_owner ON cc_finder_agents (owner_user_id)`);
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_events (id text PRIMARY KEY, owner_user_id text NOT NULL, agent_id text, origin text NOT NULL, at text NOT NULL, body jsonb NOT NULL)`);
        await this.q(`CREATE INDEX IF NOT EXISTS cc_finder_events_owner ON cc_finder_events (owner_user_id, at)`);
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_snapshots (source text PRIMARY KEY, taken_at timestamptz NOT NULL, body jsonb NOT NULL)`);
        // D106.1: a big list is kept in parts; the header row (no entries) names how many and which taken_at.
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_snapshot_parts (source text NOT NULL, taken_at text NOT NULL, part integer NOT NULL, body jsonb NOT NULL, PRIMARY KEY (source, taken_at, part))`);
        // D106.1: platform events are read by license or by state, so those are columns.
        await this.q(`ALTER TABLE cc_finder_events ADD COLUMN IF NOT EXISTS subject_key text`);
        await this.q(`ALTER TABLE cc_finder_events ADD COLUMN IF NOT EXISTS state text`);
        await this.q(`ALTER TABLE cc_finder_events ADD COLUMN IF NOT EXISTS from_key text`);
        await this.q(`UPDATE cc_finder_events SET subject_key = body->'subject'->>'key', state = body->'detail'->>'state' WHERE owner_user_id = 'platform' AND subject_key IS NULL AND body->'subject'->>'key' IS NOT NULL`);
        await this.q(`CREATE INDEX IF NOT EXISTS cc_finder_events_subject ON cc_finder_events (subject_key) WHERE owner_user_id = 'platform'`);
        await this.q(`CREATE INDEX IF NOT EXISTS cc_finder_events_from ON cc_finder_events (from_key) WHERE owner_user_id = 'platform' AND from_key IS NOT NULL`);
        await this.q(`CREATE INDEX IF NOT EXISTS cc_finder_events_state ON cc_finder_events (state, at) WHERE owner_user_id = 'platform'`);
        await this.q(`CREATE INDEX IF NOT EXISTS cc_finder_events_lo ON cc_finder_events (state, at) WHERE owner_user_id = 'platform' AND body->'subject'->>'kind' = 'lo'`);
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_keys (hash text PRIMARY KEY, owner_user_id text NOT NULL, body jsonb NOT NULL)`);
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_removals (id text PRIMARY KEY, license_key text, email_hash text NOT NULL, status text NOT NULL, body jsonb NOT NULL, created_at timestamptz NOT NULL)`);
        await this.q(`CREATE TABLE IF NOT EXISTS cc_finder_meta (key text PRIMARY KEY, value text NOT NULL)`);
      })().catch((e) => {
        this.ready = null;
        throw e;
      });
    }
    return this.ready;
  }
  async agents(owner: string) {
    await this.init();
    return (await this.q(`SELECT body FROM cc_finder_agents WHERE owner_user_id = $1 ORDER BY updated_at DESC LIMIT 5000`, [owner])).map((r) => json<FinderAgent>(r.body));
  }
  async agent(owner: string, id: string) {
    await this.init();
    const r = await this.q(`SELECT body FROM cc_finder_agents WHERE owner_user_id = $1 AND id = $2`, [owner, id]);
    return r[0] ? json<FinderAgent>(r[0].body) : null;
  }
  async putAgents(list: FinderAgent[]) {
    await this.init();
    for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100);
      const vals: unknown[] = [];
      const rows = part.map((x, j) => {
        vals.push(x.id, x.ownerUserId, x.licenseKey, JSON.stringify(x), x.updatedAt);
        const b = j * 5;
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5})`;
      });
      await this.q(`INSERT INTO cc_finder_agents (id, owner_user_id, license_key, body, updated_at) VALUES ${rows.join(",")} ON CONFLICT (id) DO UPDATE SET license_key = EXCLUDED.license_key, body = EXCLUDED.body, updated_at = EXCLUDED.updated_at`, vals);
    }
  }
  async deleteAgent(owner: string, id: string) {
    await this.init();
    await this.q(`DELETE FROM cc_finder_events WHERE owner_user_id = $1 AND agent_id = $2`, [owner, id]);
    await this.q(`DELETE FROM cc_finder_agents WHERE owner_user_id = $1 AND id = $2`, [owner, id]);
  }
  async deleteMatching(licenseKey: string | null, emailHash: string | null) {
    await this.init();
    const gone = await this.q(`DELETE FROM cc_finder_agents WHERE ($1::text IS NOT NULL AND license_key = $1) OR ($2::text IS NOT NULL AND body->'emailHashes' ? $2) RETURNING id`, [licenseKey, emailHash]);
    const ids = gone.map((r) => r.id as string);
    if (ids.length) await this.q(`DELETE FROM cc_finder_events WHERE agent_id = ANY($1::text[])`, [ids]);
    return ids.length;
  }
  async events(owner: string) {
    await this.init();
    return (await this.q(`SELECT body FROM cc_finder_events WHERE owner_user_id = $1 ORDER BY at DESC LIMIT 20000`, [owner])).map((r) => json<FinderEvent>(r.body));
  }
  async replaceDerived(owner: string, events: FinderEvent[]) {
    await this.init();
    await this.q(`DELETE FROM cc_finder_events WHERE owner_user_id = $1 AND origin <> 'delivery'`, [owner]);
    await this.addEvents(events);
  }
  async addEvents(events: FinderEvent[]) {
    await this.init();
    for (let i = 0; i < events.length; i += 200) {
      const part = events.slice(i, i + 200);
      const vals: unknown[] = [];
      const rows = part.map((x, j) => {
        const platform = x.ownerUserId === "platform";
        vals.push(x.id, x.ownerUserId, x.agentId, x.origin, x.at, JSON.stringify(x), platform ? (x.subject?.key ?? null) : null, platform ? (x.detail.state ?? null) : null, platform ? (x.detail.fromKey ?? null) : null);
        const b = j * 9;
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9})`;
      });
      await this.q(`INSERT INTO cc_finder_events (id, owner_user_id, agent_id, origin, at, body, subject_key, state, from_key) VALUES ${rows.join(",")} ON CONFLICT (id) DO NOTHING`, vals);
    }
  }
  async platformEvents(since: string) {
    await this.init();
    return (await this.q(`SELECT body FROM cc_finder_events WHERE owner_user_id = 'platform' AND at >= $1 ORDER BY at DESC LIMIT 50000`, [since])).map((r) => json<FinderEvent>(r.body));
  }
  async platformEventsFor(q: PlatformQuery) {
    await this.init();
    const out: FinderEvent[] = [];
    const read = async (col: "subject_key" | "from_key" | "state", list: string[], loOnly = false) =>
      (await this.q(`SELECT body FROM cc_finder_events WHERE owner_user_id = 'platform' AND ${col} = ANY($1::text[]) AND at >= $2${loOnly ? ` AND body->'subject'->>'kind' = 'lo'` : ""} ORDER BY at DESC LIMIT ${PLATFORM_CAP}`, [list, q.since])).map((r) => json<FinderEvent>(r.body));
    if (q.keys?.length) out.push(...(await read("subject_key", q.keys)), ...(await read("from_key", q.keys)));
    if (q.states?.length) out.push(...(await read("state", q.states)));
    if (q.loStates?.length) out.push(...(await read("state", q.loStates, true)));
    const seen = new Set<string>();
    return out
      .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
      .sort((x, y) => y.at.localeCompare(x.at))
      .slice(0, PLATFORM_CAP);
  }
  async prunePlatform(before: string) {
    await this.init();
    return (await this.q(`DELETE FROM cc_finder_events WHERE owner_user_id = 'platform' AND at < $1 RETURNING id`, [before])).length;
  }
  async snapshot(source: string) {
    await this.init();
    const r = await this.q(`SELECT body FROM cc_finder_snapshots WHERE source = $1`, [source]);
    if (!r[0]) return null;
    const { parts, ...head } = json<Snapshot & { parts?: number }>(r[0].body);
    if (!parts) return head;
    const entries: Snapshot["entries"] = {};
    for (let i = 0; i < parts; i++) {
      const p = await this.q(`SELECT body FROM cc_finder_snapshot_parts WHERE source = $1 AND taken_at = $2 AND part = $3`, [source, head.takenAt, i]);
      // A missing part means a write was cut short: no snapshot, so the next run is a baseline (never false events).
      if (!p[0]) return null;
      Object.assign(entries, json<Snapshot["entries"]>(p[0].body));
    }
    return { ...head, entries };
  }
  async putSnapshot(s: Snapshot) {
    await this.init();
    const all = Object.entries(s.entries);
    const parts = Math.max(1, Math.ceil(all.length / SNAPSHOT_PART));
    for (let i = 0; i < parts; i++) {
      const body = Object.fromEntries(all.slice(i * SNAPSHOT_PART, (i + 1) * SNAPSHOT_PART));
      await this.q(`INSERT INTO cc_finder_snapshot_parts (source, taken_at, part, body) VALUES ($1,$2,$3,$4) ON CONFLICT (source, taken_at, part) DO UPDATE SET body = EXCLUDED.body`, [s.source, s.takenAt, i, JSON.stringify(body)]);
    }
    // The header goes last, so a reader never sees a part list that isn't all there; then the older parts go.
    const head = { source: s.source, takenAt: s.takenAt, ...(s.feed ? { feed: true } : {}), entries: {}, parts };
    await this.q(`INSERT INTO cc_finder_snapshots (source, taken_at, body) VALUES ($1,$2,$3) ON CONFLICT (source) DO UPDATE SET taken_at = EXCLUDED.taken_at, body = EXCLUDED.body`, [s.source, s.takenAt, JSON.stringify(head)]);
    await this.q(`DELETE FROM cc_finder_snapshot_parts WHERE source = $1 AND taken_at <> $2`, [s.source, s.takenAt]);
  }
  async putKey(k: FinderKey) {
    await this.init();
    await this.q(`INSERT INTO cc_finder_keys (hash, owner_user_id, body) VALUES ($1,$2,$3)`, [k.hash, k.ownerUserId, JSON.stringify(k)]);
  }
  async key(hash: string) {
    await this.init();
    const r = await this.q(`SELECT body FROM cc_finder_keys WHERE hash = $1`, [hash]);
    return r[0] ? json<FinderKey>(r[0].body) : null;
  }
  async touchKey(hash: string, at: string) {
    await this.init();
    await this.q(`UPDATE cc_finder_keys SET body = jsonb_set(body, '{lastUsedAt}', to_jsonb($2::text)) WHERE hash = $1`, [hash, at]);
  }
  async keys(owner: string) {
    await this.init();
    return (await this.q(`SELECT body FROM cc_finder_keys WHERE owner_user_id = $1`, [owner])).map((r) => json<FinderKey>(r.body));
  }
  async deleteKey(owner: string, hash: string) {
    await this.init();
    await this.q(`DELETE FROM cc_finder_keys WHERE owner_user_id = $1 AND hash = $2`, [owner, hash]);
  }
  async addRemoval(r: Removal) {
    await this.init();
    await this.q(`INSERT INTO cc_finder_removals (id, license_key, email_hash, status, body, created_at) VALUES ($1,$2,$3,$4,$5,$6)`, [r.id, r.licenseKey, r.emailHash, r.status, JSON.stringify(r), r.createdAt]);
  }
  async removals() {
    await this.init();
    return (await this.q(`SELECT body FROM cc_finder_removals ORDER BY created_at DESC LIMIT 5000`)).map((r) => json<Removal>(r.body));
  }
  async setRemoval(id: string, status: RemovalStatus, at: string) {
    await this.init();
    const r = await this.q(`SELECT body FROM cc_finder_removals WHERE id = $1`, [id]);
    if (!r[0]) return null;
    const x = json<Removal>(r[0].body);
    x.status = status;
    x.decidedAt = at;
    if (status === "confirmed" || status === "rejected") x.tokenHash = null;
    await this.q(`UPDATE cc_finder_removals SET status = $2, body = $3 WHERE id = $1`, [id, status, JSON.stringify(x)]);
    return x;
  }
  async meta(key: string) {
    await this.init();
    return ((await this.q(`SELECT value FROM cc_finder_meta WHERE key = $1`, [key]))[0]?.value as string | undefined) ?? null;
  }
  async setMeta(key: string, value: string) {
    await this.init();
    await this.q(`INSERT INTO cc_finder_meta (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value]);
  }
}

let override: FinderStore | null = null;
let neonStore: NeonFinderStore | null = null;
const g = globalThis as unknown as { __lm8FinderMemory?: MemoryFinderStore };
const memory = (g.__lm8FinderMemory ??= new MemoryFinderStore());

export function setFinderStoreForTests(s: FinderStore | null) {
  override = s;
}

export function finderStore(): FinderStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonFinderStore((text, params) => sql.query(text, params ?? []) as Promise<Row[]>);
  }
  return neonStore;
}
