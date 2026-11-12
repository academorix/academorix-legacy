import { NotFoundView } from "@/components/not-found";
import { V2NotFound } from "@/components/v2/not-found";
import { requestState } from "@/lib/request-state";
import { currentSite } from "@/lib/site";

/**
 * An unknown path on a known academy site (`notFound()` in the page): still a 404, and Next
 * marks it `noindex`. Next draws this boundary in the browser; the deployed Worker replaces the
 * empty document with the same view rendered on the server (`NOT_FOUND_VIEW_PATH`).
 * (An unknown host has no layout and no academy: it keeps Next's bare 404.)
 */
export default async function SiteNotFound() {
  const found = await currentSite();
  if (!found) return null;
  const locale = requestState().locale ?? found.site.defaultLocale;
  // A redesigned academy keeps its own frame on a miss; a classic one the classic view, as before.
  if (found.v2) return <V2NotFound found={{ ...found, v2: found.v2 }} locale={locale} />;
  return <NotFoundView found={found} locale={locale} />;
}
