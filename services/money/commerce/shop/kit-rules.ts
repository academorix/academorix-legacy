/**
 * Kit handed out from stock at registration (ACA-1912, ID-5): the pure rules of one hand-out, kept
 * apart from the endpoints so they are tested without the Encore runtime. A hand-out is a short
 * list of kit lines (product, size, how many) taken from one node's shelf in one write; every line
 * becomes one `issued` movement on the one stock ledger (`stock.ts`).
 */

/** The most lines one hand-out may carry (a starter pack, not a stock transfer). */
export const MAX_KIT_LINES = 20;

/** The most of one product (and size) one member may be handed at once (a typo guard). */
export const MAX_KIT_QUANTITY = 50;

/** One kit line as a hand-out request names it. */
export interface KitItemInput {
  productId: string;
  /** The size; absent or empty for a product without sizes. */
  variant?: string | null;
  /** How many to hand out: a whole number from 1 to `MAX_KIT_QUANTITY`. */
  quantity: number;
}

/** The size a line names, trimmed ('' for a product without sizes). */
export const kitVariant = (item: Pick<KitItemInput, "variant">): string =>
  (item.variant ?? "").trim();

/**
 * Why a hand-out cannot be written as asked, or null when its lines are fine: at least one line,
 * at most `MAX_KIT_LINES`, each a whole number from 1 to `MAX_KIT_QUANTITY`, and no product (and
 * size) named twice (one line per item keeps one movement per item).
 */
export function kitItemsProblem(items: readonly KitItemInput[]): string | null {
  if (items.length === 0) return "Choose at least one item to hand out";
  if (items.length > MAX_KIT_LINES)
    return `Hand out at most ${MAX_KIT_LINES} different items at once`;
  const seen = new Set<string>();
  for (const item of items) {
    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > MAX_KIT_QUANTITY
    )
      return `Enter a whole number of items, from 1 to ${MAX_KIT_QUANTITY}`;
    const key = `${item.productId}\u0000${kitVariant(item)}`;
    if (seen.has(key)) return "Each item and size can be listed only once";
    seen.add(key);
  }
  return null;
}

const cmp = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

/**
 * The order the levels are locked in: by product, then size, then node. Two hand-outs (or a
 * hand-out and a reversal) touching the same levels always lock them in the same order, so they
 * cannot deadlock.
 */
export const lockOrder = <T extends { productUuid: string; variant: string; scopeUuid: string }>(
  moves: readonly T[],
): T[] =>
  [...moves].sort(
    (x, y) =>
      cmp(x.productUuid, y.productUuid) ||
      cmp(x.variant, y.variant) ||
      cmp(x.scopeUuid, y.scopeUuid),
  );
