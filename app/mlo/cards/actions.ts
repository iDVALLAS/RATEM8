"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/accounts/auth";
import { encodeFlash } from "@/lib/mlo/flash";
import { cancelCards, disconnectThanks, discardCards, prepareCards, prepareNeighborhood, sendCards, setNoMail } from "@/lib/cards/service";
import { assembleCards, saveCardSettings } from "@/lib/cards/plan";

const go = (where: string, ok: boolean, lines: string[]): never => {
  const [path, hash] = where.split("#");
  return redirect(`${path}${path.includes("?") ? "&" : "?"}f=${encodeURIComponent(encodeFlash({ ok, lines }))}${hash ? `#${hash}` : ""}`);
};
const me = async () => (await currentUser()) ?? redirect("/sign-in");

/** D53: price the cards (nothing is charged), then show the review. */
export async function prepareCardsAction(fd: FormData): Promise<void> {
  const u = await me();
  const [designId, designImage] = String(fd.get("design") ?? "").split("|");
  const r = await prepareCards(u, {
    kind: fd.get("kind") === "postcard" ? "postcard" : "notecard",
    size: fd.get("size") === "6x9" ? "6x9" : "4x6",
    designId: Number(designId),
    designImage: designImage ?? "",
    styleId: Number(fd.get("style")) || null,
    message: String(fd.get("message") ?? ""),
    contactIds: fd.getAll("contactIds").map(String).filter(Boolean),
  });
  if (r.ok) redirect(`/mlo/cards?d=${encodeURIComponent(r.order.id)}`);
  go("/mlo/cards", false, [r.error, ...(r.skipped?.length ? [`Left out: ${r.skipped.slice(0, 8).map((s) => `${s.name} (${s.reason})`).join("; ")}${r.skipped.length > 8 ? ` and ${r.skipped.length - 8} more` : ""}.`] : [])]);
}

export async function sendCardsAction(orderId: string): Promise<void> {
  const r = await sendCards(await me(), orderId);
  if (!r.ok) go(`/mlo/cards?d=${encodeURIComponent(orderId)}`, false, [r.error]);
  else go("/mlo/cards", true, [`Sent ${r.count} card${r.count === 1 ? "" : "s"} to Thanks.io.${r.testMode ? " Your Thanks.io account is in test mode, so Thanks.io cancels them instead of mailing. Turn test mode off in Thanks.io to mail for real." : " Thanks.io allows about an hour to cancel from its dashboard."}`]);
}

export async function discardCardsAction(orderId: string): Promise<void> {
  await discardCards(await me(), orderId);
  go("/mlo/cards", true, ["Nothing was sent."]);
}

export async function disconnectThanksAction(): Promise<void> {
  const ok = await disconnectThanks(await me());
  go("/mlo/cards", ok, [ok ? "Disconnected. To remove Command Center's access completely, also remove it in Thanks.io under API Access." : "Nothing was connected."]);
}

/** From a contact's page: no cards by mail for them (or cards again). */
export async function noMailAction(contactId: string, noMail: boolean): Promise<void> {
  const ok = await setNoMail(await me(), contactId, noMail);
  go(`/mlo/contacts/${encodeURIComponent(contactId)}`, ok, [ok ? (noMail ? "No cards by mail for them." : "Cards by mail are back on for them.") : "Couldn't change that."]);
}

/** D54.1: price postcards to the homes around an address (nothing bought yet). */
export async function neighborhoodAction(fd: FormData): Promise<void> {
  const u = await me();
  const [designId, designImage] = String(fd.get("design") ?? "").split("|");
  const r = await prepareNeighborhood(u, {
    street: String(fd.get("street") ?? ""),
    city: String(fd.get("city") ?? ""),
    state: String(fd.get("state") ?? ""),
    zip: String(fd.get("zip") ?? ""),
    count: Number(fd.get("count")),
    audience: String(fd.get("audience") ?? ""),
    size: fd.get("size") === "6x9" ? "6x9" : "4x6",
    designId: Number(designId),
    designImage: designImage ?? "",
    message: String(fd.get("message") ?? ""),
  });
  if (r.ok) redirect(`/mlo/cards?d=${encodeURIComponent(r.order.id)}`);
  go("/mlo/cards", false, [r.error]);
}

/** D118: "mail holiday cards to my agent list": M8 puts the order together and Thanks.io prices it (Full-auto may send it). */
export async function assembleCardsAction(fd: FormData): Promise<void> {
  const u = await me();
  const r = await assembleCards(u, { occasion: String(fd.get("occasion") ?? ""), listId: String(fd.get("listId") ?? ""), card: String(fd.get("card") ?? "notecard"), ask: String(fd.get("ask") ?? "") });
  if (r.ok) redirect(`/mlo/cards?d=${encodeURIComponent(r.order.id)}`);
  go("/mlo/cards", false, [r.error, ...(r.skipped?.length ? [`Left out: ${r.skipped.slice(0, 6).map((s) => `${s.name} (${s.reason})`).join("; ")}${r.skipped.length > 6 ? ` and ${r.skipped.length - 6} more` : ""}.`] : [])]);
}

/** D118: Ask me first / Full-auto / Off, the budgets and who gets seasonal cards. */
export async function saveCardSettingsAction(fd: FormData): Promise<void> {
  const u = await me();
  const r = await saveCardSettings(u, { mode: String(fd.get("mode") ?? ""), perOrderDollars: String(fd.get("perOrder") ?? "").replace(/[$,\s]/g, ""), monthlyDollars: String(fd.get("monthly") ?? "").replace(/[$,\s]/g, ""), listId: String(fd.get("listId") ?? ""), card: String(fd.get("card") ?? "notecard"), agree: fd.get("agree") === "yes" });
  if (!r.ok) return go("/mlo/cards#autopilot", false, [r.error]);
  go("/mlo/cards#autopilot", true, [r.settings.mode === "auto" ? "Full-auto is on for cards, inside your limits. You get an email with Stop each time." : r.settings.mode === "off" ? "M8 won't put card orders together on its own." : "M8 puts card orders together and waits for you to review them."]);
}

/** D118: Stop an order (one tap: it takes something back). Thanks.io refunds it while it's still reviewing. */
export async function stopCardsAction(orderId: string): Promise<void> {
  const r = await cancelCards(await me(), orderId);
  go(`/mlo/cards?d=${encodeURIComponent(orderId)}`, r.ok, [r.ok ? "Stopped. Thanks.io took the order back and returned the credits to your account." : r.error]);
}
