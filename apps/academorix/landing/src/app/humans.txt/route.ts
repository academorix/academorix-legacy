import { SITE_URL, STATUS_URL } from "@/src/functions/marketing/site.function";
import { humansTxt } from "@/src/functions/marketing/well-known.function";

export function GET(): Response {
  return new Response(humansTxt(SITE_URL, STATUS_URL), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
