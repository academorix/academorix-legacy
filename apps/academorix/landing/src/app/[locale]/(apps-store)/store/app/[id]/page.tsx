import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AppsStoreApp } from "@/src/components/land/sections/apps-store/app-page";
import { storeAppName } from "@/src/functions/apps-store/app-page.function";
import { storeOpen, storeOrigin, storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type AppsStoreAppWords,
  type AppsStoreHomeSection,
  type PageDoc,
} from "@/src/constants/marketing/content";
import { pathMetadata } from "@/src/functions/marketing/seo.function";

/**
 * An app page of the Apps store (ACA-2605): `/app/<id>` on the store host (apps.academorix.com,
 * rewritten here by `src/functions/apps-store/hosts.function.mjs`), `/store/app/<id>` elsewhere. The id is the
 * catalogue's; an app has a page only when the store's page document carries its words
 * (`appPage.items`), and the page answers 404 for any other id and for an app the store does not
 * list (`storeAppPage`). Public and read only: no session, no tenant, nothing written.
 *
 * Production answers 404 until the owner opens the store (`APPS_STORE_IN_PRODUCTION`), and the page
 * is kept out of search with the store's document (`noIndex`) until then.
 */
type Params = { params: Promise<{ locale: string; id: string }> };

async function load(
  raw: string,
  id: string,
): Promise<{
  locale: Locale;
  doc: PageDoc;
  section: AppsStoreHomeSection;
  words: AppsStoreAppWords;
  name: string;
}> {
  if (!isLocale(raw) || !storeOpen(process.env.NEXT_PUBLIC_APP_ENV)) notFound();
  const appName = storeAppName(id, raw);
  if (appName === null) notFound();
  const doc = await getPage("page", "apps-store", raw);
  const section = doc?.sections.find((s): s is AppsStoreHomeSection => s._type === "appsStoreHome");
  const words = section?.appPage.items.find((i) => i.app === id);
  if (!doc || !section || !words) notFound();
  const name = section.addOnNames.find((n) => n.addOn === id)?.name ?? appName;
  return { locale: raw, doc, section, words, name };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale: raw, id } = await params;
  const { locale, doc, words, name } = await load(raw, id);
  const path = `/app/${id}`;
  const base = pathMetadata(
    `${doc.path}${path}`,
    { ...doc.seo, title: name, description: words.lede },
    { locale, doc },
  );
  const origin = storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL);
  if (!origin) return base;
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  // The store's own address, never the landing's `/store/app/…` (which redirects to it).
  return { ...base, alternates: { canonical: storeUrl(path, prefix, origin) } };
}

export default async function AppsStoreAppPage({ params }: Params) {
  const { locale: raw, id } = await params;
  const { locale, section, words } = await load(raw, id);
  return <AppsStoreApp locale={locale} section={section} words={words} />;
}
