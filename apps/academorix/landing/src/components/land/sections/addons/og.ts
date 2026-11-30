/**
 * The add-on pages (`/pricing/add-ons/[slug]`) without their renderer: which documents are served
 * and their `opengraph-image` exports. The page route (`./route.tsx`) builds on it; the share image
 * imports this file only, never the page renderer (a Worker size rule: an Open Graph route that
 * pulls in `DocPage` gets its own copy of the content snapshot, ACA-2031).
 */
import { PRERENDERED_LOCALES, copyLocale, type Locale } from "@/src/functions/i18n/locale.function";
import { getAll, getPage } from "@/src/constants/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/src/functions/marketing/og";

/** Slug of the `page` document of `/pricing/add-ons/<slug>`: `add-on-<slug>`. */
export const ADDON_PREFIX = "add-on-";
/** Where the add-on pages live. */
export const ADDON_BASE = "/pricing/add-ons";

/** The add-on pages that have a document, for a locale. */
export async function addOnSlugs(locale: Locale): Promise<string[]> {
  return (await getAll("page", locale))
    .filter(
      (d) =>
        d.slug.startsWith(ADDON_PREFIX) &&
        d.path === `${ADDON_BASE}/${d.slug.slice(ADDON_PREFIX.length)}`,
    )
    .map((d) => d.slug.slice(ADDON_PREFIX.length));
}

/** `opengraph-image` exports for the add-on pages. */
export const addOnOg = {
  alt: "Academorix",
  size: OG_SIZE,
  contentType: OG_CONTENT_TYPE,
  async generateStaticParams() {
    const out: { locale: string; slug: string }[] = [];
    for (const locale of PRERENDERED_LOCALES)
      for (const slug of await addOnSlugs(locale)) out.push({ locale, slug });
    return out;
  },
  async Image({ params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale, slug } = await params;
    const l = copyLocale(locale);
    return renderDocOg(await getPage("page", `${ADDON_PREFIX}${slug}`, l), l);
  },
};
