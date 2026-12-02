import { APP_STORE_CATEGORIES, appStoreCategoryBySlug } from "@academorix/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AppsStoreCategory } from "@/src/components/land/sections/apps-store/category";
import { storeOpen, storeOrigin, storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type AppsStoreCategoryWords,
  type AppsStoreHomeSection,
  type PageDoc,
} from "@/src/constants/marketing/content";
import { pathMetadata } from "@/src/functions/marketing/seo.function";

/**
 * A category page of the Apps store (ACA-2604): `/category/<slug>` on the store host
 * (apps.academorix.com, rewritten here by `src/functions/apps-store/hosts.function.mjs`), `/store/category/<slug>`
 * elsewhere. The slug is the shared list's (`APP_STORE_CATEGORIES` in `@academorix/domain`); any
 * other answers 404. The words are the store's page document (`appsStoreHome`: the store's words and
 * this category's), so the store has one document. Public and read only: no session, no tenant,
 * nothing written.
 *
 * Production answers 404 until the owner opens the store (`APPS_STORE_IN_PRODUCTION`), and the page
 * is kept out of search with the store's document (`noIndex`) until then.
 */
type Params = { params: Promise<{ locale: string; slug: string }> };

export function generateStaticParams() {
  return APP_STORE_CATEGORIES.map((c) => ({ slug: c.slug }));
}

async function load(
  raw: string,
  slug: string,
): Promise<{
  locale: Locale;
  doc: PageDoc;
  section: AppsStoreHomeSection;
  words: AppsStoreCategoryWords;
}> {
  if (!isLocale(raw) || !storeOpen(process.env.NEXT_PUBLIC_APP_ENV)) notFound();
  const category = appStoreCategoryBySlug(slug);
  if (!category) notFound();
  const doc = await getPage("page", "apps-store", raw);
  const section = doc?.sections.find((s): s is AppsStoreHomeSection => s._type === "appsStoreHome");
  const words = section?.categories.items.find((c) => c.category === category.id);
  if (!doc || !section || !words) notFound();
  return { locale: raw, doc, section, words };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const { locale, doc, words } = await load(raw, slug);
  const path = `/category/${slug}`;
  const base = pathMetadata(
    `${doc.path}${path}`,
    { ...doc.seo, title: words.name, description: words.lede },
    { locale, doc },
  );
  const origin = storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL);
  if (!origin) return base;
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  // The store's own address, never the landing's `/store/category/…` (which redirects to it).
  return { ...base, alternates: { canonical: storeUrl(path, prefix, origin) } };
}

export default async function AppsStoreCategoryPage({ params }: Params) {
  const { locale: raw, slug } = await params;
  const { locale, section, words } = await load(raw, slug);
  return <AppsStoreCategory locale={locale} section={section} words={words} />;
}
