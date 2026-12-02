/**
 * lib/agents/playbook-store.ts — the loan officer's own playbook wording (D103). SERVER-ONLY. Neon (cc_playbooks) or
 * memory.
 *
 * One row per owner and playbook id: either the loan officer's edit of a built-in playbook (`custom: false`, only its
 * subject and body are used; the shipped wording stays in lib/agents/playbooks.ts for "Put back the original"), or a
 * playbook of their own from Brainstorm with M8 (`custom: true`, id `pbc_…`). Rows are only ever read for their owner.
 * Approval is not kept here: it stays in the team settings as the hash of the exact text (D54).
 */
import { neon } from "@neondatabase/serverless";
import { databaseUrl } from "@/lib/m8/server";
import type { AgentKey } from "./team";
import type { Playbook, PbTrigger } from "./playbooks";

export type PlaybookRow = {
  ownerUserId: string;
  id: string;
  custom: boolean;
  agent: AgentKey;
  label: string;
  when: string;
  channel: Playbook["channel"];
  to: Playbook["to"];
  purpose: Playbook["purpose"];
  subject: string;
  body: string;
  trigger: PbTrigger | null;
  createdAt: string;
  updatedAt: string;
  /** Who saved it (an email), for the audit trail. */
  by: string;
};

/** Most custom playbooks one loan officer keeps. */
export const MAX_CUSTOM_PLAYBOOKS = 30;

export interface PlaybookStore {
  forOwner(owner: string): Promise<PlaybookRow[]>;
  get(owner: string, id: string): Promise<PlaybookRow | null>;
  put(r: PlaybookRow): Promise<void>;
  remove(owner: string, id: string): Promise<void>;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const k = (o: string, id: string) => `${o}\n${id}`;

export class MemoryPlaybookStore implements PlaybookStore {
  private m = new Map<string, PlaybookRow>();
  async forOwner(o: string) {
    return [...this.m.values()].filter((r) => r.ownerUserId === o).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).map(clone);
  }
  async get(o: string, id: string) {
    const r = this.m.get(k(o, id));
    return r ? clone(r) : null;
  }
  async put(r: PlaybookRow) {
    this.m.set(k(r.ownerUserId, r.id), clone(r));
  }
  async remove(o: string, id: string) {
    this.m.delete(k(o, id));
  }
}

type Q = (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
const parse = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
class NeonPlaybookStore implements PlaybookStore {
  private ready: Promise<unknown> | null = null;
  constructor(private q: Q) {}
  private init() {
    return (this.ready ??= this.q(`CREATE TABLE IF NOT EXISTS cc_playbooks (owner_user_id text NOT NULL, id text NOT NULL, created_at text NOT NULL, data jsonb NOT NULL, PRIMARY KEY (owner_user_id, id))`).catch((e) => {
      this.ready = null;
      throw e;
    }));
  }
  async forOwner(o: string) {
    await this.init();
    return (await this.q(`SELECT data FROM cc_playbooks WHERE owner_user_id = $1 ORDER BY created_at, id LIMIT 200`, [o])).map((r) => parse<PlaybookRow>(r.data));
  }
  async get(o: string, id: string) {
    await this.init();
    const r = await this.q(`SELECT data FROM cc_playbooks WHERE owner_user_id = $1 AND id = $2`, [o, id]);
    return r[0] ? parse<PlaybookRow>(r[0].data) : null;
  }
  async put(x: PlaybookRow) {
    await this.init();
    await this.q(`INSERT INTO cc_playbooks (owner_user_id, id, created_at, data) VALUES ($1,$2,$3,$4) ON CONFLICT (owner_user_id, id) DO UPDATE SET data = EXCLUDED.data`, [x.ownerUserId, x.id, x.createdAt, JSON.stringify(x)]);
  }
  async remove(o: string, id: string) {
    await this.init();
    await this.q(`DELETE FROM cc_playbooks WHERE owner_user_id = $1 AND id = $2`, [o, id]);
  }
}

let override: PlaybookStore | null = null;
let neonStore: NeonPlaybookStore | null = null;
const g = globalThis as unknown as { __lm8PlaybookMemory?: MemoryPlaybookStore };
const memory = (g.__lm8PlaybookMemory ??= new MemoryPlaybookStore());
export const setPlaybookStoreForTests = (s: PlaybookStore | null) => void (override = s);
export function playbookStore(): PlaybookStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonPlaybookStore((t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>);
  }
  return neonStore;
}
