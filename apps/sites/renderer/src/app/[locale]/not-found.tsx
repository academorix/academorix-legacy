import { NotFoundView } from "@/src/components/not-found/not-found";
import { AcademyNotFound } from "@/src/components/site/not-found";
import { requestState } from "@/src/functions/request-state.function";
import { currentSite } from "@/src/functions/site.function";

/**
 * An unknown path on a known academy site (`notFound()` in the page): still a 404, and Next
 * marks it `noindex`. Next draws this boundary in the browser; the deployed Worker replaces the
 * empty document with the same view rendered on the server (`NOT_FOUND_VIEW_PATH`).
 * (A host with no published site, unknown or unpublished, draws nothing here: the Worker answers it
 * with the neutral Academorix page, src/functions/no-site.function.ts.)
 */
export default async function SiteNotFound() {
  const found = await currentSite();
  if (!found) return null;
  const locale = requestState().locale ?? found.site.defaultLocale;
  // A redesigned academy keeps its own frame on a miss; a classic one the classic view, as before.
  if (found.v2)
    return <AcademyNotFound found={{ ...found, v2: found.v2 }} locale={locale} now={new Date()} />;
  return <NotFoundView found={found} locale={locale} />;
}
