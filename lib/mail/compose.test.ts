import { describe, expect, it } from "vitest";
import { composeEmail, textToHtml } from "./compose";
import { buildMime } from "./mime";

const SIG = { text: "Pat Example\nApply Now (https://apply.example.com/pat)", html: `<table role="presentation"><tr><td><div>Pat Example</div><div><a href="https://apply.example.com/pat">Apply Now</a></div></td></tr></table>` };
const FOOTER = "--\nPat Example, NMLS #X\nExample Home Loans, NMLS #Y\n100 Main St\nEqual Housing Opportunity.\nDon't want these emails? Stop them here: https://loanm8.example/my/abc.def";

const decodeParts = (raw: string) => [...raw.matchAll(/Content-Type: (text\/(?:plain|html)); charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?=\r\n--|$)/g)].map((m) => ({ type: m[1], body: Buffer.from(m[2].replace(/\r\n/g, ""), "base64").toString("utf8") }));

describe("One email, text and HTML (D99)", () => {
  it("message, then signature, then the compliance footer, in both parts; the text part is what D49 sent", () => {
    const m = composeEmail("Hi Ann,\nThe appraisal is <set>.", SIG, FOOTER);
    expect(m.text).toBe(`Hi Ann,\nThe appraisal is <set>.\n\n${SIG.text}\n\n${FOOTER}`);
    const html = m.html!;
    const iBody = html.indexOf("The appraisal is &lt;set&gt;.");
    const iSig = html.indexOf(SIG.html);
    const iFoot = html.indexOf("Equal Housing Opportunity.");
    expect(iBody).toBeGreaterThan(0);
    expect(iSig).toBeGreaterThan(iBody);
    expect(iFoot).toBeGreaterThan(iSig);
    expect(html).toContain("Hi Ann,<br>The appraisal");
    // The footer's words are unchanged; its stop link is clickable.
    expect(html).toContain(`Stop them here: <a href="https://loanm8.example/my/abc.def" style="color:#0b5bd3;text-decoration:underline;">https://loanm8.example/my/abc.def</a>`);
    expect(html).toContain("--<br>Pat Example, NMLS #X<br>Example Home Loans, NMLS #Y<br>100 Main St<br>Equal Housing Opportunity.<br>Don&#39;t want these emails?");
  });

  it("without a signature, the email stays plain text only, exactly as before", () => {
    expect(composeEmail("Hi Ann.", null, FOOTER)).toEqual({ text: `Hi Ann.\n\n${FOOTER}`, html: null });
    expect(composeEmail("Hi escrow.", null)).toEqual({ text: "Hi escrow.", html: null });
    // To someone on the deal: message and signature, no client footer.
    const p = composeEmail("Hi escrow.", SIG);
    expect(p.text).toBe(`Hi escrow.\n\n${SIG.text}`);
    expect(p.html).toContain(SIG.html);
    expect(p.html).not.toContain("Equal Housing");
  });

  it("only https:// addresses in the message become links, and nothing in it can become markup", () => {
    expect(textToHtml(`See https://example.com/a. Or javascript:alert(1) or <img src=x onerror=1> "q"`)).toBe(
      `See <a href="https://example.com/a" style="color:#0b5bd3;text-decoration:underline;">https://example.com/a</a>. Or javascript:alert(1) or &lt;img src=x onerror=1&gt; &quot;q&quot;`,
    );
    expect(textToHtml(`https://example.com/"onmouseover="x`)).not.toMatch(/href="[^"]*"onmouseover/);
  });

  it("the Gmail message is multipart/alternative: plain text first, then HTML; attachments wrap it in multipart/mixed", () => {
    const m = composeEmail("Hi Ann.", SIG, FOOTER);
    const base = { fromName: "Pat Example", fromEmail: "pat@example.com", to: "ann@example.com", subject: "A quick update" };
    const raw = buildMime({ ...base, text: m.text, html: m.html }, new Date("2026-11-30T17:00:00Z"));
    expect(raw).toMatch(/\r\nContent-Type: multipart\/alternative; boundary="cc_[^"]+"\r\n\r\n--cc_/);
    const parts = decodeParts(raw);
    expect(parts.map((p) => p.type)).toEqual(["text/plain", "text/html"]);
    expect(parts[0].body).toBe(m.text.replace(/\n/g, "\r\n"));
    expect(parts[1].body).toContain(SIG.html);
    const withFile = buildMime({ ...base, text: m.text, html: m.html, attachments: [{ filename: "a.pdf", contentType: "application/pdf", content: new Uint8Array([1, 2, 3]) }] });
    expect(withFile).toMatch(/Content-Type: multipart\/mixed; boundary="(cc_[^"]+)"\r\n\r\n--\1\r\nContent-Type: multipart\/alternative; boundary="cc_[^"]+"\r\n\r\n--cc_/);
    expect(decodeParts(withFile).map((p) => p.type)).toEqual(["text/plain", "text/html"]);
    // Plain text only, as before, when there's no HTML.
    const plain = buildMime({ ...base, text: "Hi" });
    expect(plain).toContain("Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n");
    expect(plain).not.toContain("multipart");
  });
});
