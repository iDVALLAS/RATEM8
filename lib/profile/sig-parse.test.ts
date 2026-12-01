import { describe, expect, it } from "vitest";
import { cleanHref, hrefStatus, lineText, linksOf, parsePlainSignature, parseSignatureHtml, type SigDoc } from "./sig-parse";
import { signatureHtml } from "./sig-format";

import { ID, OUTLOOK } from "./sig-fixture";

const texts = (html: string) => parseSignatureHtml(html).lines.map(lineText);

describe("Reading a pasted signature (D99)", () => {
  it("reads Outlook's HTML into lines, bold and links, and drops the Office markup", () => {
    const r = parseSignatureHtml(OUTLOOK);
    expect(r.lines.map(lineText)).toEqual([
      "Pat Example",
      "Branch Manager & Sr. Loan Originator",
      `NMLS ${ID} - WA, CA, AZ, TX`,
      "Example Home Loans",
      `NMLS ${ID}`,
      "“Clients for life, through education and trust.”",
      "A\xa0 100 Main St South, Suite 2 Exampletown, WA 98000",
      "M\xa0 206-555-0101 | O 425-555-0102 | F 425-555-0103",
      "E\xa0 Pat@Example.com | A Apply Now",
      "B Book time with Pat Example",
      "Z: Zillow-Reviews\xa0 C: Consumer Access",
    ]);
    expect(r.lines[0]).toEqual([{ t: "Pat Example", b: true }]);
    expect(r.lines[3]).toEqual([{ t: "Example Home Loans", b: true }]);
    expect(r.images).toBe(1);
    expect(linksOf(r.lines)).toEqual([
      { t: "Pat@Example.com", href: "mailto:Pat@Example.com" },
      { t: "Apply Now", href: "https://apply.example.com/pat" },
      // Outlook's "safe links" wrapper is taken off: the real address is kept.
      { t: "Book time with Pat Example", href: "https://book.example.com/pat" },
      { t: "Zillow-Reviews", href: "https://www.zillow.com/lender-profile/example/" },
      { t: "Consumer Access", href: `https://www.nmlsconsumeraccess.org/EntityDetails.aspx/INDIVIDUAL/${ID}` },
    ]);
    const all = JSON.stringify(r);
    for (const bad of ["MsoNormal", "o:p", "Calibri", "spidmax", "cid:", "0563C1", "mso"]) expect(all).not.toContain(bad);
  });

  it("reads a table-built signature (a cell per piece) and Gmail's divs", () => {
    const table = `<table><tr><td><img src="https://track.example/p.gif" width=1 height=1></td><td><p><strong>Pat Example</strong></p><p>Loan Officer</p></td></tr><tr><td>M</td><td><a href="tel:+1-206-555-0101">206-555-0101</a></td></tr></table>`;
    expect(texts(table)).toEqual(["Pat Example", "Loan Officer", "M", "206-555-0101"]);
    expect(linksOf(parseSignatureHtml(table).lines)).toEqual([{ t: "206-555-0101", href: "tel:+12065550101" }]);
    const gmail = `<div dir="ltr"><div>Pat Example</div><div>Example Home Loans<br><a href="https://example.com" target="_blank">example.com</a></div><div><br></div><div>Kind regards</div></div>`;
    expect(texts(gmail)).toEqual(["Pat Example", "Example Home Loans", "example.com", "", "Kind regards"]);
  });

  it("strips scripts, styles, event handlers, images, hidden text and unsafe links (XSS)", () => {
    const cases: [string, string[]][] = [
      [`<a href="javascript:alert(1)">Click</a>`, ["Click"]],
      [`<a href="java&#x0A;script:alert(1)">Click</a>`, ["Click"]],
      [`<a href="  JaVaScRiPt:alert(1)">Click</a>`, ["Click"]],
      [`<a href="java\tscript:alert(1)">Click</a>`, ["Click"]],
      [`<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">Click</a>`, ["Click"]],
      [`<a href="vbscript:msgbox(1)">Click</a>`, ["Click"]],
      [`<a href="file:///etc/passwd">Click</a>`, ["Click"]],
      [`<a href="//evil.example/x">Click</a>`, ["Click"]],
      [`<a href="/mlo/team">Click</a>`, ["Click"]],
      [`<a href="https://user:pw@evil.example/">Click</a>`, ["Click"]],
      [`<img src=x onerror=alert(1)>Hi`, ["Hi"]],
      [`<img src="data:image/png;base64,AAAA">Hi`, ["Hi"]],
      [`<svg onload=alert(1)><text>bad</text></svg>Hi`, ["Hi"]],
      [`<style>p{color:red}</style><script>alert(1)</script>Hi`, ["Hi"]],
      [`<script>document.write("<p>bad</p>")</script>Hi`, ["Hi"]],
      [`Hi<script>never closed <b>bad</b>`, ["Hi"]],
      [`<!--<a href="https://x.example">hidden</a>-->Hi`, ["Hi"]],
      [`<span style="display:none">secret</span><span style='mso-hide:all'>secret</span><div hidden>secret</div>Hi`, ["Hi"]],
      [`<title>bad</title><iframe src="https://evil.example">bad</iframe><noscript>bad</noscript>Hi`, ["Hi"]],
      [`<div style="background:url(javascript:alert(1))" onclick="alert(1)">Hi</div>`, ["Hi"]],
      [`<object data="x"><embed src="x">bad</object><button onclick="x">bad</button>Hi`, ["Hi"]],
      [`<math><mi>bad</mi></math><template><b>bad</b></template>Hi`, ["Hi"]],
      [`<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>`, ["<script>alert(1)</script>"]],
    ];
    for (const [html, want] of cases) {
      const r = parseSignatureHtml(html);
      expect(r.lines.map(lineText), html).toEqual(want);
      expect(linksOf(r.lines), html).toEqual([]);
    }
    expect(parseSignatureHtml(`<a href="javascript:alert(1)">Click</a>`).removedLinks).toBe(1);
    expect(parseSignatureHtml(`<img src=x onerror=alert(1)>`).images).toBe(1);
  });

  it("keeps a safe link and drops its other attributes; the HTML drawn from it can't run anything", () => {
    const r = parseSignatureHtml(`<a href="https://ok.example/a?b=1&amp;c=2" onclick="alert(1)" style="x" target=_blank>OK</a> <b onmouseover="x">Bold</b> <a href="javascript:x">gone</a> <a href="http://plain.example">Old</a>`);
    expect(r.lines[0]).toEqual([
      { t: "OK", href: "https://ok.example/a?b=1&c=2" },
      { t: " " },
      { t: "Bold", b: true },
      { t: " gone " },
      { t: "Old", href: "http://plain.example/" },
    ]);
    const doc: SigDoc = { v: 2, lines: [...r.lines, ...parseSignatureHtml(`<p>&lt;img src=x onerror=alert(1)&gt; "quoted" 'single'</p>`).lines], layout: "beside", photo: null };
    const html = signatureHtml(doc);
    // No tag carries an event handler, no script/img/iframe tag, no unsafe address: typed tags are just escaped words.
    expect(html).not.toMatch(/<[^>]*\son[a-z]+=/i);
    expect(html).not.toMatch(/<(script|img|iframe|svg|style)/i);
    expect(html).not.toMatch(/(href|src)="(javascript|data|vbscript)/i);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; &quot;quoted&quot; &#39;single&#39;");
    // Only https, mailto and tel become links: the http one is plain words until it's fixed.
    expect(html.match(/href="([^"]+)"/g)).toEqual([`href="https://ok.example/a?b=1&amp;c=2"`]);
  });

  it("nested tags: an unclosed bold, a link inside a link, and close tags with nothing open", () => {
    expect(parseSignatureHtml(`<a href="https://a.example"><a href="javascript:x">Inner</a></a>`).lines[0]).toEqual([{ t: "Inner", href: "https://a.example/" }]);
    expect(parseSignatureHtml(`</b></div><p>One</p></span><p>Two</p>`).lines.map(lineText)).toEqual(["One", "Two"]);
    expect(parseSignatureHtml(`<b>Name<p>Title</p>`).lines).toEqual([[{ t: "Name", b: true }], [{ t: "Title", b: true }]]);
    expect(parseSignatureHtml(`<b>Name <span style="font-weight:normal">plain</span></b>`).lines[0]).toEqual([{ t: "Name ", b: true }, { t: "plain" }]);
    expect(parseSignatureHtml(`<p title="a > b">Hi</p>`).lines.map(lineText)).toEqual(["Hi"]);
  });
});

describe("Link detection (D99)", () => {
  it("cleans and grades addresses", () => {
    expect(cleanHref("https://Example.com/x")).toEqual({ href: "https://example.com/x", status: "ok" });
    expect(cleanHref("www.example.com/x")).toEqual({ href: "https://www.example.com/x", status: "ok" });
    expect(cleanHref("http://example.com")).toEqual({ href: "http://example.com/", status: "http" });
    expect(cleanHref("mailto:pat@example.com?subject=hi")).toEqual({ href: "mailto:pat@example.com", status: "ok" });
    expect(cleanHref("mailto:not-an-email").status).toBe("unsafe");
    expect(cleanHref("tel:(206) 555-0101")).toEqual({ href: "tel:2065550101", status: "ok" });
    expect(cleanHref("tel:12").status).toBe("unsafe");
    expect(cleanHref("https://localhost/x").status).toBe("unsafe");
    expect(cleanHref("https://" + "a".repeat(700) + ".com").status).toBe("unsafe");
    expect(hrefStatus("https://example.com/")).toBe("ok");
    expect(hrefStatus("http://example.com/")).toBe("http");
    expect(hrefStatus("javascript:alert(1)")).toBe("unsafe");
  });

  it("turns bare web and email addresses in plain text into links, leaving the words as written", () => {
    const l = parsePlainSignature("Pat Example\r\n\r\n\r\nhttps://cal.example/pat\nwww.example.com\npat@example.com\nVisit https://example.com/apply. Thanks\nCall 206-555-0101\nhttp://old.example");
    expect(l.map(lineText)).toEqual(["Pat Example", "", "https://cal.example/pat", "www.example.com", "pat@example.com", "Visit https://example.com/apply. Thanks", "Call 206-555-0101", "http://old.example"]);
    expect(linksOf(l)).toEqual([
      { t: "https://cal.example/pat", href: "https://cal.example/pat" },
      { t: "www.example.com", href: "https://www.example.com/" },
      { t: "pat@example.com", href: "mailto:pat@example.com" },
      { t: "https://example.com/apply", href: "https://example.com/apply" },
      { t: "http://old.example", href: "http://old.example/" },
    ]);
    // Bare addresses inside pasted HTML too.
    expect(linksOf(parseSignatureHtml("<p>pat@example.com</p>").lines)).toEqual([{ t: "pat@example.com", href: "mailto:pat@example.com" }]);
  });
});
