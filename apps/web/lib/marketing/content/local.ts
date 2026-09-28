/**
 * The typed content authored in this repo. It is the seed for the Sanity dataset
 * (`apps/studio/scripts/seed.ts`) and the loader's fallback whenever Sanity has no content
 * of a type yet or cannot be reached — so the site always renders and builds offline.
 */
import { AI_PAGES } from "./docs/ai";
import { LEGAL } from "./docs/legal";
import { CORE_PAGES } from "./docs/pages";
import { PRICING_PAGES } from "./docs/pricing";
import { PRODUCT_PAGES } from "./docs/product";
import { RESOURCES } from "./docs/resources";
import { SAFETY_PAGES } from "./docs/safety";
import { SOLUTIONS } from "./docs/solutions";
import { SPORT_DOCS } from "./docs/sports";
import { NAVIGATION } from "./navigation";
import type { DocType, DocTypeMap, NavigationDoc, SiteSettingsDoc } from "./schema";

export const LOCAL_DOCS: { [K in DocType]: readonly DocTypeMap[K][] } = {
  page: [...CORE_PAGES, ...PRODUCT_PAGES, ...SAFETY_PAGES, ...AI_PAGES, ...PRICING_PAGES],
  sport: SPORT_DOCS,
  solution: SOLUTIONS,
  resource: RESOURCES,
  legal: LEGAL,
};

export const LOCAL_NAVIGATION: NavigationDoc = NAVIGATION;

export const LOCAL_SITE_SETTINGS: SiteSettingsDoc = {
  _type: "siteSettings",
  _id: "siteSettings",
  siteName: "Academorix",
  description:
    "Schedules, squads, attendance, progress and payments for every sport — one platform for academy owners, coaches, families and athletes.",
};
