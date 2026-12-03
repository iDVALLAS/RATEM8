/**
 * lib/finder/keys.ts — each loan officer's own connection link for their RETR, MMI or Modex account
 * (D106, the D65 pattern). SERVER-ONLY. The key is shown once; only its hash is kept, bound to the
 * loan officer whose book it fills. A delivery can never name another book.
 */
import { createHash, randomBytes } from "node:crypto";
import { finderStore, type FinderKey } from "./store";
import type { VendorId } from "./types";

export const hashFinderKey = (k: string) => createHash("sha256").update(k).digest("hex");
export const FINDER_KEY = /^cfk_[A-Za-z0-9_-]{32}$/;

export async function createFinderKey(ownerUserId: string, vendor: VendorId, now = new Date()): Promise<string> {
  const key = `cfk_${randomBytes(24).toString("base64url")}`;
  const label = vendor === "retr" ? "RETR" : vendor === "mmi" ? "MMI" : "Modex";
  await finderStore().putKey({ hash: hashFinderKey(key), ownerUserId, vendor, label, createdAt: now.toISOString(), lastUsedAt: null });
  return key;
}

/** The key's record (whose book, which vendor), or null for anything that isn't a live key. */
export async function finderKeyRecord(key: string | null): Promise<FinderKey | null> {
  if (!key || !FINDER_KEY.test(key)) return null;
  return finderStore().key(hashFinderKey(key));
}

/** The connection link a loan officer pastes into their vendor account. */
export const connectionLink = (origin: string, key: string, vendor: VendorId) => `${origin}/api/finder/inbound?source=${vendor}&key=${key}`;
