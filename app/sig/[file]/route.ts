import { servePhoto } from "@/lib/profile/sig-photo";
import { mailPhotoStore } from "@/lib/mail/photo";

export const dynamic = "force-dynamic";

/**
 * GET /sig/<token>.jpg|png — the photo in an email signature (D99) or a photo
 * shown inside an email (D122). Public: the recipient's mail app fetches it.
 * Only a stored photo, with its own type; anything else is a 404. See
 * lib/profile/sig-photo.ts and lib/mail/photo.ts.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params;
  const sig = await servePhoto(file);
  return sig.status === 404 ? servePhoto(file, mailPhotoStore()) : sig;
}
