import { hasGlyph, type GlyphProduct, type StrokeMark } from "./product-glyphs.ts";
import { isProduct, PRODUCT_STAGES } from "./product-stages.ts";

/**
 * Where each product sits in the Help Centre's navigation (Help canvas v3, CTO 29 Nov 2026): the
 * Fumadocs notebook layout's tab row (`tabMode: "navbar"`, one tab per root folder), the More menu
 * (a nav `menu` link whose items are drawn as product tiles) and Developers last, after a divider.
 * Plain TypeScript a Node test can run as it is.
 *
 * A product shows only when it has pages (a root folder under content/docs): Sites, Venue and the
 * rest wait in these lists until their first page lands, and Planner is in neither list (it stays out
 * of More until it has pages, brand-check rule 29 Nov).
 */

/** The tab row, in order (the boards: Start here, Academorix, App, Pay, Shop, Sites, Studio). */
export const TAB_BAR = ["start", "academorix", "app", "pay", "shop", "sites", "studio"] as const;

/** The More menu's tiles, in order (the More grid board). */
export const MORE = [
  "desk",
  "care",
  "venue",
  "competitions",
  "community",
  "showcase",
  "workforce",
  "vision",
  "oversight",
] as const;

export type TabProduct = (typeof TAB_BAR)[number];
export type MoreProduct = (typeof MORE)[number];

/** Where a product goes: a tab, a More tile, the Developers tab, or nowhere yet. */
export type NavPlace = "tab" | "more" | "developers" | "none";

export function navPlace(product: string): NavPlace {
  if ((TAB_BAR as readonly string[]).includes(product)) return "tab";
  if ((MORE as readonly string[]).includes(product)) return "more";
  if (product === "developers") return "developers";
  return "none";
}

export function isMoreProduct(product: string | undefined): product is MoreProduct {
  return (MORE as readonly string[]).includes(product ?? "");
}

/** The products the navigation shows, given the root folders that hold pages. */
export function visibleProducts(withPages: readonly string[]): {
  tabs: TabProduct[];
  more: MoreProduct[];
  developers: boolean;
} {
  const has = new Set(withPages);
  return {
    tabs: TAB_BAR.filter((p) => has.has(p)),
    more: MORE.filter((p) => has.has(p)),
    developers: has.has("developers"),
  };
}

/** The first URL segment after the language (`/en/care/…` → `care`). */
export function productOfPath(pathname: string): string | undefined {
  const parts = pathname.split("/").filter(Boolean);
  const first = parts[0];
  const rest = first === "en" || first === "ar" || first === "ru" ? parts.slice(1) : parts;
  return rest[0];
}

/**
 * How a product's mark is drawn: a product glyph (lib/product-glyphs.ts), a brand pictogram, or one
 * of the boards' line marks.
 */
export type ProductMark =
  | { kind: "glyph"; name: GlyphProduct }
  | { kind: "pictogram"; name: "ui-home" | "symbol" }
  | { kind: "stroke"; name: StrokeMark };

export function productMark(product: string): ProductMark {
  if (product === "start") return { kind: "pictogram", name: "ui-home" };
  if (product === "academorix") return { kind: "pictogram", name: "symbol" };
  if (product === "app") return { kind: "stroke", name: "app" };
  if (product === "developers") return { kind: "stroke", name: "developers" };
  if (hasGlyph(product)) return { kind: "glyph", name: product };
  return { kind: "stroke", name: "more" };
}

/**
 * A product's badge in the More grid and on its tab, from its stage (lib/products.ts). A Coming
 * product never shows (it has no pages), so there is no "Coming" badge.
 */
export type ProductBadge = "live" | "beta" | "invitation";

export function productBadge(product: string): ProductBadge | null {
  if (!isProduct(product)) return null;
  const stage = PRODUCT_STAGES[product];
  return stage === "coming" ? null : stage;
}
