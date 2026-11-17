/*
 * The basket's lines on this device (C-shop; map: "basket is device state; totals come from
 * `useOrderQuote`"). Only what a person chose is kept here: which product, which size, for which
 * child and how many. A price, a discount, VAT and a total are never stored or computed on the
 * device: the order quote answers them. Lines live in memory for this run of the app and belong to
 * the signed-in user (another user on the same phone reads an empty basket); nothing is written to
 * disk, so there is nothing for the sign-out wipe to forget.
 *
 * The reducers are pure and free of React Native imports so they are unit-tested in node.
 */
import type { OrderDraft, OrderDraftLine } from "@academorix/api";
import type { Id, ProductId } from "@academorix/domain";

import type { ShopPicture } from "./types";

/** Most of one item in one line (matches the order service's per-line cap of a family). */
export const MAX_LINE_QUANTITY = 10;

export interface BasketLine {
  /** product + size + child: the same choice adds to one line. */
  key: string;
  productId: ProductId;
  /** What the person saw when they added it (a label for the row; the price comes from the quote). */
  name: string;
  variant: string | null;
  athleteId: Id<"athlete"> | null;
  athleteName: string | null;
  quantity: number;
  picture: ShopPicture | null;
}

export interface BasketState {
  userId: string | null;
  lines: readonly BasketLine[];
}

export const EMPTY_BASKET: BasketState = { userId: null, lines: [] };

export const lineKey = (
  productId: string,
  variant: string | null,
  athleteId: string | null,
): string => `${productId}|${variant ?? ""}|${athleteId ?? ""}`;

const clamp = (q: number): number => Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.trunc(q)));

/** A basket always belongs to one user: another user's lines are dropped, never shown. */
const own = (state: BasketState, userId: string): readonly BasketLine[] =>
  state.userId === userId ? state.lines : [];

export function addLine(
  state: BasketState,
  userId: string,
  line: Omit<BasketLine, "key" | "quantity"> & { quantity?: number },
): BasketState {
  const key = lineKey(line.productId, line.variant, line.athleteId);
  const lines = own(state, userId);
  const add = clamp(line.quantity ?? 1);
  const found = lines.find((l) => l.key === key);
  const next = found
    ? lines.map((l) => (l.key === key ? { ...l, quantity: clamp(l.quantity + add) } : l))
    : [...lines, { ...line, key, quantity: add }];
  return { userId, lines: next };
}

export function setLineQuantity(
  state: BasketState,
  userId: string,
  key: string,
  quantity: number,
): BasketState {
  return {
    userId,
    lines: own(state, userId).map((l) => (l.key === key ? { ...l, quantity: clamp(quantity) } : l)),
  };
}

export function removeLine(state: BasketState, userId: string, key: string): BasketState {
  return { userId, lines: own(state, userId).filter((l) => l.key !== key) };
}

/** How many items (not lines) the basket holds. */
export const itemCount = (lines: readonly BasketLine[]): number =>
  lines.reduce((n, l) => n + l.quantity, 0);

/** The draft the order quote prices: ids and quantities only. */
export function toDraft(userId: string, lines: readonly BasketLine[]): OrderDraft | null {
  if (lines.length === 0) return null;
  const draftLines: OrderDraftLine[] = lines.map((l) => ({
    productId: l.productId,
    variant: l.variant,
    athleteId: l.athleteId,
    quantity: l.quantity,
  }));
  return { payerUserId: userId as Id<"user">, lines: draftLines };
}
