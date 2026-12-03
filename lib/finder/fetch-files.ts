/**
 * lib/finder/fetch-files.ts — downloading the public state files (D106.1). Server-side only: the
 * morning run is the only caller, and tests pass a fake fetcher or skip fetching entirely.
 *
 * Every address is a state's own public download or open-data portal page: no sign-in, no key, no
 * scraping of a site that bans it. Downloads are size-capped and time-limited. Open-data portals
 * (Socrata: data.texas.gov, data.ny.gov, data.colorado.gov, data.ct.gov, data.delaware.gov) are read
 * through their documented export API in pages of 50,000 rows, asking only for the columns we keep.
 */
import { inflateRawSync } from "node:zlib";
import { unzip } from "@/lib/contacts/xlsx";

const UA = "MLO Command Center (public license file)";

export async function download(url: string, maxBytes: number, fetcher: typeof fetch, timeoutMs = 60000): Promise<Uint8Array> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error("too large");
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("too large");
  return buf;
}

export type SodaQuery = { select: readonly string[]; where?: string };
export const SODA_PAGE = 50000;

/** The CSV export address for one page of a Socrata dataset. */
export function sodaUrl(domain: string, id: string, q: SodaQuery, offset: number, limit = SODA_PAGE): string {
  const p = new URLSearchParams({ $select: q.select.join(","), $order: ":id", $limit: String(limit), $offset: String(offset) });
  if (q.where) p.set("$where", q.where);
  return `https://${domain}/resource/${id}.csv?${p.toString()}`;
}

/** Every page of a dataset (each page is a CSV with its own header row), up to maxBytes in all. */
export async function sodaPages(domain: string, id: string, q: SodaQuery, maxBytes: number, fetcher: typeof fetch, maxPages = 40): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  let total = 0;
  for (let page = 0; page < maxPages; page++) {
    const buf = await download(sodaUrl(domain, id, q, page * SODA_PAGE), maxBytes - total, fetcher);
    total += buf.length;
    out.push(buf);
    // A page with fewer rows than asked for is the last one (count line breaks; quoted ones only make it more).
    let lines = 0;
    for (let i = 0; i < buf.length; i++) if (buf[i] === 10) lines++;
    if (lines <= SODA_PAGE) break;
  }
  return out;
}

/** The files in a .zip whose names match. */
export async function unzipFiles(buf: Uint8Array, want: (name: string) => boolean): Promise<Uint8Array[]> {
  const files = await unzip(buf, async (d) => new Uint8Array(inflateRawSync(d)), want);
  return [...files.values()];
}

export const inflateRaw = async (d: Uint8Array) => new Uint8Array(inflateRawSync(d));
