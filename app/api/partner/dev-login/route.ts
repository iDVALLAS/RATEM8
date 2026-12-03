import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { ensureOwner } from "@/lib/accounts/auth";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { openPortalSession, REMEMBER_TTL_MS } from "@/lib/partners/auth";
import { PP_SESSION } from "@/lib/partners/doors";
import { INVITE_TTL_MS, inviteToken } from "@/lib/partners/invite";
import { partnerStore, type Partner, type PartnerUser } from "@/lib/partners/store";
import type { FinderAgent, FinderEvent, VendorStats } from "@/lib/finder/types";
import { pipelineStore, type Loan } from "@/lib/pipeline/store";
import { ppDevLogin } from "@/lib/partners/switch";
import { CONNECT_TTL_MS, connectToken, sendBuyer } from "@/lib/partners/referrals";

/**
 * GET /api/partner/dev-login — LOCAL TESTING ONLY (D107), like /api/cc/dev-login. Off unless PP_DEV_LOGIN="1",
 * never on Vercel. For the QA scripts, which can't read email:
 *   ?email=agent@x&lo=owner@x            the agent joined with that loan officer (agent contact made if needed), signed in
 *   ?email=agent@x&lo=owner@x&join=1     a fresh invite for that agent; lands on its join page
 *   ?email=agent@x&lo=owner@x&deal=1     D108: also two example buyers with loans going, one who said yes to this
 *                                        agent (a shared deal) and one who named them without a yes
 *   ?email=agent@x&lo=owner@x&buyer=1    D109: also sends one example buyer (the real path); lands on Send a buyer
 *   …&buyer=1&connect=1                  and opens that buyer's own link instead (no portal session)
 *   …&deal=1&letter=1                    D110: also asks for a pre-approval letter on Ann's shared deal (the real path)
 *   …&marketing=1                        D111: also an open house plan sent to this agent to agree (the real path)
 *   …&note=1                             D112: also this month's market note, saved and shared (the real path); lands on Learn
 *   …&quiet=1                            D112: the agent joined 40 days ago (a check-in reminder shows for the loan officer)
 *   …&health=1                           D113: an unread message, a waiting answer (with deal=1), the plan agreed (with
 *                                        marketing=1), a brokerage change and a producer in Agent Finder
 */
async function seedDeals(owner: string, by: string, agent: Contact, now: Date) {
  const at = now.toISOString();
  const day = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const people: [string, string, string, boolean, Partial<Loan>][] = [
    ["Ann", "Example", "dev-ann", true, { milestone: "Appraisal Ordered", keyDates: { application: day(-12), lockExpires: null, appraisal: null, clearToClose: null, closing: day(18) } }],
    ["Ben", "Sample", "dev-ben", true, { milestone: "Clear to Close", keyDates: { application: day(-30), lockExpires: null, appraisal: day(-14), clearToClose: day(-1), closing: day(6) } }],
    ["Cy", "Other", "dev-cy", false, { milestone: "Application Taken", keyDates: { application: day(-2), lockExpires: null, appraisal: null, clearToClose: null, closing: null } }],
  ];
  for (const [first, last, key, yes, over] of people) {
    const id = `c_${key}_${agent.id}`.slice(0, 60);
    const buyer = { id, firstName: first, lastName: last, phone: null, phone2: null, email: `${key}@example.com`, street: null, city: null, state: "WA", zip: null, relationship: "lead", leadSource: null, referredBy: null, notes: null, tags: [], loan: null, agent: null, ownerUserId: owner, kind: "contact", provenance: "personal", locked: false, source: "dev login", createdAt: at, updatedAt: at, partnerUpdates: { allowed: yes, agentContactId: agent.id, proof: "Example: said yes on the phone", at, by } } as Contact;
    await contactStore().put(buyer);
    await pipelineStore().put({ id: `L_${key}_${agent.id}`.slice(0, 60), ownerUserId: owner, externalId: key, source: "dev", contactId: id, borrowerName: `${first} ${last}`, purpose: "Purchase", loanType: null, amount: null, noteRate: null, milestone: "Application Taken", milestoneAt: at, history: [], keyDates: { application: null, lockExpires: null, appraisal: null, clearToClose: null, closing: null }, agentName: null, closed: false, dead: false, updatedAt: at, ...over });
  }
}
async function seedHealth(owner: string, p: Partner, user: PartnerUser, agent: Contact, url: URL, now: Date, landing: string) {
  const store = partnerStore();
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const msgs = await store.messages(p.id);
  if (!msgs.some((m) => m.id === `ppm_devh_${p.id}`)) {
    await store.putMessage({ id: `ppm_devh_${p.id}`, partnerId: p.id, loanId: "general", from: "agent", by: user.email, body: "Do you have time next week to talk through a buyer class?", at: ago(2), readAt: null });
    if (url.searchParams.get("deal") === "1") await store.putMessage({ id: `ppm_devw_${p.id}`, partnerId: p.id, loanId: `L_dev-ann_${agent.id}`.slice(0, 60), from: "agent", by: user.email, body: "Has the appraisal been scheduled?", at: ago(0.2), readAt: null });
  }
  const pieceId = landing.startsWith("/partner/marketing/") ? decodeURIComponent(landing.slice("/partner/marketing/".length)) : null;
  if (pieceId) {
    const { agreePiece } = await import("@/lib/partners/comarketing");
    const x = await store.piece(pieceId);
    const lo = await accountStore().userById(owner);
    if (x?.terms && lo) await agreePiece(user, { partner: p, lo, loFirst: (lo.name || "").split(/\s+/)[0] ?? "" }, pieceId, x.terms, url.origin, now);
  }
  const { finderStore } = await import("@/lib/finder/store");
  const at = now.toISOString();
  const base = { ownerUserId: owner, licenseState: "WA", licenseNumber: null, licenseKey: null, emailHashes: [], city: "Seattle", state: "WA", details: [], removed: [], closings: [], vendorPrev: null, vendorRaw: null, hidden: false, createdAt: at, updatedAt: at };
  const vendor = (firm: string, units: number): VendorStats => ({ vendor: "retr", at: ago(20).slice(0, 10), firm, buyerUnits: units, sellerUnits: null, buyerVolume: null, sellerVolume: null, partnerLoanCount: null, partnerLos: [], loansByType: {} });
  const mine = `fa_devh_${agent.id}`.slice(0, 60);
  const agents: FinderAgent[] = [
    { ...base, id: mine, firstName: agent.firstName, lastName: agent.lastName, firm: "Harbor Point Realty", vendor: vendor("Harbor Point Realty", 14), sources: ["own_loans", "vendor_retr"], contactId: agent.id },
    { ...base, id: `fa_devh_prod_${owner}`.slice(0, 60), firstName: "Robin", lastName: "Producer", firm: "Lakeview Homes", vendor: vendor("Lakeview Homes", 40), sources: ["vendor_retr"], contactId: null },
  ];
  await finderStore().putAgents(agents);
  const ev: FinderEvent = { id: `fe_devh_${agent.id}`.slice(0, 60), ownerUserId: owner, agentId: mine, subject: null, kind: "firm_change", at: ago(25).slice(0, 10), source: "vendor_retr", origin: "delivery", detail: { from: "Example Realty", to: "Harbor Point Realty" } };
  await finderStore().addEvents([ev]);
}

export async function GET(req: Request) {
  if (!ppDevLogin()) return new NextResponse("Not found", { status: 404 });
  await ensureOwner();
  const url = new URL(req.url);
  const email = (url.searchParams.get("email") ?? "").trim().toLowerCase();
  const lo = await accountStore().userByEmail(url.searchParams.get("lo") ?? process.env.MLO_OWNER_EMAIL ?? "");
  if (!email || !lo) return new NextResponse("Need ?email= and a loan officer account (?lo=)", { status: 404 });
  const now = new Date();
  const at = now.toISOString();
  const cs = contactStore();
  let c: Contact | null = (await cs.findMatches(lo.id, [], [email])).find((x) => x.kind === "agent") ?? null;
  if (!c) {
    const first = email.split("@")[0]?.replace(/[^a-z]/gi, "") || "Agent";
    c = { id: `c_${randomBytes(9).toString("base64url")}`, firstName: first.charAt(0).toUpperCase() + first.slice(1), lastName: "Example", phone: null, phone2: null, email, street: null, city: null, state: null, zip: null, relationship: "agent", leadSource: null, referredBy: null, notes: null, tags: [], loan: null, agent: { brokerage: "Example Realty", units: null, volume: null, buyerUnits: null, listingUnits: null, avgPrice: null, topLender: null }, ownerUserId: lo.id, kind: "agent", provenance: "personal", locked: false, source: "dev login", createdAt: at, updatedAt: at } as Contact;
    await cs.put(c);
  }
  const store = partnerStore();
  const prev = await store.partnerForContact(lo.id, c.id);
  const join = url.searchParams.get("join") === "1";
  let user = await store.userByEmail(email);
  if (!join && !user) {
    user = { id: `ppu_${randomBytes(9).toString("base64url")}`, email, name: `${c.firstName} ${c.lastName}`.trim(), phone: null, licenseState: null, licenseNo: null, brokerage: "Example Realty", createdAt: at, status: "active" };
    await store.putUser(user);
  }
  const p: Partner = {
    id: prev?.id ?? `pp_${randomBytes(9).toString("base64url")}`,
    ownerUserId: lo.id,
    agentContactId: c.id,
    partnerUserId: join ? (prev?.partnerUserId ?? null) : user!.id,
    email,
    status: join ? "invited" : "active",
    invitedAt: prev?.invitedAt ?? at,
    invitedBy: lo.email,
    // D112: &quiet=1 dates the join 40 days back, so a check-in reminder shows.
    joinedAt: join ? null : url.searchParams.get("quiet") === "1" ? new Date(now.getTime() - 40 * 86_400_000).toISOString() : (prev?.joinedAt ?? at),
    lastSeenAt: prev?.lastSeenAt ?? null,
    inviteVersion: (prev?.inviteVersion ?? 0) + 1,
    settings: prev?.settings ?? { textUpdates: false, icalVersion: 1 },
  };
  await store.putPartner(p);
  if (join) {
    const t = inviteToken({ partnerId: p.id, version: p.inviteVersion, email, exp: now.getTime() + INVITE_TTL_MS });
    return NextResponse.redirect(new URL(`/partner/join?t=${encodeURIComponent(t ?? "")}`, url), 303);
  }
  if (url.searchParams.get("deal") === "1") await seedDeals(lo.id, lo.email, c, now);
  // D110: &letter=1 (with deal=1) asks for a letter on Ann's shared deal through the real path; lands on Letters.
  if (url.searchParams.get("deal") === "1" && url.searchParams.get("letter") === "1") {
    const { askLetter } = await import("@/lib/partners/letters");
    const loanId = `L_dev-ann_${c.id}`.slice(0, 60);
    const prev = (await store.lettersOf(p.id)).find((x) => x.loanId === loanId && x.status === "waiting");
    if (!prev) await askLetter(user!, { partner: p, lo, loFirst: (lo.name || "").split(/\s+/)[0] ?? "" }, { loanId, amount: "485000", address: "123 Example St, Seattle, WA 98101" }, url.origin, now);
  }
  // D109: ?buyer=1 sends one example buyer through the real Send a buyer path; &connect=1 then opens that buyer's own link.
  let landing = "/partner";
  // D111: &marketing=1 starts an open house plan through the real path, fills it in and sends it to this agent to agree.
  if (url.searchParams.get("marketing") === "1") {
    const { proposePiece, savePiece, startPiece } = await import("@/lib/partners/comarketing");
    const s = await startPiece(lo, p.id, "open_house", now);
    if (s.ok) {
      const x = (await store.piece(s.id))!;
      const day = new Date(now.getTime() + 9 * 86_400_000).toISOString().slice(0, 10);
      await savePiece(lo, s.id, { title: x.title, date: day, time: "1 to 3 PM", place: "123 Example St, Seattle, WA 98101", audience: "", loPct: "50", basis: "", paidBy: "lo_first", words: x.words, ...Object.fromEntries(x.lines.flatMap((l, i) => [[`label${i}`, l.label], [`amount${i}`, String(l.cents / 100)], [`whose${i}`, l.whose]])) }, now);
      await proposePiece(lo, s.id, url.origin, now);
      landing = `/partner/marketing/${encodeURIComponent(s.id)}`;
    }
  }
  // D113: &health=1 gives Partnership health something to show: an agent message unread for two days, an answer the
  // agent is waiting on (with deal=1), the open house agreed (with marketing=1), and Agent Finder facts: this agent's
  // brokerage change and a producer from the loan officer's own feed who isn't on the portal yet.
  if (url.searchParams.get("health") === "1") await seedHealth(lo.id, p, user!, c, url, now, landing);
  // D112: &note=1 saves and shares this month's market note through the real path; lands on Learn.
  if (url.searchParams.get("note") === "1") {
    const { saveNote, shareNote } = await import("@/lib/partners/notes");
    const cur = (await store.notesOf(lo.id)).find((n) => n.month === now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }).slice(0, 7));
    if (!cur || cur.status !== "shared") {
      await saveNote(lo, { area: "North Seattle", title: "This month in North Seattle", body: "Open house traffic picked up over the last two weekends, and more sellers are listing before the holidays.\n\nBuyers keep asking about down payment help programs. I'm glad to walk any of your buyers through the options and what each one asks for." }, now);
      await shareNote(lo, url.origin, now);
    }
    landing = "/partner/learn#note";
  }
  if (url.searchParams.get("buyer") === "1") {
    const n = (await store.referralsOf(p.id)).length + 1;
    const r = await sendBuyer(user!, { partner: p, lo, loFirst: (lo.name || "").split(/\s+/)[0] ?? "" }, { first: "Dana", last: `Buyer${n}`, email: `dev-buyer-${n}-${p.id.slice(-6).toLowerCase()}@example.com`, state: user!.licenseState ?? c.state ?? "WA", timeline: "three_months", price: "300_500", notes: "Prefers evenings.", asked: "yes" }, url.origin, now);
    if (r.ok && url.searchParams.get("connect") === "1") {
      const t = connectToken(r.referral, now.getTime() + CONNECT_TTL_MS);
      return NextResponse.redirect(new URL(`/partner/connect?t=${encodeURIComponent(t ?? "")}`, url), 303);
    }
    landing = "/partner/send";
  }
  const session = await openPortalSession(user!, now.getTime(), true);
  const out = NextResponse.redirect(new URL(landing, url), 303);
  out.cookies.set(PP_SESSION, session, { httpOnly: true, sameSite: "lax", path: "/", maxAge: Math.floor(REMEMBER_TTL_MS / 1000) });
  return out;
}
