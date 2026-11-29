import { ACADEMY_PLANS } from "@academorix/domain";
import { humanId } from "@academorix/logic";

/*
 * Ops > Website, the names a screen shows for ids the endpoints use (no React, so a test can load
 * it). A plan, an add-on or a price key is never shown as its raw id: the product's own name when
 * there is one, else the id read as words.
 */

/** `own_domain`, `ownDomain`, `pro-plus` → "Own domain", "Own domain", "Pro plus" (the shared rule). */
export { humanId };

/** A plan's display name (Starter, Pro ...), else its id read as words; never the raw id. */
export function planName(id: string): string {
  const known = (ACADEMY_PLANS as Readonly<Record<string, { name: string } | undefined>>)[id];
  return known?.name ?? humanId(id);
}
