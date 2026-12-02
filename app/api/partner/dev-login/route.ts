import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { ensureOwner } from "@/lib/accounts/auth";
import { accountStore } from "@/lib/accounts/store";
import { contactStore, type Contact } from "@/lib/contacts/store";
import { openPortalSession, REMEMBER_TTL_MS } from "@/lib/partners/auth";
import { PP_SESSION } from "@/lib/partners/doors";
import { INVITE_TTL_MS, inviteToken } from "@/lib/partners/invite";
import { partnerStore, type Partner } from "@/lib/partners/store";
import { ppDevLogin } from "@/lib/partners/switch";

/**
 * GET /api/partner/dev-login — LOCAL TESTING ONLY (D107), like /api/cc/dev-login. Off unless PP_DEV_LOGIN="1",
 * never on Vercel. For the QA scripts, which can't read email:
 *   ?email=agent@x&lo=owner@x            the agent joined with that loan officer (agent contact made if needed), signed in
 *   ?email=agent@x&lo=owner@x&join=1     a fresh invite for that agent; lands on its join page
 */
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
    joinedAt: join ? null : (prev?.joinedAt ?? at),
    lastSeenAt: prev?.lastSeenAt ?? null,
    inviteVersion: (prev?.inviteVersion ?? 0) + 1,
    settings: prev?.settings ?? { textUpdates: false, icalVersion: 1 },
  };
  await store.putPartner(p);
  if (join) {
    const t = inviteToken({ partnerId: p.id, version: p.inviteVersion, email, exp: now.getTime() + INVITE_TTL_MS });
    return NextResponse.redirect(new URL(`/partner/join?t=${encodeURIComponent(t ?? "")}`, url), 303);
  }
  const session = await openPortalSession(user!, now.getTime(), true);
  const out = NextResponse.redirect(new URL("/partner", url), 303);
  out.cookies.set(PP_SESSION, session, { httpOnly: true, sameSite: "lax", path: "/", maxAge: Math.floor(REMEMBER_TTL_MS / 1000) });
  return out;
}
