import { stripLocale, type Locale } from "@/lib/i18n/locale";
import { getNavigation, getSiteSettings } from "@/lib/marketing/content";
import type { NavigationDoc, SiteSettingsDoc } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { prevNextOf } from "@/lib/marketing/product-bar";

import { PrevNext } from "../kit/prev-next";
import { offerValuesNow } from "../sections/founding/offer";
import { ProductBarClient } from "./product-bar-client";

/**
 * The product bar under the header (PAGE-TYPES section 3; board LandProductBar), rendered by the
 * land shell for every page the navigation document lists in `productBar` (generated from the
 * design kit's pages.json into `lib/marketing/product-bar.ts`). The page is looked up by its
 * address; a page without an entry gets no bar. The words are the navigation document's (already
 * in the page's language) and the site copy's `land.pbar`.
 */
export function ProductBar({ nav, settings }: { nav: NavigationDoc; settings: SiteSettingsDoc }) {
  if (!nav.productBar?.length) return null;
  return (
    <ProductBarClient
      bars={nav.productBar}
      copy={{ pbar: settings.land.pbar, coming: settings.land.status.coming }}
    />
  );
}

/**
 * The previous / next sibling cards for the page at `path` (with or without its locale prefix),
 * from the product bar's data, in `locale`. For page sections: place it last before the closing
 * band. Renders nothing for a page without a sibling group.
 */
export async function PrevNextFor({
  path,
  locale,
  id,
}: {
  path: string;
  locale: Locale;
  /** Anchor of the section (default `keep-exploring`). */
  id?: string;
}) {
  const [nav, settings] = await Promise.all([getNavigation(locale), getSiteSettings(locale)]);
  const bars = nav.productBar ?? [];
  // The document's hrefs carry the locale prefix; accept a bare path too.
  const own =
    prevNextOf(bars, path) ??
    prevNextOf(bars, bars.find((b) => stripLocale(b.href) === stripLocale(path))?.href ?? path);
  if (!own) return null;
  const copy = settings.land.next;
  // The founding offer's line carries tokens (plan, price, months, places): filled from the price
  // book, never typed.
  const values = await offerValuesNow(locale);
  const line = <T extends { brief?: string }>(card: T): T =>
    card.brief?.includes("{") ? { ...card, brief: fill(card.brief, values) } : card;
  return (
    <PrevNext
      all={{ name: own.all.name, href: own.all.href }}
      heading={fill(copy.heading, { group: own.group })}
      id={id}
      next={line(own.next)}
      nextLabel={copy.next}
      prev={line(own.prev)}
      previousLabel={copy.previous}
    />
  );
}
