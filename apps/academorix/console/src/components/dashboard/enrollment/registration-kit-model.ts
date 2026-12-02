/**
 * Kit handed out from stock at registration (ACA-2888, the screen of ACA-1912): the rules of the
 * review page's Kit section, kept apart from the component so they are tested without a browser.
 * What the shelf offers at one branch, the quantity a person types, the lines a hand-out sends,
 * and how the lines already handed out read (handed out, or back on the shelf after a decline or
 * a withdrawal). Quantities are whole numbers of items, never fractions.
 *
 * The server decides everything that matters: who may hand kit out, which requests are still open
 * for it, and whether the shelf covers a line. The checks here only keep a typo from being sent
 * (the same limits the server holds: 1 to 50 of an item, 20 lines) and say why a line is refused.
 */
import type { RegistrationKitItem, RegistrationKitLine, ShopStockLevel } from "@academorix/api";
import type { RegistrationStatus } from "@academorix/domain";

/** The most different items one hand-out may carry (the server refuses more). */
export const MAX_KIT_LINES = 20;

/** The most of one item (and size) handed out at once (the server refuses more). */
export const MAX_KIT_QUANTITY = 50;

/**
 * Requests that may still be handed kit: open ones (the front desk hands it over as the family
 * registers) and accepted ones (the member's starter kit). A declined or withdrawn request is
 * closed. This only decides whether the button is offered; the server answers for the write.
 */
const HAND_OUT_STATUSES: readonly RegistrationStatus[] = [
  "submitted",
  "in_review",
  "waitlisted",
  "accepted",
];

/** Whether the Kit section offers "Hand out kit" for a request in this status. */
export const kitOffered = (status: RegistrationStatus): boolean =>
  HAND_OUT_STATUSES.includes(status);

/** Whether the request was declined or withdrawn: its kit goes back on the shelf. */
export const kitGoesBack = (status: RegistrationStatus): boolean =>
  status === "declined" || status === "withdrawn";

/** The key of one item on a shelf: its product and size ("" for a product without sizes). */
export const itemKey = (item: { productId: string; variant: string | null }): string =>
  `${item.productId}\u0000${item.variant ?? ""}`;

/** One branch with kit on its shelf, as the branch picker lists it. */
export interface ShelfBranch {
  scopeId: string;
  /** The branch's name; empty when the server sent none. */
  name: string;
  /** Different items (products and sizes) with at least one on the shelf. */
  itemCount: number;
}

/** The branches that have something to hand out, by name. A branch with an empty shelf is left out. */
export function shelfBranches(levels: readonly ShopStockLevel[]): readonly ShelfBranch[] {
  const byScope = new Map<string, ShelfBranch>();
  for (const level of levels) {
    if (level.onHand < 1) continue;
    const seen = byScope.get(level.scopeId);
    if (seen) seen.itemCount += 1;
    else
      byScope.set(level.scopeId, {
        scopeId: level.scopeId,
        name: level.scopeName ?? "",
        itemCount: 1,
      });
  }
  return [...byScope.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.scopeId.localeCompare(b.scopeId),
  );
}

/** One item on the chosen branch's shelf, as a row of the hand-out. */
export interface ShelfItem {
  key: string;
  productId: string;
  productName: string;
  /** The size; null for a product without sizes. */
  variant: string | null;
  onHand: number;
  low: boolean;
  /** The most that can be handed out of it: the shelf, never above the per-item limit. */
  max: number;
}

/** The items on one branch's shelf with at least one in stock, by product then size. */
export function shelfItems(
  levels: readonly ShopStockLevel[],
  scopeId: string | null,
): readonly ShelfItem[] {
  if (scopeId === null) return [];
  return levels
    .filter((l) => l.scopeId === scopeId && l.onHand >= 1)
    .map((l) => ({
      key: itemKey(l),
      productId: l.productId,
      productName: l.productName,
      variant: l.variant,
      onHand: l.onHand,
      low: l.low,
      max: Math.min(l.onHand, MAX_KIT_QUANTITY),
    }))
    .sort(
      (a, b) =>
        a.productName.localeCompare(b.productName) ||
        (a.variant ?? "").localeCompare(b.variant ?? "", undefined, { numeric: true }),
    );
}

/** What was typed per item, by `itemKey`; a missing or blank entry is zero. */
export type Quantities = Readonly<Record<string, string>>;

/** Why a typed quantity cannot be sent. */
export type QuantityProblem = "notWhole" | "tooMany";

/** Arabic-Indic and Persian digits typed on a phone or an Arabic keyboard, as plain digits. */
const asciiDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0xf));

/**
 * The whole number typed (`0` for blank), or `null` when it is not a whole number of items. Digits
 * of any script the keyboard offers count; a sign, a point or a letter does not.
 */
export function parseQuantity(text: string | undefined): number | null {
  const typed = asciiDigits((text ?? "").trim());
  if (typed === "") return 0;
  if (!/^\d{1,6}$/.test(typed)) return null;
  return Number(typed);
}

/** Why the quantity typed for an item cannot be handed out, or null when it can (or is blank). */
export function quantityProblem(item: ShelfItem, text: string | undefined): QuantityProblem | null {
  const n = parseQuantity(text);
  if (n === null) return "notWhole";
  return n > item.max ? "tooMany" : null;
}

/** The hand-out a set of typed quantities makes: its lines, how many items, and what stops it. */
export interface HandOutDraft {
  items: readonly RegistrationKitItem[];
  /** Items handed out in all (the sum of the quantities). */
  total: number;
  /** An item typed wrongly, by key: the hand-out cannot be sent until it is fixed. */
  problems: Readonly<Record<string, QuantityProblem>>;
  /** More different items than one hand-out may carry. */
  tooManyLines: boolean;
  /** Ready to send: at least one line, every line valid, within the line limit. */
  ready: boolean;
}

/** Builds the hand-out from what was typed against the items on the shelf. */
export function handOutDraft(shelf: readonly ShelfItem[], typed: Quantities): HandOutDraft {
  const items: RegistrationKitItem[] = [];
  const problems: Record<string, QuantityProblem> = {};
  let total = 0;
  for (const item of shelf) {
    const problem = quantityProblem(item, typed[item.key]);
    if (problem) {
      problems[item.key] = problem;
      continue;
    }
    const n = parseQuantity(typed[item.key]) ?? 0;
    if (n < 1) continue;
    items.push({
      productId: item.productId,
      ...(item.variant !== null ? { variant: item.variant } : {}),
      quantity: n,
    });
    total += n;
  }
  const tooManyLines = items.length > MAX_KIT_LINES;
  return {
    items,
    total,
    problems,
    tooManyLines,
    ready: items.length > 0 && Object.keys(problems).length === 0 && !tooManyLines,
  };
}

/** Whether a line of kit is still handed out, or went back on the shelf. */
export type KitLineState = "handedOut" | "putBack";

/** The state of one line: back on the shelf once its reversal was written. */
export const kitLineState = (line: Pick<RegistrationKitLine, "reversedAt">): KitLineState =>
  line.reversedAt === null ? "handedOut" : "putBack";

/** The kit a request holds, at a glance. */
export interface KitSummary {
  /** Items still handed out (quantities summed). */
  handedOut: number;
  /** Items that went back on the shelf (quantities summed). */
  putBack: number;
  /** Items of a closed request still waiting to go back on the shelf. */
  goingBack: number;
}

/** Sums the lines of a registration's kit; `status` says whether the request is closed. */
export function kitSummary(
  lines: readonly Pick<RegistrationKitLine, "quantity" | "reversedAt">[],
  status: RegistrationStatus,
): KitSummary {
  let handedOut = 0;
  let putBack = 0;
  for (const line of lines) {
    if (line.reversedAt === null) handedOut += line.quantity;
    else putBack += line.quantity;
  }
  return { handedOut, putBack, goingBack: kitGoesBack(status) ? handedOut : 0 };
}

/** The lines newest first (the movements the ledger wrote), then by product name. */
export function kitLinesNewestFirst(
  lines: readonly RegistrationKitLine[],
): readonly RegistrationKitLine[] {
  return [...lines].sort(
    (a, b) => b.issuedAt.localeCompare(a.issuedAt) || a.productName.localeCompare(b.productName),
  );
}
