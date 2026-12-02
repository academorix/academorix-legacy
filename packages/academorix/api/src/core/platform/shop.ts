/**
 * The academy Shop's stock for staff: stocktakes (ACA-776), a whole-branch count of kit stock on the
 * one stock ledger (`services/pay/commerce/src/modules/shop/actions/stock.ts`, `stocktake.ts`), and kit
 * handed out from that stock at registration (ACA-1912 API, ACA-2888 screen:
 * `services/academorix/people/src/modules/crm/actions/registration-kit.ts`). Read models are
 * screen-shaped over the commerce and people wire; the server decides who may count or hand out
 * (`orders.manage` on the branch, `registrations.review` on the request). Tenant and scope come from
 * the session, never from here: a branch id is a view filter the server re-checks against the
 * caller's grants. Quantities are whole numbers of items.
 */
import type { Id, RegistrationId } from "@academorix/domain";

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
  // --- stock levels and kit handed out at registration (ACA-2888) ---
  /** Stock levels per product, size and branch the caller manages (one branch or all of them). */
  adminShopStock(query?: {
    scopeId?: Id<"scope">;
    productId?: Id<"product">;
  }): Promise<{ levels: readonly ShopStockLevel[] }>;
  /**
   * Every line of kit a registration was handed, each with its reversal once the request was
   * declined or withdrawn (staff with `registrations.review`).
   */
  registrationKit(registrationId: RegistrationId): Promise<{ kit: readonly RegistrationKitLine[] }>;
  /**
   * Hand kit out from one branch's shelf for a registration. The key makes a retry replay the first
   * answer, so stock is never taken twice. A shelf that cannot cover a line refuses the whole
   * hand-out. Answers every line the registration was handed so far.
   */
  handOutRegistrationKit(
    input: Idempotent & {
      registrationId: RegistrationId;
      /** The branch whose shelf the kit comes from. */
      scopeId: Id<"scope">;
      items: readonly RegistrationKitItem[];
      /** Kept on the stock movements, never in the audit. */
      note?: string | null;
    },
  ): Promise<{ kit: readonly RegistrationKitLine[] }>;
}

/** One product (and size) at one branch: how many are on the shelf (staff only). */
export interface ShopStockLevel {
  productId: Id<"product">;
  productName: string;
  /** The size; null for a product without sizes. */
  variant: string | null;
  scopeId: Id<"scope">;
  scopeName: string | null;
  /** Whole items on the shelf; never below zero. */
  onHand: number;
  /** "Running low" at or below this many; null when not set. */
  lowAt: number | null;
  low: boolean;
  version: number;
  updatedAt: string;
}

/** One kit line staff hand out at registration: a product, its size, how many (1 to 50). */
export interface RegistrationKitItem {
  productId: Id<"product">;
  /** The size; absent, null or empty for a product without sizes. */
  variant?: string | null;
  /** A whole number from 1 to 50. */
  quantity: number;
}

/**
 * One line of kit a registration was handed, read from the one stock ledger: the `issued` movement
 * and, once the request was declined or withdrawn, its compensating reversal.
 */
export interface RegistrationKitLine {
  movementId: string;
  registrationId: Id<"registration">;
  /** The member the kit was handed to; null when the registration named no athlete yet. */
  athleteId: Id<"athlete"> | null;
  productId: Id<"product">;
  productName: string;
  variant: string | null;
  /** The branch whose shelf it came from. */
  scopeId: Id<"scope">;
  quantity: number;
  byUserId: string | null;
  issuedAt: string;
  /** The compensating movement; null while the kit is still handed out. */
  reversalMovementId: string | null;
  /** When the kit went back on the shelf; null while it is still handed out. */
  reversedAt: string | null;
}
