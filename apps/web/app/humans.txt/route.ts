import { SITE_URL, STATUS_URL } from "@/lib/marketing/site";
import { humansTxt } from "@/lib/marketing/well-known";

export function GET(): Response {
  return new Response(humansTxt(SITE_URL, STATUS_URL), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
