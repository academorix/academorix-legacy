/**
 * Shop stock hooks for staff. Stocktakes (ACA-776): the stocktakes list, one sheet, and the four
 * writes (open, record counts, post, cancel). Kit at registration (ACA-2888): the stock levels to
 * choose from, the kit a registration was handed, and the hand-out write. Every key sits under
 * "commerce" so a post or a hand-out refreshes the catalogue, stock and order reads with it, and
 * a decision on a registration (which puts its kit back) refreshes the kit it shows. A write adds
 * an idempotency key through `useIdempotentWrite` (reuse it when retrying); `aborted` means
 * someone changed the sheet first: reload it and try again.
 */
import type { Id, RegistrationId } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import type { ShopStocktakeStatus } from "../platform/shop";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/** The query keys of the staff Shop stocktake reads. */
export const shopKeys = {
  stocktakes: (q?: object) => ["commerce", "admin", "shop", "stocktakes", q ?? {}],
  stocktake: (id: string) => ["commerce", "admin", "shop", "stocktake", id],
  stock: (q?: object) => ["commerce", "admin", "shop", "stock", q ?? {}],
  registrationKit: (id: string) => ["commerce", "admin", "shop", "registrationKit", id],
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

/** How often the kit of a closed registration is read again while its kit is still going back. */
const PUT_BACK_POLL_MS = 5000;

/**
 * Stock levels per product, size and branch the caller manages (one branch, or all of them): what
 * staff choose kit from. The server decides which branches are visible.
 */
export const useAdminShopStock = (q?: { scopeId?: Id<"scope">; productId?: Id<"product"> }) => {
  const api = useApi();
  return useQuery({
    queryKey: shopKeys.stock(q),
    queryFn: () => api.adminShopStock(q),
  });
};

/**
 * The kit a registration was handed, each line with its reversal once the request was declined or
 * withdrawn; `null` until a request is chosen. `closed` says the request was declined or
 * withdrawn: its kit goes back through an outbox, so the read repeats every few seconds until
 * every line shows its reversal.
 */
export const useRegistrationKit = (id: RegistrationId | null, closed = false) => {
  const api = useApi();
  return useQuery({
    queryKey: shopKeys.registrationKit(id ?? ""),
    queryFn: () =>
      id === null ? Promise.reject(new Error("no registration chosen")) : api.registrationKit(id),
    enabled: id !== null,
    refetchInterval: (query) =>
      closed && query.state.data?.kit.some((line) => line.reversedAt === null)
        ? PUT_BACK_POLL_MS
        : false,
  });
};

/** Hand kit out from stock for a registration (the key makes a retry take stock only once). */
export const useHandOutRegistrationKit = () =>
  useIdempotentWrite("handOutRegistrationKit", { roots: SHOP_ROOTS });
