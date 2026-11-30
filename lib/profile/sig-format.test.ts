import { describe, expect, it } from "vitest";
import { lineText, linksOf, parsePlainSignature, parseSignatureHtml, type SigDoc } from "./sig-parse";
import { docFromPlainText, sameWordsAndLinks, signatureHtml, signatureText, tidySignature } from "./sig-format";
import { ID, OUTLOOK } from "./sig-fixture";

const docOf = (html: string, layout: SigDoc["layout"] = "beside"): SigDoc => ({ v: 2, lines: parseSignatureHtml(html).lines, layout, photo: null });

describe("Tidy it up (D99, on the device, no AI)", () => {
  it("keeps every word and link identical, bolds the short labels and drops the no-break spaces", () => {
    const before = docOf(OUTLOOK);
    const after = tidySignature(before);
    expect(sameWordsAndLinks(before.lines, after.lines)).toBe(true);
    expect(linksOf(after.lines)).toEqual(linksOf(before.lines));
    expect(after.tidy).toBe(true);
    expect(after.lines.map(lineText)).toEqual([
      "Pat Example",
      "Branch Manager & Sr. Loan Originator",
      `NMLS ${ID} - WA, CA, AZ, TX`,
      "Example Home Loans",
      `NMLS ${ID}`,
      "“Clients for life, through education and trust.”",
      "A 100 Main St South, Suite 2 Exampletown, WA 98000",
      "M 206-555-0101 | O 425-555-0102 | F 425-555-0103",
      "E Pat@Example.com | A Apply Now",
      "B Book time with Pat Example",
      "Z: Zillow-Reviews C: Consumer Access",
    ]);
    const bold = after.lines.flatMap((l) => l.filter((r) => r.b && !r.href).map((r) => r.t));
    expect(bold).toEqual(["Pat Example", "Example Home Loans", "A", "M", "O", "F", "E", "A", "B", "Z:", "C:"]);
    expect(JSON.stringify(after)).not.toContain("\xa0");
    // Running it twice changes nothing more.
    expect(tidySignature(after).lines).toEqual(after.lines);
  });

  it("joins a label left alone in its own table cell to the line after it, and fixes spacing around |", () => {
    const before = docOf(`<table><tr><td>M</td><td>206-555-0101</td></tr><tr><td>E</td><td><a href="mailto:pat@example.com">pat@example.com</a></td></tr></table><p>One|Two   Three</p><p></p><p>&nbsp;</p><p>Four</p>`);
    const after = tidySignature(before);
    expect(after.lines.map(lineText)).toEqual(["M 206-555-0101", "E pat@example.com", "One | Two Three", "Four"]);
    expect(after.lines[0][0]).toEqual({ t: "M", b: true });
    expect(sameWordsAndLinks(before.lines, after.lines)).toBe(true);
  });

  it("doesn't make ordinary words into labels", () => {
    const after = tidySignature({ v: 2, lines: parsePlainSignature("I help families of all kinds\nA new way to shop\nOK then"), layout: "stacked", photo: null });
    expect(after.lines.flatMap((l) => l.filter((r) => r.b))).toEqual([]);
  });

  it("sameWordsAndLinks notices a changed word or a changed address", () => {
    const a = parsePlainSignature("Pat\nhttps://example.com/a");
    expect(sameWordsAndLinks(a, parsePlainSignature("Pat\nhttps://example.com/a"))).toBe(true);
    expect(sameWordsAndLinks(a, parsePlainSignature("Pam\nhttps://example.com/a"))).toBe(false);
    expect(sameWordsAndLinks(a, [[{ t: "Pat" }], [{ t: "https://example.com/a", href: "https://evil.example/" }]])).toBe(false);
  });
});

describe("Drawing the signature: plain text and HTML (D99)", () => {
  it("plain text says each link's address when the words don't", () => {
    const t = signatureText(tidySignature(docOf(OUTLOOK)));
    expect(t.split("\n").slice(-3)).toEqual([
      "E Pat@Example.com | A Apply Now (https://apply.example.com/pat)",
      "B Book time with Pat Example (https://book.example.com/pat)",
      `Z: Zillow-Reviews (https://www.zillow.com/lender-profile/example/) C: Consumer Access (https://www.nmlsconsumeraccess.org/EntityDetails.aspx/INDIVIDUAL/${ID})`,
    ]);
  });

  it("HTML is a table with inline styles, links kept, the photo beside, stacked or left out", () => {
    const d = tidySignature(docOf(OUTLOOK));
    const photo = { token: "a".repeat(32), type: "image/jpeg" as const, shape: "round" as const, w: 160, h: 160 };
    const src = `https://loanm8.example/sig/${"a".repeat(32)}.jpg`;
    const beside = signatureHtml({ ...d, photo }, { photoSrc: src });
    expect(beside).toMatch(/^<table role="presentation"/);
    expect(beside).toContain(`<td width="94" style="vertical-align:top;padding:0 14px 0 0;"><img src="${src}" width="80" height="80" alt="Pat Example"`);
    expect(beside).toContain("border-radius:50%");
    expect(beside).toContain(`<a href="https://apply.example.com/pat" style="color:#0b5bd3;text-decoration:underline;">Apply Now</a>`);
    expect(beside).toContain(`<a href="mailto:Pat@Example.com"`);
    expect(beside).toContain(`<b style="color:#0f6e56;">M</b>`);
    expect(beside).not.toMatch(/class=|<style|<script/);
    const stacked = signatureHtml({ ...d, layout: "stacked", photo: { ...photo, shape: "square" } }, { photoSrc: src });
    expect(stacked).toContain(`<tr><td style="padding:0 0 8px 0;"><img`);
    expect(stacked).toContain("border-radius:8px");
    expect(signatureHtml({ ...d, layout: "compact", photo }, { photoSrc: src })).not.toContain("<img");
    // A wide logo keeps its shape (and square corners even if round was picked).
    const wide = signatureHtml({ ...d, photo: { ...photo, w: 160, h: 40 } }, { photoSrc: src });
    expect(wide).toContain(`width="80" height="20"`);
    expect(wide).toContain("border-radius:8px");
  });

  it("uses only our own photo address in email; a data: picture only in the editor's preview", () => {
    const d: SigDoc = { v: 2, lines: parsePlainSignature("Pat"), layout: "beside", photo: { token: "b".repeat(32), type: "image/png", shape: "round", w: 64, h: 64 } };
    expect(signatureHtml(d, { photoSrc: "https://evil.example/pixel.gif" })).not.toContain("<img");
    expect(signatureHtml(d, { photoSrc: `/sig/${"b".repeat(32)}.png` })).not.toContain("<img");
    expect(signatureHtml(d, { photoSrc: "data:image/png;base64,AAAA" })).not.toContain("<img");
    expect(signatureHtml(d, { photoSrc: "data:image/png;base64,AAAA", preview: true })).toContain(`<img src="data:image/png;base64,AAAA"`);
    expect(signatureHtml(d, { photoSrc: `/sig/${"b".repeat(32)}.png`, preview: true })).toContain("<img");
    expect(signatureHtml(d, { photoSrc: `data:text/html;base64,AAAA`, preview: true })).not.toContain("<img");
  });

  it("an old plain-text signature reads into the new kind and says exactly the same words (migrate on read)", () => {
    for (const old of ["Pat Quinn\nMortgage Loan Officer\n\nhttps://cal.example/pat", "Pat Quinn\nMortgage Loan Officer\nExample Home Loans\n(206) 555-0101\npat@example.com\nBook a time: https://cal.example/pat"]) {
      const d = docFromPlainText(old);
      expect(signatureText(d)).toBe(old);
      expect(d.photo).toBeNull();
    }
    expect(linksOf(docFromPlainText("pat@example.com\nhttps://cal.example/pat").lines).map((l) => l.href)).toEqual(["mailto:pat@example.com", "https://cal.example/pat"]);
  });
});
