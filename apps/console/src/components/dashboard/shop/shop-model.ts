import type { Product } from "@academorix/domain";

/*
 * The shop's pure rules (no React): what the catalogue says about itself, and the kit window,
 * the part of the catalogue a family can buy and return. Everything is read from the server's
 * products; nothing here invents a stock level, a collection or a photo.
 */

export type ShopProduct = Pick<
  Product,
  | "id"
  | "kind"
  | "name"
  | "description"
  | "price"
  | "returnWindowDays"
  | "variants"
  | "sessions"
  | "active"
>;

export interface ShopSummary {
  total: number;
  onSale: number;
  hidden: number;
  kit: number;
}

export function shopSummary(products: readonly ShopProduct[]): ShopSummary {
  const onSale = products.filter((p) => p.active).length;
  return {
    total: products.length,
    onSale,
    hidden: products.length - onSale,
    kit: products.filter((p) => p.kind === "kit").length,
  };
}

/** What a family sees under "kit": active kit products, by name. */
export function kitWindow(products: readonly ShopProduct[]): readonly ShopProduct[] {
  return products
    .filter((p) => p.kind === "kit" && p.active)
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** Kit that is hidden from families, so the desk can see what is held back. */
export function kitHeldBack(products: readonly ShopProduct[]): readonly ShopProduct[] {
  return products
    .filter((p) => p.kind === "kit" && !p.active)
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export type ReturnWindow = { kind: "none" } | { kind: "days"; days: number };

export function returnWindow(p: Pick<ShopProduct, "returnWindowDays">): ReturnWindow {
  return p.returnWindowDays !== null && p.returnWindowDays > 0
    ? { kind: "days", days: p.returnWindowDays }
    : { kind: "none" };
}

/** Sizes as a family picks them: trimmed, no blanks, no repeats, original order. */
export function sizeList(p: Pick<ShopProduct, "variants">): readonly string[] {
  return [...new Set(p.variants.map((v) => v.trim()).filter(Boolean))];
}

/** A product that needs a size but has none cannot be bought: the desk is told in words. */
export function needsSizes(p: Pick<ShopProduct, "kind" | "variants">): boolean {
  return p.kind === "kit" && sizeList(p).length === 0;
}
