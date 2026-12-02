import { NextResponse, type NextRequest } from "next/server";
import { signOutPortal } from "@/lib/partners/auth";

/** D107: the agent signs out of the portal (their Command Center session, if any, is a different door and untouched). */
export async function POST(request: NextRequest) {
  await signOutPortal();
  const url = request.nextUrl.clone();
  url.pathname = "/partner/sign-in";
  url.search = "?e=out";
  return NextResponse.redirect(url, 303);
}
