import { SITE_URL } from "@/src/functions/marketing/site.function";
import { securityTxt } from "@/src/functions/marketing/well-known.function";

// Per request, so Expires keeps rolling forward without a rebuild.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return new Response(securityTxt(SITE_URL, new Date()), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}
