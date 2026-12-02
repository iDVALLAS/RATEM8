import { NextResponse, type NextRequest } from "next/server";
import { currentPartnerUser } from "@/lib/partners/auth";
import { PP_WORKSPACE } from "@/lib/partners/doors";
import { workspacesFor } from "@/lib/partners/service";

/** D107: open another of the agent's workspaces (another loan officer). Only one of their own; anything else is ignored. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/partner";
  url.search = "";
  const res = NextResponse.redirect(url, 303);
  const user = await currentPartnerUser();
  const w = request.nextUrl.searchParams.get("w") ?? "";
  if (user && (await workspacesFor(user)).some((x) => x.partner.id === w)) {
    res.cookies.set(PP_WORKSPACE, w, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/partner", maxAge: 30 * 86_400 });
  }
  return res;
}
