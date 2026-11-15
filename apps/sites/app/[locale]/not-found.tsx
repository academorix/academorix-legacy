import { NotFoundView } from "@/components/not-found";
import { AcademyNotFound } from "@/components/site/not-found";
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
  // A page the site still explains (a programme taken off the website): its own body, still a 404.
  const gone = requestState().gone;
  if (gone) return gone;
  const locale = requestState().locale ?? found.site.defaultLocale;
  // A redesigned academy keeps its own frame on a miss; a classic one the classic view, as before.
  if (found.v2) return <AcademyNotFound found={{ ...found, v2: found.v2 }} locale={locale} />;
  return <NotFoundView found={found} locale={locale} />;
}
