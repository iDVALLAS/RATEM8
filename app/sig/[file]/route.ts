import { servePhoto } from "@/lib/profile/sig-photo";

export const dynamic = "force-dynamic";

/**
 * GET /sig/<token>.jpg|png — the photo in an email signature (D99). Public:
 * the recipient's mail app fetches it. Only a stored photo, with its own
 * type; anything else is a 404. See lib/profile/sig-photo.ts.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params;
  return servePhoto(file);
}
