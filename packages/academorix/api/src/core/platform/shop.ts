/**
 * The academy Shop's stocktakes for staff (ACA-776): a whole-branch count of kit stock on the one
 * stock ledger (`services/pay/commerce/src/modules/shop/actions/stock.ts`, `stocktake.ts`). Read models are
 * screen-shaped over the commerce wire; the server decides who may count (`orders.manage` on the
 * branch). Tenant and scope come from the session, never from here: a branch id is a view filter
 * the server re-checks against the caller's grants. Quantities are whole numbers of items.
 */
import type { Id } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/** Where a stocktake is: counting, posted to the shelf, or cancelled. */
export type ShopStocktakeStatus = "open" | "posted" | "cancelled";

/** Every stocktake status, in the order a filter lists them. */
export const SHOP_STOCKTAKE_STATUSES: readonly ShopStocktakeStatus[] = [
  "open",
  "posted",
  "cancelled",
];

/** A whole-branch count of kit stock (staff only). */
export interface ShopStocktake {
  id: Id<"shopStocktake">;
  scopeId: Id<"scope">;
  scopeName: string | null;
  status: ShopStocktakeStatus;
  note: string | null;
  /** Products (and sizes) on the sheet. */
  lineCount: number;
  /** Lines with a count recorded. */
  countedCount: number;
  /** Items the counted lines differ from the shelf they were opened against, summed unsigned. */
  varianceUnits: number;
  openedByUserId: string | null;
  openedAt: string;
  /** Who posted or cancelled it, and when; null while open. */
  closedByUserId: string | null;
  closedAt: string | null;
  version: number;
}

/** One product (and size) on a stocktake sheet. */
export interface ShopStocktakeLine {
  productId: Id<"product">;
  productName: string;
  /** The size; null for a product without sizes. */
  variant: string | null;
  /** The shelf when the stocktake was opened. */
  expected: number;
  /** What was counted; null until counted. */
  counted: number | null;
  /** counted − expected; null until counted. */
  variance: number | null;
  /** The change posting made to the shelf; null until posted (or when not counted). */
  postedDelta: number | null;
  countedAt: string | null;
}

/** A stocktake with its sheet. */
export interface ShopStocktakeDetail {
  stocktake: ShopStocktake;
  lines: readonly ShopStocktakeLine[];
}

/** One count on a stocktake sheet; `counted: null` clears an earlier count. */
export interface ShopStocktakeCount {
  productId: Id<"product">;
  /** The size; absent or null for a product without sizes. */
  variant?: string | null;
  counted: number | null;
}

/** The staff Shop stocktake calls (commerce, `orders.manage` on the branch). */
export interface ShopApi {
  /** Stocktakes at the branches the caller manages, newest first, paged. */
  adminShopStocktakes(query?: {
    scopeId?: Id<"scope">;
    status?: ShopStocktakeStatus;
    limit?: number;
    cursor?: string;
  }): Promise<{ stocktakes: readonly ShopStocktake[]; nextCursor: string | null }>;
  /** One stocktake with its sheet of lines. */
  adminShopStocktake(id: Id<"shopStocktake">): Promise<ShopStocktakeDetail>;
  /** Open a stocktake at one branch: every kit product and size with the shelf level now. */
  openShopStocktake(
    input: Idempotent & {
      scopeId: Id<"scope">;
      /** Kept on the stocktake, never in the audit. */
      note?: string | null;
    },
  ): Promise<ShopStocktakeDetail>;
  /** Record counts on an open stocktake. Moves no stock until it is posted. */
  recordShopStocktakeCounts(
    input: Idempotent & {
      id: Id<"shopStocktake">;
      counts: readonly ShopStocktakeCount[];
      /** The version the screen showed (a stale screen is refused). */
      version?: number;
    },
  ): Promise<ShopStocktakeDetail>;
  /** Set the shelf to every counted line, one `counted` movement each. */
  postShopStocktake(
    input: Idempotent & { id: Id<"shopStocktake">; version?: number },
  ): Promise<ShopStocktakeDetail>;
  /** Close an open stocktake without moving stock. */
  cancelShopStocktake(
    input: Idempotent & { id: Id<"shopStocktake">; version?: number },
  ): Promise<ShopStocktakeDetail>;
}
