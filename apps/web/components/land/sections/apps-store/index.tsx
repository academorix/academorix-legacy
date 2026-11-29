/**
 * Section components of the Apps store (ACA-2603): section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map through `../areas.ts`. The store's route
 * (`app/[locale]/(apps-store)/store/page.tsx`) draws the same component directly.
 */
import type { AppsStoreHomeSection, LandAppsStoreSection } from "@/lib/marketing/content";

import type { SectionProps, SectionRenderers } from "../types";
import { AppsStoreHome } from "./home";

function AppsStoreHomeBlock({ section, site }: SectionProps<AppsStoreHomeSection>) {
  return <AppsStoreHome locale={site.locale} section={section} />;
}

export const SECTIONS: SectionRenderers<LandAppsStoreSection> = {
  appsStoreHome: AppsStoreHomeBlock,
};
