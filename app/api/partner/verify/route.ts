import { NextResponse, type NextRequest } from "next/server";

/** D107: the emailed sign-in link. It only hands over to /partner/sign-in/link, where a button signs in. */
export function GET(request: NextRequest) {
  const t = request.nextUrl.searchParams.get("t") ?? "";
  const url = request.nextUrl.clone();
  url.pathname = "/partner/sign-in/link";
  url.search = "";
  if (t && t.length <= 100) url.searchParams.set("t", t);
  return NextResponse.redirect(url, 303);
}
