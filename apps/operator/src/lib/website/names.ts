import { ACADEMY_PLANS } from "@academorix/domain";

/*
 * Ops > Website, the names a screen shows for ids the endpoints use (no React, so a test can load
 * it). A plan, an add-on or a price key is never shown as its raw id: the product's own name when
 * there is one, else the id read as words.
 */

/** `own_domain`, `ownDomain`, `pro-plus` → "Own domain", "Own domain", "Pro plus". */
export function humanId(id: string): string {
  const words = id
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
}

/** A plan's display name (Starter, Pro ...), else its id read as words; never the raw id. */
export function planName(id: string): string {
  const known = (ACADEMY_PLANS as Readonly<Record<string, { name: string } | undefined>>)[id];
  return known?.name ?? humanId(id);
}
