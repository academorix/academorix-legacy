/**
 * The product tour areas (`/product/<area>`): which `page` documents are served there. Data only,
 * no rendering: the page route (`src/components/land/page-route.tsx`, `productRoute`) and its share
 * image (`src/app/[locale]/product/[slug]/opengraph-image.tsx`) both read it, and the share image must
 * not import the page renderer (a Worker size rule: an Open Graph route that pulls in `DocPage`
 * gets its own copy of the content snapshot, ACA-2031).
 */
import type { Locale } from "@/src/functions/i18n/locale.function";

import { getAll } from "@/src/constants/marketing/content";

/** Slug of the `page` document served at `/product/<area>`: `product-<area>`. */
export const PRODUCT_PREFIX = "product-";

/** The product tour areas that have a page document (`/product/<area>`), for a locale. */
export async function productAreas(locale: Locale): Promise<string[]> {
  return (await getAll("page", locale))
    .filter(
      (d) =>
        d.slug.startsWith(PRODUCT_PREFIX) &&
        d.path === `/product/${d.slug.slice(PRODUCT_PREFIX.length)}`,
    )
    .map((d) => d.slug.slice(PRODUCT_PREFIX.length));
}
