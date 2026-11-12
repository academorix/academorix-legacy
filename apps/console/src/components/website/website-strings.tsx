import { I18nOverrides } from "@academorix/i18n/react";
import en from "virtual:catalog-part/website/en";
import { use, useMemo, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

/*
 * The Website editor's strings (`console.website.*`) are not in the catalogue the first page
 * loads: the console build moves them into a part per language (`CATALOG_PARTS`,
 * build/catalog-prune.ts; bundle budget, row 3.8). English travels with the editor's chunk; Arabic
 * and Russian load when the editor opens in that language (the route's Suspense shows meanwhile).
 * Every string the editor reads is under this provider; English fills any key a language lacks,
 * as the main catalogue does.
 */

type Catalog = Record<string, string>;

const LOADERS: Record<string, () => Promise<{ default: Catalog }>> = {
  ar: () => import("virtual:catalog-part/website/ar"),
  ru: () => import("virtual:catalog-part/website/ru"),
};

const loaded = new Map<string, Promise<Catalog>>();

/** One request per language; offline or a chunk gone, the English strings stand in. */
function part(catalog: string): Promise<Catalog> {
  let p = loaded.get(catalog);
  if (!p) {
    const load = LOADERS[catalog];
    p = load
      ? load().then(
          (m) => m.default,
          () => ({}),
        )
      : Promise.resolve({});
    loaded.set(catalog, p);
  }
  return p;
}

export function WebsiteStrings({ children }: { children: ReactNode }) {
  const code = useI18n().definition.catalog;
  const own = code === "en" ? null : use(part(code));
  const overrides = useMemo(() => (own ? { ...en, ...own } : en), [own]);
  return <I18nOverrides overrides={overrides}>{children}</I18nOverrides>;
}
