/**
 * lib/mail/photo.ts — a photo shown inside an email (D122). SERVER-ONLY.
 *
 * The owner chose "inside the email" over a paperclip file (2026-12-10): the
 * picture is hosted and the email's HTML points at it, the same way the
 * signature photo works (lib/profile/sig-photo.ts, which explains why hosted
 * beats an attachment). It works from a connected Gmail/Microsoft mailbox
 * and from the platform's Resend address, and it doesn't add the picture's
 * weight to each of up to 1,000 emails in a list send.
 *
 *  - The browser shrinks the picture first (longest side 1,200 px, JPEG),
 *    which also drops everything stored with it (the phone's location too).
 *    The server re-reads the bytes' own header: a JPEG, 64–1,600 px a side,
 *    at most 450 KB, or it's refused.
 *  - Stored in Neon table cc_mail_photos (memory without DATABASE_URL), served
 *    at /sig/<token>.jpg: 24 random bytes, the same public route as signature
 *    photos (open in stealth and the lock), never a name or an id.
 *  - Photos are kept: emails already sent still point at them.
 *  - Only the person who added a photo can send it (`photoFor`).
 *  - 40 added a day per person.
 *  - The words around it are checked as always; a picture's own contents
 *    can't be, so the page says so beside the button (no rates or numbers in
 *    a picture; people in a photo fall under fair-housing advertising rules).
 */
import { neon } from "@neondatabase/serverless";
import { databaseUrl } from "@/lib/m8/server";
import { incr } from "@/lib/m8/kv";
import { CONFIG } from "@/lib/config";
import { imageInfo, newPhotoToken, photoPath, type SigPhotoStore, type StoredPhoto } from "@/lib/profile/sig-photo";
import { escapeHtml } from "@/lib/profile/sig-format";

export const MAIL_PHOTO_MAX_BYTES = 450_000;
export const MAIL_PHOTO_MAX_PX = 1600;
export const MAIL_PHOTO_MIN_PX = 64;
export const MAIL_PHOTOS_PER_DAY = 40;
export const MAIL_PHOTO_ALT_MAX = 120;
/** How wide the photo shows in the email (an email is about 600 px wide). */
export const MAIL_PHOTO_SHOW_PX = 560;

/** What a send carries: the stored photo and its description. */
export type MailPhoto = { src: string; w: number; h: number; alt: string };

class MemoryMailPhotoStore implements SigPhotoStore {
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
class NeonMailPhotoStore implements SigPhotoStore {
  private ready: Promise<unknown> | null = null;
  constructor(private q: Q) {}
  private init() {
    return (this.ready ??= this.q(`CREATE TABLE IF NOT EXISTS cc_mail_photos (token text PRIMARY KEY, user_id text NOT NULL, content_type text NOT NULL, data text NOT NULL, w integer NOT NULL, h integer NOT NULL, created_at text NOT NULL)`)
      .then(() => this.q(`CREATE INDEX IF NOT EXISTS cc_mail_photos_user ON cc_mail_photos (user_id)`))
      .catch((e) => {
        this.ready = null;
        throw e;
      }));
  }
  async get(t: string) {
    await this.init();
    const x = (await this.q(`SELECT token, user_id, content_type, data, w, h, created_at FROM cc_mail_photos WHERE token = $1`, [t]))[0];
    if (!x || String(x.content_type) !== "image/jpeg") return null;
    return { token: String(x.token), userId: String(x.user_id), type: "image/jpeg", data: new Uint8Array(Buffer.from(String(x.data), "base64")), w: Number(x.w), h: Number(x.h), createdAt: String(x.created_at) } satisfies StoredPhoto;
  }
  async put(p: StoredPhoto) {
    await this.init();
    await this.q(`INSERT INTO cc_mail_photos (token, user_id, content_type, data, w, h, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [p.token, p.userId, p.type, Buffer.from(p.data).toString("base64"), p.w, p.h, p.createdAt]);
  }
  async forUser(u: string) {
    await this.init();
    return (await this.q(`SELECT token FROM cc_mail_photos WHERE user_id = $1`, [u])).map((r) => String(r.token));
  }
  async remove(t: string) {
    await this.init();
    await this.q(`DELETE FROM cc_mail_photos WHERE token = $1`, [t]);
  }
}

let override: SigPhotoStore | null = null;
let neonStore: NeonMailPhotoStore | null = null;
const g = globalThis as unknown as { __lm8MailPhotoMemory?: MemoryMailPhotoStore };
const memory = (g.__lm8MailPhotoMemory ??= new MemoryMailPhotoStore());
export const setMailPhotoStoreForTests = (s: SigPhotoStore | null) => void (override = s);
export const newMemoryMailPhotoStore = (): SigPhotoStore => new MemoryMailPhotoStore();
export function mailPhotoStore(): SigPhotoStore {
  if (override) return override;
  const url = databaseUrl();
  if (!url) return memory;
  if (!neonStore) {
    const sql = neon(url);
    neonStore = new NeonMailPhotoStore((t, p) => sql.query(t, p ?? []) as Promise<Record<string, unknown>[]>);
  }
  return neonStore;
}

/** The browser's shrunk picture: a data: URL of a JPEG, checked by its own header. */
export function readMailPhoto(raw: string): { ok: true; data: Uint8Array; w: number; h: number } | { ok: false } {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(raw ?? ""));
  if (!m || m[1].length > Math.ceil((MAIL_PHOTO_MAX_BYTES * 4) / 3) + 4) return { ok: false };
  const data = new Uint8Array(Buffer.from(m[1], "base64"));
  if (!data.length || data.length > MAIL_PHOTO_MAX_BYTES) return { ok: false };
  const info = imageInfo(data);
  if (!info || info.type !== "image/jpeg" || info.w < MAIL_PHOTO_MIN_PX || info.h < MAIL_PHOTO_MIN_PX || info.w > MAIL_PHOTO_MAX_PX || info.h > MAIL_PHOTO_MAX_PX) return { ok: false };
  return { ok: true, data, w: info.w, h: info.h };
}

export const ADD_ERRORS = {
  bad: "That picture couldn't be used. Try a JPEG or PNG photo.",
  many: `You've added ${MAIL_PHOTOS_PER_DAY} photos today. Try again tomorrow.`,
  failed: "The photo didn't save. Try again.",
} as const;

/** Saves a photo for this person; returns where it shows (relative, for the page). */
export async function addMailPhoto(userId: string, dataUrl: string, now = new Date(), store: SigPhotoStore = mailPhotoStore()): Promise<{ ok: true; token: string; src: string; w: number; h: number } | { ok: false; error: string }> {
  const p = readMailPhoto(dataUrl);
  if (!p.ok) return { ok: false, error: ADD_ERRORS.bad };
  if ((await incr(`cc:mailphoto:${userId}:${now.toISOString().slice(0, 10)}`, 26 * 3600)) > MAIL_PHOTOS_PER_DAY) return { ok: false, error: ADD_ERRORS.many };
  const token = newPhotoToken();
  try {
    await store.put({ token, userId, type: "image/jpeg", data: p.data, w: p.w, h: p.h, createdAt: now.toISOString() });
  } catch {
    return { ok: false, error: ADD_ERRORS.failed };
  }
  return { ok: true, token, src: photoPath({ token, type: "image/jpeg" }), w: p.w, h: p.h };
}

/** A description as sent: one line, at most 120 characters. */
export const cleanAlt = (raw: string) => String(raw ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAIL_PHOTO_ALT_MAX);

const siteBase = () => CONFIG.siteUrl.replace(/\/$/, "");

/** The photo a send may carry: it must exist and be this person's own. */
export async function photoFor(userId: string, token: string, alt: string, store: SigPhotoStore = mailPhotoStore()): Promise<{ ok: true; photo: MailPhoto } | { ok: false; error: string }> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return { ok: false, error: "The photo isn't there any more. Add it again." };
  const p = await store.get(token).catch(() => null);
  if (!p || p.userId !== userId || p.type !== "image/jpeg") return { ok: false, error: "The photo isn't there any more. Add it again." };
  return { ok: true, photo: { src: `${siteBase()}${photoPath(p)}`, w: p.w, h: p.h, alt: cleanAlt(alt) } };
}

/** The photo in the email's HTML: a fixed width for Outlook, shrinking to fit on phones. */
export function photoHtml(p: MailPhoto): string {
  const w = Math.min(MAIL_PHOTO_SHOW_PX, p.w);
  const h = Math.max(1, Math.round((p.h * w) / p.w));
  return `<img src="${escapeHtml(p.src)}" width="${w}" height="${h}" alt="${escapeHtml(p.alt || "Photo")}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;outline:none;text-decoration:none;border-radius:6px;">`;
}

/** The photo in the plain-text part (mail apps that show no pictures). */
export const photoText = (p: MailPhoto) => `Photo${p.alt ? ` (${p.alt})` : ""}: ${p.src}`;
