/**
 * LOCAL SNAPSHOT — not the source of the landing's content.
 *
 * Sanity (project 8h1qe8ww, dataset production) is where every word of the landing is
 * authored. This snapshot exists for two jobs only:
 *
 * 1. the loader (`./index.ts`) serves it only when Sanity is switched off (`SANITY_DISABLED=1`:
 *    tests and offline builds). A deployed site never falls back to it;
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
import { LAND_DOCS } from "./docs/land";
import { SPORT_DOCS } from "./docs/sports";
import { NAVIGATION } from "./navigation";
import type { DocType, DocTypeMap, NavigationDoc, SiteSettingsDoc } from "./schema";

/**
 * The earlier documents of a type with the 2026-11 redesign's documents merged over them: a
 * redesign document replaces the earlier one with the same slug (in its place), a new one is added
 * at the end.
 */
function withLand<K extends DocType>(type: K, base: readonly DocTypeMap[K][]): DocTypeMap[K][] {
  const land = LAND_DOCS.filter((d): d is DocTypeMap[K] => d._type === type);
  const bySlug = new Map(land.map((d) => [d.slug, d]));
  const baseSlugs = new Set(base.map((d) => d.slug));
  return [
    ...base.map((d) => bySlug.get(d.slug) ?? d),
    ...land.filter((d) => !baseSlugs.has(d.slug)),
  ];
}

export const LOCAL_DOCS: { [K in DocType]: readonly DocTypeMap[K][] } = {
  page: withLand("page", [
    ...CORE_PAGES,
    ...PRODUCT_PAGES,
    ...SAFETY_PAGES,
    ...AI_PAGES,
    ...PRICING_PAGES,
    SOLUTIONS_INDEX,
  ]),
  sport: withLand("sport", SPORT_DOCS),
  solution: withLand("solution", SOLUTIONS),
  resource: withLand("resource", RESOURCES),
  legal: withLand("legal", LEGAL),
};

export const LOCAL_NAVIGATION: NavigationDoc = NAVIGATION;

export const LOCAL_SITE_SETTINGS: SiteSettingsDoc = SITE_SETTINGS;
