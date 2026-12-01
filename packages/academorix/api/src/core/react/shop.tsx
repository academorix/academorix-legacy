/**
 * Shop stocktake hooks for staff (ACA-776): the stocktakes list, one sheet, and the four writes
 * (open, record counts, post, cancel). Every key sits under "commerce" so a post refreshes the
 * catalogue, stock and order reads with it. A write adds an idempotency key through
 * `useIdempotentWrite` (reuse it when retrying); `aborted` means someone changed the sheet first:
 * reload it and try again.
 */
import type { Id } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import type { ShopStocktakeStatus } from "../platform/shop";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/** The query keys of the staff Shop stocktake reads. */
export const shopKeys = {
  stocktakes: (q?: object) => ["commerce", "admin", "shop", "stocktakes", q ?? {}],
  stocktake: (id: string) => ["commerce", "admin", "shop", "stocktake", id],
};

const SHOP_ROOTS = ["commerce"];

/** Stocktakes at the branches the caller manages (optionally one branch or status), newest first. */
export const useAdminShopStocktakes = (q?: {
  scopeId?: Id<"scope">;
  status?: ShopStocktakeStatus;
  limit?: number;
}) => {
  const api = useApi();
  return useQuery({
    queryKey: shopKeys.stocktakes(q),
    queryFn: () => api.adminShopStocktakes(q),
  });
};

/** One stocktake with its sheet; `null` until one is chosen. */
export const useAdminShopStocktake = (id: Id<"shopStocktake"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: shopKeys.stocktake(id ?? ""),
    queryFn: () =>
      id === null ? Promise.reject(new Error("no stocktake chosen")) : api.adminShopStocktake(id),
    enabled: id !== null,
  });
};

/** Open a stocktake at one branch. */
export const useOpenShopStocktake = () =>
  useIdempotentWrite("openShopStocktake", { roots: SHOP_ROOTS });
/** Save counts on an open stocktake (moves no stock). */
export const useRecordShopStocktakeCounts = () =>
  useIdempotentWrite("recordShopStocktakeCounts", { roots: SHOP_ROOTS });
/** Post a stocktake: the shelf becomes each counted line. */
export const usePostShopStocktake = () =>
  useIdempotentWrite("postShopStocktake", { roots: SHOP_ROOTS });
/** Cancel an open stocktake without moving stock. */
export const useCancelShopStocktake = () =>
  useIdempotentWrite("cancelShopStocktake", { roots: SHOP_ROOTS });
