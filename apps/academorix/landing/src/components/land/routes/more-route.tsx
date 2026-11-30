/**
 * `/more` (ACA-2360): the More page, where each phone footer group's "All <group>" link lands
 * (`/more#product`). It lists every footer link in the phone footer's four groups; its words come
 * from the navigation (`phoneFooter.page`, translated with the rest of the navigation).
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isLocale } from "@/src/functions/i18n/locale.function";
import { getNavigation, getSiteSettings } from "@/src/constants/marketing/content";
import { pathMetadata } from "@/src/functions/marketing/seo.function";

import { MorePage } from "../shell/more-page";

type Params = { params: Promise<{ locale: string }> };

/** The More page's address (the phone footer's "All <group>" links point here). */
export const MORE_PATH = "/more";

export function moreRoute() {
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const nav = await getNavigation(locale);
      if (!nav.phoneFooter) return {};
      return pathMetadata(MORE_PATH, nav.phoneFooter.page, { locale });
    },

    async Page({ params }: Params) {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const [nav, settings] = await Promise.all([getNavigation(locale), getSiteSettings(locale)]);
      if (!nav.phoneFooter) notFound();
      return <MorePage more={nav.phoneFooter} settings={settings} />;
    },
  };
}
