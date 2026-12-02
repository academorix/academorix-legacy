import { createPartLoader, PartStrings } from "@academorix/web-ui/parts";
import en from "virtual:catalog-part/website/en";
import type { ReactNode } from "react";

/*
 * The Website editor's strings (`console.website.*`) are not in the catalogue the first page
 * loads: the console build moves them into a part per language (`CATALOG_PARTS`,
 * src/build/catalog-parts.plugin.ts; bundle budget, row 3.8). English travels with the editor's chunk; Arabic
 * and Russian load when the editor opens in that language, or when the language changes while it
 * is open. The loader (held behind the route's Suspense until the part is in, an error with Retry when it
 * fails to load, English filling any key a language lacks) is the shared one, `@academorix/web-ui/parts`
 * (ACA-2653 R1: the Venue views use it too).
 */
const load = createPartLoader("website", {
  ar: () => import("virtual:catalog-part/website/ar"),
  ru: () => import("virtual:catalog-part/website/ru"),
});

export function WebsiteStrings({ children }: { children: ReactNode }) {
  return (
    <PartStrings en={en} load={load}>
      {children}
    </PartStrings>
  );
}
