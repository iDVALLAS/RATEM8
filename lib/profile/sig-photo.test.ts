import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageInfo, newMemorySigPhotoStore, readPhotoDataUrl, servePhoto, setSigPhotoStoreForTests, type SigPhotoStore } from "./sig-photo";
import { GET } from "@/app/sig/[file]/route";
import { isStealthPublic } from "@/lib/public-paths";
import { openWhileLocked } from "@/lib/site-lock";

/** The smallest headers that say "a PNG / a JPEG of w×h" (all imageInfo reads). */
function fakePng(w: number, h: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  b.set([(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, (h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255], 16);
  return b;
}
function fakeJpeg(w: number, h: number): Uint8Array {
  // SOI, an APP0 segment, then SOF0 with the height and width.
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
}
const dataUrl = (type: string, b: Uint8Array) => `data:${type};base64,${Buffer.from(b).toString("base64")}`;
const T1 = "A".repeat(31) + "1";
const T2 = "B".repeat(31) + "2";

let store: SigPhotoStore;
beforeEach(async () => {
  store = newMemorySigPhotoStore();
  setSigPhotoStoreForTests(store);
  await store.put({ token: T1, userId: "u1", type: "image/jpeg", data: fakeJpeg(160, 160), w: 160, h: 160, createdAt: "" });
  await store.put({ token: T2, userId: "u1", type: "image/png", data: fakePng(120, 40), w: 120, h: 40, createdAt: "" });
});
afterEach(() => setSigPhotoStoreForTests(null));

describe("The signature photo address /sig/<token> (D99)", () => {
  it("serves only a stored picture, with its own type and a long cache", async () => {
    const r = await servePhoto(`${T1}.jpg`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toContain("max-age=31536000");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(fakeJpeg(160, 160));
    const p = await servePhoto(`${T2}.png`);
    expect(p.status).toBe(200);
    expect(p.headers.get("content-type")).toBe("image/png");
  });

  it("404s for anything else: an unknown token, the wrong extension, a bad name, or bytes that aren't a picture", async () => {
    await store.put({ token: "C".repeat(32), userId: "u1", type: "image/jpeg", data: new TextEncoder().encode("<script>alert(1)</script>"), w: 1, h: 1, createdAt: "" });
    for (const f of [`${"Z".repeat(32)}.jpg`, `${T1}.png`, `${T2}.jpg`, `${T1}.svg`, `${T1}`, `../${T1}.jpg`, `${T1}.jpg?x=1`, "", `${"C".repeat(32)}.jpg`, `${T1.slice(1)}.jpg`]) {
      const r = await servePhoto(f);
      expect(r.status, f).toBe(404);
      expect(r.headers.get("content-type"), f).toMatch(/^text\/plain/);
    }
  });

  it("the route hands the file name to the same check, and the path is open in stealth and while locked", async () => {
    expect((await GET(new Request("http://x/sig/a"), { params: Promise.resolve({ file: `${T1}.jpg` }) })).status).toBe(200);
    expect((await GET(new Request("http://x/sig/a"), { params: Promise.resolve({ file: "nope.jpg" }) })).status).toBe(404);
    expect(isStealthPublic(`/sig/${T1}.jpg`)).toBe(true);
    expect(openWhileLocked(`/sig/${T1}.jpg`)).toBe(true);
    // Only that pattern: nothing else under a similar name opens up.
    expect(isStealthPublic("/signature")).toBe(false);
    expect(openWhileLocked("/signature")).toBe(false);
  });

  it("reads a picture's real type and size from its bytes", () => {
    expect(imageInfo(fakePng(120, 40))).toEqual({ type: "image/png", w: 120, h: 40 });
    expect(imageInfo(fakeJpeg(160, 150))).toEqual({ type: "image/jpeg", w: 160, h: 150 });
    expect(imageInfo(new TextEncoder().encode("GIF89a........................"))).toBeNull();
    expect(imageInfo(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
  });

  it("takes only a small JPEG or PNG whose bytes match its label", () => {
    expect(readPhotoDataUrl(dataUrl("image/jpeg", fakeJpeg(160, 160)))).toMatchObject({ ok: true, type: "image/jpeg", w: 160, h: 160 });
    expect(readPhotoDataUrl(dataUrl("image/png", fakePng(160, 40)))).toMatchObject({ ok: true, type: "image/png" });
    expect(readPhotoDataUrl(dataUrl("image/jpeg", fakePng(160, 160))).ok).toBe(false); // labelled JPEG, really PNG
    expect(readPhotoDataUrl(dataUrl("image/svg+xml", new TextEncoder().encode("<svg/>"))).ok).toBe(false);
    expect(readPhotoDataUrl(dataUrl("image/jpeg", fakeJpeg(1200, 1200))).ok).toBe(false); // not shrunk
    expect(readPhotoDataUrl(dataUrl("image/jpeg", fakeJpeg(8, 8))).ok).toBe(false);
    const big = new Uint8Array(70_000);
    big.set(fakeJpeg(160, 160));
    expect(readPhotoDataUrl(dataUrl("image/jpeg", big)).ok).toBe(false);
    expect(readPhotoDataUrl("https://example.com/me.jpg").ok).toBe(false);
    expect(readPhotoDataUrl("data:image/jpeg;base64,<script>").ok).toBe(false);
  });
});
