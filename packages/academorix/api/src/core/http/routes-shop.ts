/**
 * The academy Shop's stock for staff: the six stocktake calls onto the commerce endpoints
 * (ACA-776, `services/pay/commerce/src/modules/shop/actions/stocktake.ts`), the stock levels read
 * (`stock.ts`) and the kit handed out at registration (ACA-2888: people's
 * `/people/registrations/:id/kit`), spread into `HTTP_ROUTES`. Path ids go
 * in the path only; each body is built field by field so nothing else is sent. The server checks
 * every branch id against the caller's grants; the tenant comes from the session.
 */
import type { HttpRoutes } from "./routes";

/** The staff Shop stock routes (commerce, and people for the registration kit). */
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
  adminShopStock: {
    service: "commerce",
    endpoint: "GET /commerce/admin/shop/stock",
    impl: (c) => (q) =>
      c.enc.commerce.adminShopStock({ scopeId: q?.scopeId, productId: q?.productId }),
  },
  registrationKit: {
    service: "people",
    endpoint: "GET /people/registrations/:id/kit",
    impl: (c) => (registrationId) => c.enc.people.getRegistrationKit(registrationId),
  },
  handOutRegistrationKit: {
    service: "people",
    endpoint: "POST /people/registrations/:id/kit",
    impl: (c) => (i) =>
      c.enc.people.handOutRegistrationKit(i.registrationId, {
        idempotencyKey: i.idempotencyKey,
        scopeId: i.scopeId,
        items: i.items.map((n) => ({
          productId: n.productId,
          ...(n.variant !== undefined ? { variant: n.variant } : {}),
          quantity: n.quantity,
        })),
        ...(i.note !== undefined ? { note: i.note } : {}),
      }),
  },
};
