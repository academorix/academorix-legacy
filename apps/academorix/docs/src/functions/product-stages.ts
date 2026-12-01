// The products' stages alone, without the generated facts (lib/products.ts re-exports them), so the
// navigation's client parts (components/help-header.tsx, components/more-menu.tsx) ship no facts file.

/**
 * Where a product stands, by owner decision; flags.ts knows modules, not products.
 *
 * - `live`: on for academies now. A page's own module can still make it "Off until your academy
 *   asks" (a module that is off by default in production, `pilot: false`: an Academorix operator
 *   turns it on per academy).
 * - `beta`: public pages with a Beta badge (decision 4).
 * - `invitation`: Beta by invitation; its pages carry `noindex` (decision 4: Oversight).
 * - `coming`: not built. No how-to pages: only its `overview` section may hold a page; it never
 *   shows in the navigation or as a badge until it has pages (brand check 29 Nov 2026).
 */
export type ProductStage = "live" | "beta" | "invitation" | "coming";

export const PRODUCT_STAGES = {
  start: "live",
  academorix: "live",
  app: "live",
  desk: "live",
  care: "live",
  pay: "live",
  shop: "live",
  sites: "live",
  venue: "live",
  studio: "beta",
  competitions: "beta",
  community: "beta",
  showcase: "beta",
  workforce: "beta",
  vision: "beta",
  oversight: "invitation",
  planner: "coming",
  // The Developers tab (CTO ruling 29 Nov 2026, ACA-2680 item 4): public pages with a Beta badge;
  // anything academies can't use today says "by invitation" on the page.
  developers: "beta",
} as const satisfies Record<string, ProductStage>;

export type Product = keyof typeof PRODUCT_STAGES;

export const PRODUCTS: readonly string[] = Object.keys(PRODUCT_STAGES);

export function isProduct(value: string): value is Product {
  return Object.hasOwn(PRODUCT_STAGES, value);
}
