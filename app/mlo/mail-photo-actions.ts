"use server";

import { currentUser } from "@/lib/accounts/auth";
import { addMailPhoto } from "@/lib/mail/photo";

/** D122: a photo for an email, already shrunk on the device. Returns where it shows; nothing is sent here. */
export async function addMailPhotoAction(dataUrl: string): Promise<{ ok: true; token: string; src: string; w: number; h: number } | { ok: false; error: string }> {
  const u = await currentUser();
  if (!u) return { ok: false, error: "Sign in again to add a photo." };
  if (u.status !== "active") return { ok: false, error: "Your account isn't active." };
  return addMailPhoto(u.id, typeof dataUrl === "string" ? dataUrl : "");
}
