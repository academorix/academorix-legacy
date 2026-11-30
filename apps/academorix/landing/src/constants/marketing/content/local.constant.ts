/**
 * LOCAL SNAPSHOT — not the source of the landing's content.
 *
 * Sanity (project 8h1qe8ww, dataset production) is where every word of the landing is
 * authored, except the legal pages. This snapshot exists for three jobs only:
 *
 * 1. the loader (`./index.ts`) serves it only when Sanity is switched off (`SANITY_DISABLED=1`:
 *    tests and offline builds). A deployed site never falls back to it, except:
 * 2. the legal documents and the /legal index are ALWAYS served from here, on every deployment and
 *    in every language (`./legal-pin.constant.ts`): legal text is versioned in the repo (`apps/academorix/docs/src/internal/policies/legal/v1.0.1`),
 *    so editing `legal` text in the Studio changes nothing on the site;
 * 3. `apps/academorix/cms/scripts/seed.ts` turns it into `seed/landing.ndjson` for a first import.
 *
 * Nothing outside `lib/marketing/content/` may import it (or `./docs/*`): components get content
 * through `getPage` / `getAll` / `getNavigation` / `getSiteSettings` only. `scripts/__tests__/content-boundary.test.mjs`
 * enforces that. Editing text here does NOT change the live site — edit it in the Studio — except
 * the legal pages, which change only here (through a new `apps/academorix/docs/src/internal/policies/legal/vX`).
 */
import { LEGAL, legalTrustPage } from "./docs/legal.constant";
import { CORE_PAGES, SOLUTIONS_INDEX } from "./docs/pages.constant";
import { RESOURCES } from "./docs/resources.constant";
import { SITE_SETTINGS } from "./docs/site.constant";
import { LAND_DOCS } from "./docs/land";
import { SPORT_DOCS } from "./docs/sports.constant";
import { NAVIGATION } from "./navigation.constant";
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

/**
 * The pages with the v2.2 Trust Center in place of the designed /trust page, only while the
 * server-side setting `legal.version` is "2.2" (`./legal-version.constant.ts`); unchanged on v1.0.
 */
function withLegalTrust(pages: DocTypeMap["page"][]): DocTypeMap["page"][] {
  const trust = legalTrustPage();
  return trust ? pages.map((p) => (p.slug === trust.slug ? trust : p)) : pages;
}

export const LOCAL_DOCS: { [K in DocType]: readonly DocTypeMap[K][] } = {
  page: withLegalTrust(withLand("page", [...CORE_PAGES, SOLUTIONS_INDEX])),
  sport: withLand("sport", SPORT_DOCS),
  // every earlier role and organisation document was replaced by `docs/land/roles.constant.ts`
  solution: withLand("solution", []),
  resource: withLand("resource", RESOURCES),
  legal: withLand("legal", LEGAL),
};

export const LOCAL_NAVIGATION: NavigationDoc = NAVIGATION;

export const LOCAL_SITE_SETTINGS: SiteSettingsDoc = SITE_SETTINGS;
