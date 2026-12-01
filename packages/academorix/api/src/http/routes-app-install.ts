import type { HttpRoutes } from "./routes";

/*
 * Installing an app of the Apps store from the console (`AppInstallApi`, src/app-install.ts) over
 * `tenancy` (add-on-install.ts, ACA-2606). Spread into `HTTP_ROUTES` (routes.ts) — its own file so
 * parallel lanes don't edit the same table. No call sends a tenant, a price or a plan. The wire
 * types are the contract's own shapes, so nothing is cast at the boundary.
 */

export const APP_INSTALL_ROUTES: HttpRoutes = {
  addOnInstallQuote: {
    service: "tenancy",
    endpoint: "GET /tenancy/add-ons/:addOn/install",
    impl: (c) => (addOn) => c.enc.tenancy.addOnInstallQuote(addOn),
  },
  installAddOn: {
    service: "tenancy",
    endpoint: "POST /tenancy/add-ons/:addOn/install",
    impl: (c) => (i) => c.enc.tenancy.installAddOn(i.addOn, { idempotencyKey: i.idempotencyKey }),
  },
  requestAddOn: {
    service: "tenancy",
    endpoint: "POST /tenancy/add-ons/:addOn/requests",
    impl: (c) => (i) => c.enc.tenancy.requestAddOn(i.addOn, { idempotencyKey: i.idempotencyKey }),
  },
  addOnRequests: {
    service: "tenancy",
    endpoint: "GET /tenancy/add-on-requests",
    impl: (c) => () => c.enc.tenancy.addOnRequests(),
  },
  declineAddOnRequest: {
    service: "tenancy",
    endpoint: "POST /tenancy/add-on-requests/:id/decline",
    impl: (c) => (i) =>
      c.enc.tenancy.declineAddOnRequest(i.id, { idempotencyKey: i.idempotencyKey }),
  },
};
