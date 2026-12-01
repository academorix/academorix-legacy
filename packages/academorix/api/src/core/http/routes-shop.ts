/**
 * The academy Shop's stocktakes for staff (ACA-776): the six stocktake calls onto the commerce
 * endpoints (`services/pay/commerce/src/modules/shop/actions/stocktake.ts`), spread into `HTTP_ROUTES`. Path ids go
 * in the path only; each body is built field by field so nothing else is sent. The server checks
 * every branch id against the caller's grants; the tenant comes from the session.
 */
import type { HttpRoutes } from "./routes";

/** The staff Shop stocktake routes (commerce). */
export const SHOP_ROUTES: HttpRoutes = {
  adminShopStocktakes: {
    service: "commerce",
    endpoint: "GET /commerce/admin/shop/stocktakes",
    impl: (c) => (q) =>
      c.enc.commerce.adminShopStocktakes({
        scopeId: q?.scopeId,
        status: q?.status,
        limit: q?.limit,
        cursor: q?.cursor,
      }),
  },
  adminShopStocktake: {
    service: "commerce",
    endpoint: "GET /commerce/admin/shop/stocktakes/:id",
    impl: (c) => (id) => c.enc.commerce.adminShopStocktake(id),
  },
  openShopStocktake: {
    service: "commerce",
    endpoint: "POST /commerce/admin/shop/stocktakes",
    impl: (c) => (i) =>
      c.enc.commerce.openShopStocktake({
        idempotencyKey: i.idempotencyKey,
        scopeId: i.scopeId,
        ...(i.note !== undefined ? { note: i.note } : {}),
      }),
  },
  recordShopStocktakeCounts: {
    service: "commerce",
    endpoint: "POST /commerce/admin/shop/stocktakes/:id/counts",
    impl: (c) => (i) =>
      c.enc.commerce.recordShopStocktakeCounts(i.id, {
        idempotencyKey: i.idempotencyKey,
        counts: i.counts.map((n) => ({
          productId: n.productId,
          ...(n.variant !== undefined ? { variant: n.variant } : {}),
          counted: n.counted,
        })),
        ...(i.version !== undefined ? { version: i.version } : {}),
      }),
  },
  postShopStocktake: {
    service: "commerce",
    endpoint: "POST /commerce/admin/shop/stocktakes/:id/post",
    impl: (c) => (i) =>
      c.enc.commerce.postShopStocktake(i.id, {
        idempotencyKey: i.idempotencyKey,
        ...(i.version !== undefined ? { version: i.version } : {}),
      }),
  },
  cancelShopStocktake: {
    service: "commerce",
    endpoint: "POST /commerce/admin/shop/stocktakes/:id/cancel",
    impl: (c) => (i) =>
      c.enc.commerce.cancelShopStocktake(i.id, {
        idempotencyKey: i.idempotencyKey,
        ...(i.version !== undefined ? { version: i.version } : {}),
      }),
  },
};
