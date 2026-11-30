/**
 * lib/profile/sig-photo.ts — the photo in an email signature (D99).
 * SERVER-ONLY. Neon table cc_sig_photos when DATABASE_URL is set, else memory.
 *
 * Why a public address and not an attachment: the recipient's mail app has
 * to fetch the picture itself. Gmail fetches and shows a hosted picture
 * through its image proxy; Apple Mail and Outlook on the web and phones show
 * it; classic Outlook on Windows asks "download pictures" first (the alt text
 * and the fixed 80×80 box hold the layout until then). An inline (CID)
 * attachment shows without asking in classic Outlook, but Gmail's apps,
 * Outlook on phones and many others list it as a paperclip attachment on
 * every email, and it adds the picture's weight to every message. Hosted is
 * what Gmail's and Outlook's own signature settings do.
 *
 * So each photo is served at /sig/<token>.jpg (or .png): 24 random bytes,
 * not a name or an id, outside the stealth wall and the pre-launch lock
 * (lib/public-paths.ts, lib/site-lock.ts) for exactly that pattern. The
 * private video store (lib/blob/private.ts) can't do this: its files only
 * leave through signed, short-lived routes. The bytes are small (shrunk to
 * about 160 px, at most 60 KB), so they live in the database row itself.
 *
 * A person has their current photo and, while their old signature is kept
 * for "Use my old one", that one's photo. Any other photo of theirs is
 * removed on save, and its address stops working (404).
 */
import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { databaseUrl } from "@/lib/m8/server";

export const PHOTO_MAX_BYTES = 60_000;
export const PHOTO_MAX_PX = 400;
export const PHOTO_MIN_PX = 32;
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

export type PhotoType = "image/jpeg" | "image/png";
export type StoredPhoto = { token: string; userId: string; type: PhotoType; data: Uint8Array; w: number; h: number; createdAt: string };

export interface SigPhotoStore {
  get(token: string): Promise<StoredPhoto | null>;
  put(p: StoredPhoto): Promise<void>;
  forUser(userId: string): Promise<string[]>;
  remove(token: string): Promise<void>;
}

class MemorySigPhotoStore implements SigPhotoStore {
  private m = new Map<string, StoredPhoto>();
  async get(t: string) {
    const p = this.m.get(t);
    return p ? { ...p, data: new Uint8Array(p.data) } : null;
  }
  async put(p: StoredPhoto) {
    this.m.set(p.token, { ...p, data: new Uint8Array(p.data) });
  }
  async forUser(u: string) {
    return [...this.m.values()].filter((p) => p.userId === u).map((p) => p.token);
  }
  async remove(t: string) {
    this.m.delete(t);
  }
}

type Q = (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
class NeonSigPhotoStore implements SigPhotoStore {
  private ready: Promise<unknown> | null = null;
  constructor(private q: Q) {}
  private init() {
    return (this.ready ??= this.q(`CREATE TABLE IF NOT EXISTS cc_sig_photos (token text PRIMARY KEY, user_id text NOT NULL, content_type text NOT NULL, data text NOT NULL, w integer NOT NULL, h integer NOT NULL, created_at text NOT NULL)`)
      .then(() => this.q(`CREATE INDEX IF NOT EXISTS cc_sig_photos_user ON cc_sig_photos (user_id)`))
      .catch((e) => {
        this.ready = null;
        throw e;
      }));
  }
  async get(t: string) {
    await this.init();
    const r = await this.q(`SELECT token, user_id, content_type, data, w, h, created_at FROM cc_sig_photos WHERE token = $1`, [t]);
    const x = r[0];
    if (!x) return null;
    const type = String(x.content_type);
    if (type !== "image/jpeg" && type !== "image/png") return null;
    return { token: String(x.token), userId: String(x.user_id), type, data: new Uint8Array(Buffer.from(String(x.data), "base64")), w: Number(x.w), h: Number(x.h), createdAt: String(x.created_at) } satisfies StoredPhoto;
  }
  async put(p: StoredPhoto) {
    await this.init();
    await this.q(`INSERT INTO cc_sig_photos (token, user_id, content_type, data, w, h, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [p.token, p.userId, p.type, Buffer.from(p.data).toString("base64"), p.w, p.h, p.createdAt]);
  }
  async forUser(u: string) {
    await this.init();
    return (await this.q(`SELECT token FROM cc_sig_photos WHERE user_id = $1`, [u])).map((r) => String(r.token));
  }
  async remove(t: string) {
    await this.init();
    await this.q(`DELETE FROM cc_sig_photos WHERE token = $1`, [t]);
  }
}

let override: SigPhotoStore | null = null;
let neonStore: NeonSigPhotoStore | null = null;
const g = globalThis as unknown as { __lm8SigPhotoMemory?: MemorySigPhotoStore };
const memory = (g.__lm8SigPhotoMemory ??= new MemorySigPhotoStore());
export const setSigPhotoStoreForTests = (s: SigPhotoStore | null) => void (override = s);
export const newMemorySigPhotoStore = (): SigPhotoStore => new MemorySigPhotoStore();
export function sigPhotoStore(): SigPhotoStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonSigPhotoStore((t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>);
  }
  return neonStore;
}

/** A JPEG's or PNG's size, read from its own header; null for anything else. */
export function imageInfo(b: Uint8Array): { type: PhotoType; w: number; h: number } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    // IHDR must be the first chunk.
    if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return null;
    const w = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
    const h = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
    return { type: "image/png", w, h };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (len < 2) return null;
      // Start-of-frame markers carry the size (not DHT c4, JPG c8 or DAC cc).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: "image/jpeg", h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

/** A photo from the editor: a data: URL of a JPEG or PNG, small and already shrunk. */
export function readPhotoDataUrl(raw: string): { ok: true; type: PhotoType; data: Uint8Array; w: number; h: number } | { ok: false } {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(raw ?? ""));
  if (!m || m[2].length > Math.ceil((PHOTO_MAX_BYTES * 4) / 3) + 4) return { ok: false };
  const data = new Uint8Array(Buffer.from(m[2], "base64"));
  if (!data.length || data.length > PHOTO_MAX_BYTES) return { ok: false };
  const info = imageInfo(data);
  // The bytes must be what the label says, and a sensible size.
  if (!info || info.type !== m[1] || info.w < PHOTO_MIN_PX || info.h < PHOTO_MIN_PX || info.w > PHOTO_MAX_PX || info.h > PHOTO_MAX_PX) return { ok: false };
  return { ok: true, type: info.type, data, w: info.w, h: info.h };
}

export const newPhotoToken = () => randomBytes(24).toString("base64url");
export const photoExt = (t: PhotoType) => (t === "image/png" ? "png" : "jpg");
/** Where a photo is served; relative for the editor, absolute (the public site address) in email. */
export const photoPath = (p: { token: string; type: PhotoType }) => `/sig/${p.token}.${photoExt(p.type)}`;

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" } });

/** GET /sig/<token>.<ext>: the stored picture with its own type, or 404. */
export async function servePhoto(file: string, store: SigPhotoStore = sigPhotoStore()): Promise<Response> {
  const m = /^([A-Za-z0-9_-]{32})\.(jpg|png)$/.exec(String(file ?? ""));
  if (!m) return NOT_FOUND();
  const p = await store.get(m[1]).catch(() => null);
  if (!p || photoExt(p.type) !== m[2]) return NOT_FOUND();
  const info = imageInfo(p.data);
  if (!info || info.type !== p.type) return NOT_FOUND();
  return new Response(new Uint8Array(p.data), {
    status: 200,
    headers: {
      "Content-Type": p.type,
      "Content-Length": String(p.data.length),
      // The address changes whenever the photo does, so it can be kept forever.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Content-Disposition": "inline",
    },
  });
}
