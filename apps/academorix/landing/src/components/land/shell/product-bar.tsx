import type { NavigationDoc, SiteSettingsDoc } from "@/src/constants/marketing/content";

import { ProductBarClient } from "./product-bar-client";

/**
 * The product bar under the header (PAGE-TYPES section 3; board LandProductBar), rendered by the
 * land shell for every page the navigation document lists in `productBar` (generated from the
 * design kit's pages.json into `src/functions/marketing/product-bar.function.ts`). The page is looked up by its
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
