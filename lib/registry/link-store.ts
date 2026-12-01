/**
 * lib/registry/link-store.ts — where each loan officer's own links are kept (D100). SERVER-ONLY.
 * Neon table cc_mlo_links when DATABASE_URL is set, else memory. Kept apart from the service
 * (lib/registry/links.ts) so the public site's layout (lib/route-context.ts) loads only this.
 */
import { neon } from "@neondatabase/serverless";
import { databaseUrl } from "@/lib/m8/server";
import { setMloLinkOverrides, type MloLinks } from "@/lib/config";

export type LinkRecord = { mloId: string; calendly: string; applicationUrl: string; phone: string; updatedAt: string; updatedBy: string };

export interface LinkStore {
  get(mloId: string): Promise<LinkRecord | null>;
  put(r: LinkRecord): Promise<void>;
  list(): Promise<LinkRecord[]>;
}

class MemoryLinkStore implements LinkStore {
  private m = new Map<string, LinkRecord>();
  async get(id: string) {
    const r = this.m.get(id);
    return r ? { ...r } : null;
  }
  async put(r: LinkRecord) {
    this.m.set(r.mloId, { ...r });
  }
  async list() {
    return [...this.m.values()].map((r) => ({ ...r }));
  }
}

type Q = (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
class NeonLinkStore implements LinkStore {
  private ready: Promise<unknown> | null = null;
  constructor(private q: Q) {}
  private init() {
    return (this.ready ??= this.q(`CREATE TABLE IF NOT EXISTS cc_mlo_links (mlo_id text PRIMARY KEY, data jsonb NOT NULL, updated_at text NOT NULL)`).catch((e) => {
      this.ready = null;
      throw e;
    }));
  }
  private row(r: Record<string, unknown>): LinkRecord {
    return (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as LinkRecord;
  }
  async get(id: string) {
    await this.init();
    const r = await this.q(`SELECT data FROM cc_mlo_links WHERE mlo_id = $1`, [id]);
    return r[0] ? this.row(r[0]) : null;
  }
  async put(r: LinkRecord) {
    await this.init();
    await this.q(`INSERT INTO cc_mlo_links (mlo_id, data, updated_at) VALUES ($1,$2,$3) ON CONFLICT (mlo_id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`, [r.mloId, JSON.stringify(r), r.updatedAt]);
  }
  async list() {
    await this.init();
    return (await this.q(`SELECT data FROM cc_mlo_links LIMIT 5000`)).map((x) => this.row(x));
  }
}

let override: LinkStore | null = null;
let neonStore: NeonLinkStore | null = null;
const g = globalThis as unknown as { __lm8LinkMemory?: MemoryLinkStore };
const memory = (g.__lm8LinkMemory ??= new MemoryLinkStore());
export const setLinkStoreForTests = (s: LinkStore | null) => void (override = s);
export const newMemoryLinkStore = (): LinkStore => new MemoryLinkStore();
export function linkStore(): LinkStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonLinkStore((t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>);
  }
  return neonStore;
}

/** Only the values that are set (a blank goes back to the build-time default). */
const toOverride = (r: LinkRecord): MloLinks => ({ ...(r.calendly ? { calendly: r.calendly } : {}), ...(r.applicationUrl ? { applicationUrl: r.applicationUrl } : {}), ...(r.phone ? { phone: r.phone } : {}) });

const TTL_MS = 60_000;
let loadedAt = 0;
let inflight: Promise<void> | null = null;

/** Reads every saved record and hands them to lib/config.ts. */
export async function refreshLinks(): Promise<void> {
  const all = await linkStore().list();
  setMloLinkOverrides(all.map((r) => [r.mloId, toOverride(r)] as [string, MloLinks]));
  loadedAt = Date.now();
}

/** Loads (or refreshes, after a minute) the saved links. Never throws; keeps the last good set on an error. */
export async function ensureLinks(now = Date.now()): Promise<void> {
  if (loadedAt && now - loadedAt < TTL_MS) return;
  inflight ??= refreshLinks()
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
    });
  await inflight;
}

/** For a page that must never wait long (the public site): at most `ms`, then whatever is loaded. */
export async function ensureLinksSoon(ms = 600): Promise<void> {
  let t: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([ensureLinks(), new Promise<void>((r) => (t = setTimeout(r, ms)))]);
  if (t) clearTimeout(t);
}

export function resetLinksForTests(): void {
  loadedAt = 0;
  inflight = null;
}

