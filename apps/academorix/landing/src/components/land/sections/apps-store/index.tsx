/**
 * Section components of the Apps store (ACA-2603) and the landing's Apps page (ACA-2608): section
 * `_type` → component. The registry (`../registry.tsx`) spreads this map through `../areas.ts`. The
 * store's route (`app/[locale]/(apps-store)/store/page.tsx`) draws the store home directly; the Apps
 * page (`/product/apps`) is a landing page whose document holds one `appsLanding` section.
 */
import type {
  AppsLandingSection,
  AppsStoreHomeSection,
  LandAppsStoreSection,
} from "@/src/constants/marketing/content";

import type { SectionProps, SectionRenderers } from "../types";
import { AppsStoreHome } from "./home";
import { AppsLanding } from "./landing";

function AppsStoreHomeBlock({ section, site }: SectionProps<AppsStoreHomeSection>) {
  return <AppsStoreHome locale={site.locale} section={section} />;
}

function AppsLandingBlock({ section, site }: SectionProps<AppsLandingSection>) {
  return <AppsLanding locale={site.locale} section={section} />;
}

export const SECTIONS: SectionRenderers<LandAppsStoreSection> = {
  appsStoreHome: AppsStoreHomeBlock,
  appsLanding: AppsLandingBlock,
};
