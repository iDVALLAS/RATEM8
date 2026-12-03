import { incr } from "@/lib/m8/kv";
import { accountStore } from "@/lib/accounts/store";
import { finderKeyRecord, hashFinderKey } from "@/lib/finder/keys";
import { finderOn, ingestVendor } from "@/lib/finder/service";
import { finderStore } from "@/lib/finder/store";

/**
 * POST /api/finder/inbound — agents from a loan officer's own RETR, MMI or Modex account (D106).
 * The loan officer's connection link carries their key (`?key=`, or the X-CC-Key header). The key
 * alone decides the book: the records land in that loan officer's book only, and nothing in the
 * body can name another one. Body: one agent, an array, or { agents: [...] } (100 at most).
 * 600 deliveries an hour per key. Answers with counts only; never echoes what was sent.
 * Off (404) while CC_FINDER is "false".
 */
const json = (status: number, b: Record<string, unknown>) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

export async function POST(req: Request) {
  if (!finderOn()) return json(404, { ok: false, error: "Not found." });
  const url = new URL(req.url);
  const key = req.headers.get("x-cc-key") ?? url.searchParams.get("key");
  const k = await finderKeyRecord(key);
  if (!k) return json(401, { ok: false, error: "Unknown key." });
  const owner = await accountStore().userById(k.ownerUserId).catch(() => null);
  if (!owner || owner.status !== "active") return json(401, { ok: false, error: "Unknown key." });
  if ((await incr(`cc:finder:${k.hash.slice(0, 16)}:${Math.floor(Date.now() / 3_600_000)}`, 4000)) > 600) return json(429, { ok: false, error: "Too many deliveries this hour." });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 2_000_000) return json(413, { ok: false, error: "Too large." });
  const body = await req.json().catch(() => null);
  if (body === null) return json(400, { ok: false, error: "Send JSON." });
  const now = new Date();
  const r = await ingestVendor(k.ownerUserId, k.vendor, body, now);
  await finderStore().touchKey(hashFinderKey(key!), now.toISOString());
  return json(r.saved ? 200 : 400, { ok: r.saved > 0, ...r, ...(r.saved ? {} : { error: "Each agent needs a name." }) });
}
