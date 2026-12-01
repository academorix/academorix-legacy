import { indexNowKey } from "@/src/functions/indexnow.function";
import { currentSite, requestHost, siteIndexable } from "@/src/functions/site.function";

/*
 * `/indexnow-key.txt`: the IndexNow key of this host (SEO-T14), named as `keyLocation` by every
 * publish ping, so Bing and Yandex can check the submission came from the site's owner. Served
 * on the site's primary host in production only, and only when the Worker has its revalidation
 * token (the key is derived from it, src/functions/indexnow.function.ts); anything else is a plain 404.
 */
export async function GET(): Promise<Response> {
  const host = await requestHost();
  const found = await currentSite();
  const key =
    found && host && host === found.primaryHost && siteIndexable()
      ? indexNowKey(process.env.SITES_REVALIDATE_TOKEN, host)
      : null;
  if (!key) return new Response(null, { status: 404 });
  return new Response(key, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
