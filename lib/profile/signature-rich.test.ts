import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { User } from "@/lib/accounts/store";
import { checkSignatureLines, docOf, newMemorySignatureStore, restoreSignature, saveRichSignature, saveSignature, setSignatureStoreForTests, signatureBlock, signatureFor, signatureForEditor, signatureStore, withSignature } from "./signature";
import { newMemorySigPhotoStore, setSigPhotoStoreForTests, servePhoto, type SigPhotoStore } from "./sig-photo";
import { linksOf, parseSignatureHtml, type SigLine } from "./sig-parse";
import { tidySignature } from "./sig-format";
import { OUTLOOK } from "./sig-fixture";

const me: User = { id: "u_me", email: "me@example.com", name: "Pat Quinn", role: "lo", mloId: null, status: "active", createdAt: "", createdBy: "" };
const other: User = { ...me, id: "u_other", email: "other@example.com" };
const T0 = new Date("2026-11-30T17:00:00Z");
const later = (m: number) => new Date(T0.getTime() + m * 60_000);

const jpeg = (w: number, h: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]).toString("base64")}`;
const outlook = () => tidySignature({ v: 2, lines: parseSignatureHtml(OUTLOOK).lines, layout: "beside", photo: null }).lines;
const draft = (lines: SigLine[], layout: "beside" | "stacked" | "compact" = "beside", shape: "round" | "square" = "round") => ({ lines, layout, shape, tidy: true });

let photos: SigPhotoStore;
beforeEach(() => {
  setSignatureStoreForTests(newMemorySignatureStore());
  photos = newMemorySigPhotoStore();
  setSigPhotoStoreForTests(photos);
});
afterEach(() => {
  setSignatureStoreForTests(null);
  setSigPhotoStoreForTests(null);
});

describe("Saving the rich signature (D99)", () => {
  it("saves lines, layout and a new photo, and serves the photo at a public address", async () => {
    const r = await saveRichSignature(me, draft(outlook()), jpeg(160, 160), T0);
    expect(r.ok).toBe(true);
    const ed = await signatureForEditor(me);
    expect(ed.doc?.layout).toBe("beside");
    expect(ed.doc?.photo).toMatchObject({ type: "image/jpeg", shape: "round", w: 160, h: 160 });
    expect(ed.doc?.photo?.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const res = await servePhoto(`${ed.doc!.photo!.token}.jpg`);
    expect(res.status).toBe(200);
    // The plain text callers (D49) read the text part.
    expect(await signatureFor(me)).toContain("A Apply Now (https://apply.example.com/pat)");
    const block = (await signatureBlock(me))!;
    expect(block.html).toContain(`src="https://loanm8.com/sig/${ed.doc!.photo!.token}.jpg"`);
    expect(block.html).toContain(`href="https://book.example.com/pat"`);
  });

  it("D99.1: a link with no words (a space or an icon in Outlook) loses the link instead of blocking Save", async () => {
    const r = await saveRichSignature(me, draft([[{ t: "Pat Example" }, { t: " ", href: "https://www.example.com/reviews" }], [{ t: "\u00a0", href: "https://book.example.com/pat" }], [{ t: "Book time", href: "https://book.example.com/pat" }]]), "none", T0);
    expect(r.ok).toBe(true);
    const doc = docOf((await signatureStore().get(me.id))!)!;
    expect(linksOf(doc.lines)).toEqual([{ t: "Book time", href: "https://book.example.com/pat" }]);
    const p = parseSignatureHtml(`<p>Pat Example <a href="https://www.example.com/reviews"><span>&nbsp;</span><img src="cid:x"></a></p><p><a href="https://book.example.com/pat">Book time</a></p>`);
    expect(linksOf(p.lines)).toEqual([{ t: "Book time", href: "https://book.example.com/pat" }]);
  });

  it("refuses what the editor would refuse, checked again on the server", async () => {
    const bad: [SigLine[], RegExp][] = [
      [[[{ t: "Apply", href: "javascript:alert(1)" }]], /isn't a web, email or phone address/],
      [[[{ t: "Apply", href: "http://apply.example.com" }]], /https:\/\//],
      [[[{ t: "Apply", href: "data:text/html,hi" }]], /isn't a web/],
      [[[{ t: "Rates from 5.99%" }]], /rates or percentages/],
      [[[{ t: ["Guaran", "teed approval"].join("") }]], /promise or claim/],
      [[[{ t: "Great for young families" }]], /fair housing/],
      [[[{ t: "<b>Pat</b>" }]], /< and >/],
      [[[{ t: "Acct 4111 1111 1111 1111" }]], /account number/],
      [Array.from({ length: 17 }, (_, i) => [{ t: `line ${i}` }]), /16 lines/],
    ];
    for (const [lines, why] of bad) {
      const r = await saveRichSignature(me, draft(lines), "none", T0);
      expect(r.ok, JSON.stringify(lines)).toBe(false);
      expect(r.ok === false && r.error, JSON.stringify(lines)).toMatch(why);
    }
    // Not the right shape at all, or an extra field the editor never sends.
    expect((await saveRichSignature(me, { lines: "x", layout: "beside", shape: "round" }, "none")).ok).toBe(false);
    expect((await saveRichSignature(me, { ...draft([[{ t: "Pat" }]]), html: "<script>" }, "none")).ok).toBe(false);
    expect((await saveRichSignature(me, draft([[{ t: "Pat", href: "https://a.example", onclick: "x" } as never]]), "none")).ok).toBe(false);
    expect((await saveRichSignature(me, draft([[{ t: "Pat" }]], "fancy" as never), "none")).ok).toBe(false);
    expect((await saveRichSignature(me, draft([[{ t: "Pat" }]]), "data:image/svg+xml;base64,PHN2Zy8+")).ok).toBe(false);
    expect((await saveRichSignature({ ...me, status: "disabled" }, draft([[{ t: "Pat" }]]), "none")).ok).toBe(false);
    expect(await signatureFor(me)).toBe("");
  });

  it("phone numbers are fine in a signature (the account-number check no longer reads one as an account)", () => {
    expect(checkSignatureLines([[{ t: "M 206-555-0101 | O (425) 555-0102 | F 425.555.0103 | +1 206 555 0104" }]]).ok).toBe(true);
    expect(checkSignatureLines([[{ t: "SSN 123-45-6789" }]]).ok).toBe(false);
  });

  it("keeps the old one: Use my old one swaps them, and back again", async () => {
    await saveSignature(me, "Pat Quinn\nhttps://cal.example/pat", T0);
    expect((await signatureForEditor(me)).prev).toBeNull();
    await saveRichSignature(me, draft(outlook()), jpeg(160, 160), later(1));
    const ed = await signatureForEditor(me);
    expect(ed.prev?.updatedAt).toBe(T0.toISOString());
    expect(await signatureFor(me)).toContain("Pat Example");
    expect(await restoreSignature(me, later(2))).toEqual({ ok: true, text: "Pat Quinn\nhttps://cal.example/pat" });
    expect(await signatureFor(me)).toBe("Pat Quinn\nhttps://cal.example/pat");
    // The one it replaced is kept in turn, photo and all.
    const back = await signatureForEditor(me);
    expect(back.prev?.doc?.photo?.token).toBe(ed.doc?.photo?.token);
    expect((await servePhoto(`${ed.doc!.photo!.token}.jpg`)).status).toBe(200);
    await restoreSignature(me, later(3));
    expect(await signatureFor(me)).toContain("Pat Example");
    // Clearing keeps the old one too.
    await saveRichSignature(me, draft([]), "none", later(4));
    expect(await signatureFor(me)).toBe("");
    expect((await signatureForEditor(me)).prev?.doc?.photo?.token).toBe(ed.doc?.photo?.token);
    expect(await signatureBlock(me)).toBeNull();
    expect((await restoreSignature(me, later(5))).ok).toBe(true);
    expect(await signatureFor(me)).toContain("Pat Example");
  });

  it("one photo at a time: replacing it changes the address, and a photo no version uses stops working", async () => {
    await saveRichSignature(me, draft(outlook()), jpeg(160, 160), T0);
    const a = (await signatureForEditor(me)).doc!.photo!.token;
    await saveRichSignature(me, draft(outlook()), "keep", later(1));
    expect((await signatureForEditor(me)).doc!.photo!.token).toBe(a); // "keep" keeps the same address
    await saveRichSignature(me, draft(outlook(), "beside", "square"), jpeg(150, 150), later(2));
    const b = (await signatureForEditor(me)).doc!.photo!.token;
    expect(b).not.toBe(a);
    expect((await signatureForEditor(me)).doc!.photo!.shape).toBe("square");
    // a is still the kept old one's photo; one more save drops it.
    expect((await servePhoto(`${a}.jpg`)).status).toBe(200);
    await saveRichSignature(me, draft(outlook()), "none", later(3));
    expect((await servePhoto(`${a}.jpg`)).status).toBe(404);
    expect((await servePhoto(`${b}.jpg`)).status).toBe(200); // the kept old one's
    expect(await photos.forUser(me.id)).toEqual([b]);
  });

  it("each person only ever changes their own signature", async () => {
    await saveRichSignature(me, draft(outlook()), jpeg(160, 160), T0);
    await saveRichSignature(other, draft([[{ t: "Other Person" }]]), "keep", T0);
    expect(await signatureFor(other)).toBe("Other Person");
    // "keep" for someone else never borrows my photo.
    expect((await signatureForEditor(other)).doc?.photo).toBeNull();
    expect(await signatureFor(me)).toContain("Pat Example");
    expect((await photos.forUser(other.id)).length).toBe(0);
  });

  it("an old D49 signature is read as the new kind and sends the same plain text, with HTML alongside", async () => {
    await signatureStore().put({ userId: me.id, text: "Pat Quinn\nMortgage Loan Officer\n\npat@example.com\nhttps://cal.example/pat", updatedAt: T0.toISOString() });
    const ed = await signatureForEditor(me);
    expect(ed.doc?.lines.length).toBe(5);
    expect(ed.doc?.photo).toBeNull();
    const b = (await signatureBlock(me))!;
    expect(b.text).toBe("Pat Quinn\nMortgage Loan Officer\n\npat@example.com\nhttps://cal.example/pat");
    expect(b.html).toContain(`<a href="mailto:pat@example.com"`);
    expect(b.html).toContain(`<a href="https://cal.example/pat"`);
    expect(b.html).not.toContain("<img");
    const m = await withSignature(me, "The appraisal is set.");
    expect(m.text).toBe(`The appraisal is set.\n\n${b.text}`);
    expect(m.html).toContain(b.html);
  });
});
