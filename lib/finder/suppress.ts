/**
 * lib/finder/suppress.ts — "Agents can ask to be removed" (D106). SERVER-ONLY.
 *
 * Any agent can ask, on the public page /agents/remove, with their license number, state and email.
 * The request takes effect at once: the agent is removed from every loan officer's Agent Finder and
 * kept out of every later sync and vendor delivery. When email is set up, a link confirms it came from
 * them; otherwise it waits for the owner's review on Agent Finder's data page. Only "Not genuine"
 * lets an agent back. The list is the only data Agent Finder shares across books, and it keeps the
 * license key and a hash of the email, never the address.
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { accountStore } from "@/lib/accounts/store";
import { emailConfig } from "@/lib/m8/server";
import { cleanEmail } from "@/lib/contacts/normalize";
import { isUsState } from "@/lib/us-states";
import { AGENT_FINDER as F } from "@/lib/content/agent-finder";
import { emailHashOf, licenseKeyOf } from "./keys-pure";
import { finderStore, type Removal, type RemovalStatus } from "./store";

export const RemovalInput = z.object({
  state: z.string().trim().toUpperCase().refine((s) => isUsState(s), "state"),
  license: z.string().trim().min(3).max(40).regex(/\d/, "license"),
  email: z.string().trim().max(200),
});

const tokenHash = (t: string) => createHash("sha256").update(`finder-remove:${t}`).digest("hex");

export type RemovalOutcome = { ok: true; emailed: boolean; removed: number } | { ok: false; error: "state" | "license" | "email" };

type Mail = { to: string; subject: string; text: string };
export type RemovalMailer = (m: Mail) => Promise<boolean>;

export async function requestRemoval(input: unknown, origin: string, now = new Date(), mailer?: RemovalMailer): Promise<RemovalOutcome> {
  const p = RemovalInput.safeParse(input);
  if (!p.success) {
    const path = String(p.error.issues[0]?.path[0] ?? "license");
    return { ok: false, error: path === "state" ? "state" : path === "email" ? "email" : "license" };
  }
  const email = cleanEmail(p.data.email);
  if (!email) return { ok: false, error: "email" };
  const licenseKey = licenseKeyOf(p.data.state, p.data.license);
  if (!licenseKey) return { ok: false, error: "license" };
  const at = now.toISOString();
  const send = mailer ?? (emailConfig() ? (await import("@/lib/pilot/service")).resendMail : null);
  const token = randomBytes(24).toString("base64url");
  const r: Removal = {
    id: `fr_${randomBytes(9).toString("base64url")}`,
    licenseKey,
    emailHash: emailHashOf(email),
    state: p.data.state,
    licenseHint: licenseKey.split(":")[1].slice(-3),
    status: send ? "pending" : "review",
    tokenHash: send ? tokenHash(token) : null,
    createdAt: at,
    decidedAt: null,
  };
  const store = finderStore();
  await store.addRemoval(r);
  const removed = (await store.deleteMatching(licenseKey, null)) + (await store.deleteMatching(null, r.emailHash));
  let emailed = false;
  if (send) {
    const link = `${origin}/agents/remove/confirm?t=${encodeURIComponent(token)}`;
    emailed = await send({ to: email, subject: F.remove.mail.subject, text: F.remove.mail.text(link) }).catch(() => false);
  }
  await accountStore().audit({ at, actor: "public:agents-remove", action: "finder.removal_request", detail: { id: r.id, state: r.state, status: r.status, removed } });
  return { ok: true, emailed, removed };
}

/** The emailed link: confirms the request (it suppressed already; this records that it came from the agent). */
export async function confirmRemoval(token: string, now = new Date()): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return false;
  const h = tokenHash(token);
  const r = (await finderStore().removals()).find((x) => x.tokenHash === h && x.status === "pending");
  if (!r) return false;
  await finderStore().setRemoval(r.id, "confirmed", now.toISOString());
  await accountStore().audit({ at: now.toISOString(), actor: "public:agents-remove", action: "finder.removal_confirmed", detail: { id: r.id } });
  return true;
}

/** The owner's review (the caller checks it's the owner): "Confirm" keeps them out; "Not genuine" lets them back on the next sync. */
export async function reviewRemoval(actorLabel: string, id: string, decision: "confirmed" | "rejected", now = new Date()): Promise<boolean> {
  const status: RemovalStatus = decision;
  const r = await finderStore().setRemoval(id, status, now.toISOString());
  if (!r) return false;
  await accountStore().audit({ at: now.toISOString(), actor: actorLabel, action: "finder.removal_review", detail: { id, decision } });
  return true;
}
