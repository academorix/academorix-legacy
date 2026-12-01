import { getLiveData } from "@/src/functions/live.function";
import { isRegistrySport } from "@/src/functions/registry-sport.function";
import { llmsTxt, siteOpen } from "@/src/functions/seo.function";
import { currentSite, siteIndexable } from "@/src/functions/site.function";

export const dynamic = "force-dynamic";

/**
 * `/llms.txt` per host (audit A10): the academy's public facts for AI assistants, from its
 * published document and public live data. Closed (the same plain 404 as an unknown host) for a
 * site marked "don't index" and every deployment that isn't production, by the switch robots.txt
 * uses; the live data is asked for only when the file is open.
 */
export async function GET(): Promise<Response> {
  const found = await currentSite();
  const indexable = siteIndexable();
  const open =
    !!found &&
    siteOpen({
      primaryHost: found.primaryHost,
      noIndex: !!found.site.seo.noIndex,
      indexable,
    });
  const body = open
    ? llmsTxt({
        name: found.academy.name,
        site: found.site,
        primaryHost: found.primaryHost,
        indexable,
        v2: found.v2 ?? null,
        live: found.v2 ? await getLiveData(found.primaryHost) : null,
        knows: isRegistrySport,
      })
    : null;
  if (body === null)
    return new Response("Not found.", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
