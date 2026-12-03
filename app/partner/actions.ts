"use server";

/**
 * D108: the agent's own actions (their portal session only). Value-carrying buttons are bound
 * (`action.bind(null, value)`), never name/value.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { pickWorkspace } from "@/lib/partners/service";
import { GENERAL, postAgentMessage } from "@/lib/partners/messages";
import { renewIcal } from "@/lib/partners/ical";
import { accountStore } from "@/lib/accounts/store";

const LOAN = /^[\w-]{1,80}$/;

async function workspace() {
  const user = await currentPartnerUser();
  if (!user) redirect("/partner/sign-in");
  const { current } = await pickWorkspace(user, (await cookies()).get(PP_WORKSPACE)?.value ?? null);
  if (!current) redirect("/partner");
  return { user, ws: current };
}

async function origin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null;
}

/** A message in one thread (a shared deal's, or General). */
export async function postMessageAction(loanId: string, fd: FormData): Promise<void> {
  const { user, ws } = await workspace();
  const thread = loanId === GENERAL || LOAN.test(loanId) ? loanId : GENERAL;
  const r = await postAgentMessage(user, ws, thread, String(fd.get("body") ?? "").slice(0, 2000), await origin());
  const d = encodeURIComponent(thread);
  redirect(r.ok ? `/partner/messages?d=${d}&ok=1#thread` : `/partner/messages?d=${d}&err=${encodeURIComponent(r.error)}#thread`);
}

/** "Make a new link" for the closings calendar: the old one stops working. */
export async function renewIcalAction(): Promise<void> {
  const { user, ws } = await workspace();
  await renewIcal(ws.partner);
  await accountStore().audit({ at: new Date().toISOString(), actor: `partner:${user.id}`, action: "partner.calendar", detail: { partnerId: ws.partner.id, renewed: true } });
  redirect("/partner/closings?renewed=1#feed");
}
