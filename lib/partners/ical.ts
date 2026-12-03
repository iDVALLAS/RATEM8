/**
 * lib/partners/ical.ts — the agent's closings calendar feed (D108). SERVER-ONLY except `buildIcs`, which is pure.
 *
 * A signed link per workspace (`/api/partner/ical/<token>`): HMAC over the workspace id and its `icalVersion`, so
 * "Make a new link" (the version goes up) and pausing or removing the workspace stop the old one. The feed holds
 * all-day events for shared buyers' closing dates only: "Closing: Ann L.", nothing else about the loan. Read live,
 * so a buyer who takes back their yes drops out at the calendar's next refresh.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PORTAL } from "@/lib/content/partner-portal";
import { partnerStore, type Partner } from "./store";
import { sharedDeals } from "./deals";

function key(): Buffer | null {
  const s = process.env.CC_LINK_SECRET?.trim() || process.env.DATABASE_URL?.trim();
  return s ? createHash("sha256").update(`pp-ical:${s}`).digest() : null;
}
const mac = (k: Buffer, payload: string) => createHmac("sha256", k).update(payload).digest("base64url").slice(0, 32);

export function icalToken(p: Pick<Partner, "id" | "settings">): string | null {
  const k = key();
  if (!k) return null;
  const payload = Buffer.from(JSON.stringify({ p: p.id, v: p.settings.icalVersion })).toString("base64url");
  return `${payload}.${mac(k, payload)}`;
}

/** The workspace a calendar link opens, if the link is genuine and current and the workspace is active. */
export async function partnerForIcal(token: string | null | undefined): Promise<Partner | null> {
  const k = key();
  if (!k || !token || token.length > 400) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const want = Buffer.from(mac(k, payload));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let o: { p?: string; v?: number };
  try {
    o = JSON.parse(Buffer.from(payload, "base64url").toString());
  } catch {
    return null;
  }
  if (!o.p || typeof o.v !== "number") return null;
  const p = await partnerStore().partner(o.p);
  return p && p.status === "active" && p.settings.icalVersion === o.v ? p : null;
}

/** "Make a new link": the old one stops working. */
export async function renewIcal(p: Partner): Promise<Partner> {
  const fresh = (await partnerStore().partner(p.id)) ?? p;
  const next = { ...fresh, settings: { ...fresh.settings, icalVersion: (fresh.settings.icalVersion || 1) + 1 } };
  await partnerStore().putPartner(next);
  return next;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line: string) => {
  const out: string[] = [];
  for (let i = 0; i < line.length; i += 73) out.push((i ? " " : "") + line.slice(i, i + 73));
  return out.join("\r\n");
};
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dayPlus = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
};

/** Pure: an iCalendar file of all-day closings. */
export function buildIcs(o: { calName: string; events: { uid: string; date: string; title: string; note: string }[]; now: Date }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LoanM8//Partner portal//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(o.calName)}`];
  for (const e of o.events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    lines.push("BEGIN:VEVENT", `UID:${esc(e.uid)}`, `DTSTAMP:${stamp(o.now)}`, `DTSTART;VALUE=DATE:${e.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${dayPlus(e.date)}`, `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(e.note)}`, "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** The feed for one workspace. */
export async function icsFor(p: Partner, loFirst: string, now = new Date()): Promise<string> {
  const C = PORTAL.closings;
  const events = (await sharedDeals(p, now)).filter((d) => d.closingOn && !d.closed).map((d) => ({ uid: `${d.loanId}.${p.id}@partner`, date: d.closingOn!, title: C.eventTitle(d.name), note: C.eventNote(loFirst) }));
  return buildIcs({ calName: C.calName(loFirst), events, now });
}
