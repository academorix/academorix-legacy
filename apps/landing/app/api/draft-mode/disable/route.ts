import { draftMode } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";

/** Leave draft mode and return to the published page. */
export async function GET(request: NextRequest) {
  (await draftMode()).disable();
  const to = request.nextUrl.searchParams.get("redirect");
  const path = to && to.startsWith("/") && !to.startsWith("//") ? to : "/";
  return NextResponse.redirect(new URL(path, request.url));
}
