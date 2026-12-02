import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AppsStoreHome } from "@/src/components/land/sections/apps-store/home";
import { storeOpen, storeOrigin, storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type AppsStoreHomeSection,
  type PageDoc,
} from "@/src/constants/marketing/content";
import { docMetadata } from "@/src/functions/marketing/seo.function";

/**
 * The Apps store home (ACA-2603). The route group `(apps-store)` holds the store's pages under
 * `/<locale>/store`; on the store host (apps.academorix.com, apps-staging.academorix.com) every
 * address is rewritten here (`src/functions/apps-store/hosts.function.mjs`, next.config.mjs), so the store's own
 * addresses carry no `/store`. Public and read only: no session, no tenant, nothing written.
 *
 * Production answers 404 until the owner opens the store (`APPS_STORE_IN_PRODUCTION`); the page
 * document is kept out of search (`noIndex`) until then.
 */
type Params = { params: Promise<{ locale: string }> };

async function load(
  raw: string,
): Promise<{ locale: Locale; doc: PageDoc; section: AppsStoreHomeSection }> {
  if (!isLocale(raw) || !storeOpen(process.env.NEXT_PUBLIC_APP_ENV)) notFound();
  const doc = await getPage("page", "apps-store", raw);
  const section = doc?.sections.find((s): s is AppsStoreHomeSection => s._type === "appsStoreHome");
  if (!doc || !section) notFound();
  return { locale: raw, doc, section };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale: raw } = await params;
  const { locale, doc } = await load(raw);
  const base = await docMetadata(doc, { locale });
  const origin = storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL);
  if (!origin) return base;
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  // The store's own address, never the landing's `/store` (which redirects to it).
  return { ...base, alternates: { canonical: storeUrl("/", prefix, origin) } };
}

export default async function AppsStorePage({ params }: Params) {
  const { locale: raw } = await params;
  const { locale, section } = await load(raw);
  return <AppsStoreHome locale={locale} section={section} />;
}
