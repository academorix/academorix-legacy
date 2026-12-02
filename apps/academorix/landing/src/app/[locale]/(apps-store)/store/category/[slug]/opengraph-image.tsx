import { APP_STORE_CATEGORIES, appStoreCategoryBySlug } from "@academorix/domain";

import { APPS_STORE_HOSTS } from "@/src/functions/apps-store/hosts.function.mjs";
import { PRERENDERED_LOCALES, copyLocale } from "@/src/functions/i18n/locale.function";
import { getPage, type AppsStoreHomeSection } from "@/src/constants/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg, renderOgCard } from "@/src/functions/marketing/og";

/**
 * A store category's share card (ACA-2604): the category's name and lede on the site's card, the
 * store's name as the eyebrow, the store's address under the wordmark. Every word is the store's
 * page document.
 */
export const alt = "Academorix";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export function generateStaticParams() {
  return PRERENDERED_LOCALES.flatMap((locale) =>
    APP_STORE_CATEGORIES.map((c) => ({ locale, slug: c.slug })),
  );
}

export default async function Image({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const l = copyLocale(locale);
  const doc = await getPage("page", "apps-store", l);
  const category = appStoreCategoryBySlug(slug);
  const section = doc?.sections.find((s): s is AppsStoreHomeSection => s._type === "appsStoreHome");
  const words = section?.categories.items.find((c) => c.category === category?.id);
  if (!doc || !category || !words) return renderDocOg(doc ?? null, l);
  return renderOgCard({
    locale: l,
    eyebrow: doc.seo.title,
    title: words.name,
    subtitle: words.lede,
    footnote: `${APPS_STORE_HOSTS.production}/category/${category.slug}`,
  });
}
