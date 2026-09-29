/**
 * BUILD-TIME FALLBACK SNAPSHOT — not the source of the landing's content.
 *
 * Sanity (project 8h1qe8ww, dataset production) is where every word of the landing is
 * authored. This snapshot exists for two jobs only:
 *
 * 1. the loader (`./index.ts`) serves it when Sanity is unreachable, disabled
 *    (`SANITY_DISABLED=1`) or has no document of a type yet — so the site still builds offline.
 *    In production that path logs a warning (`[content] fallback`);
 * 2. `apps/studio/scripts/seed.ts` turns it into `seed/landing.ndjson` for a first import.
 *
 * Nothing outside `lib/marketing/content/` may import it (or `./docs/*`): components get content
 * through `getPage` / `getAll` / `getNavigation` / `getSiteSettings` only. `scripts/content-boundary.test.mjs`
 * enforces that. Editing text here does NOT change the live site — edit it in the Studio.
 */
import { AI_PAGES } from "./docs/ai";
import { LEGAL } from "./docs/legal";
import { CORE_PAGES, SOLUTIONS_INDEX } from "./docs/pages";
import { PRICING_PAGES } from "./docs/pricing";
import { PRODUCT_PAGES } from "./docs/product";
import { RESOURCES } from "./docs/resources";
import { SAFETY_PAGES } from "./docs/safety";
import { SOLUTIONS } from "./docs/solutions";
import { SITE_SETTINGS } from "./docs/site";
import { SPORT_DOCS } from "./docs/sports";
import { NAVIGATION } from "./navigation";
import type { DocType, DocTypeMap, NavigationDoc, SiteSettingsDoc } from "./schema";

export const LOCAL_DOCS: { [K in DocType]: readonly DocTypeMap[K][] } = {
  page: [
    ...CORE_PAGES,
    ...PRODUCT_PAGES,
    ...SAFETY_PAGES,
    ...AI_PAGES,
    ...PRICING_PAGES,
    SOLUTIONS_INDEX,
  ],
  sport: SPORT_DOCS,
  solution: SOLUTIONS,
  resource: RESOURCES,
  legal: LEGAL,
};

export const LOCAL_NAVIGATION: NavigationDoc = NAVIGATION;

export const LOCAL_SITE_SETTINGS: SiteSettingsDoc = SITE_SETTINGS;
