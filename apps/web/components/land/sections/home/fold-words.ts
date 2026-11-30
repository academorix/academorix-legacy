import type { SiteContext } from "../types";

/**
 * The phone fold's words (ACA-2364: picture first, one short line and a More tap), for
 * `PhoneFold`'s `more` / `less`. A settings document from before the fold reads the product bar's
 * "More" and "Close".
 */
export const foldWords = (site: SiteContext) => ({
  more: site.settings.land.fold?.more ?? site.settings.land.pbar.more,
  less: site.settings.land.fold?.less ?? site.settings.land.pbar.close,
});
