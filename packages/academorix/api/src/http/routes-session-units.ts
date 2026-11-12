import type { HttpRoutes } from "./routes";

/*
 * Spec 058 Phase 1c (row 15.18): the session-units slice of the method map — the family's packs
 * and extras, the console's price book, booking policies, per-player entitlements and the
 * exceptions queue. Spread into `HTTP_ROUTES` (routes.ts); served by commerce ("commerce" switch).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays; the generated params are mutable — same fields. */
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;

export const SESSION_UNITS_ROUTES: HttpRoutes = {
  // --- family -------------------------------------------------------------------------------------
  packCatalogue: {
    service: "commerce",
    endpoint: "GET /commerce/packs",
    impl: (c) => () => wire(c.enc.commerce.packCatalogue()),
  },
  buyPack: {
    service: "commerce",
    endpoint: "POST /commerce/packs/:id/buy",
    impl:
      (c) =>
      ({ packId, ...i }) =>
        wire(c.enc.commerce.buyPack(packId, i)),
  },
  myExtras: {
    service: "commerce",
    endpoint: "GET /commerce/extras/mine",
    impl: (c) => async () => wire((await c.enc.commerce.myExtras()).extras),
  },
  extraAuthorizations: {
    service: "commerce",
    endpoint: "GET /commerce/extras/authorizations",
    impl: (c) => async (athleteId) =>
      wire((await c.enc.commerce.listExtraAuthorizations({ athleteId })).authorizations),
  },
  giveExtraAuthorization: {
    service: "commerce",
    endpoint: "POST /commerce/extras/authorizations",
    impl: (c) => (i) => wire(c.enc.commerce.giveExtraAuthorization(w(i))),
  },
  revokeExtraAuthorization: {
    service: "commerce",
    endpoint: "PUT /commerce/extras/authorizations/:id/revoke",
    impl:
      (c) =>
      ({ id, ...i }) =>
        wire(c.enc.commerce.revokeExtraAuthorization(id, i)),
  },

  // --- console: price book and booking policies (pricing.manage) -------------------------------------
  pricingOffers: {
    service: "commerce",
    endpoint: "GET /commerce/admin/pricing/offers",
    impl: (c) => async () => wire((await c.enc.commerce.listPricingOffers()).offers),
  },
  priceVersions: {
    service: "commerce",
    endpoint: "GET /commerce/admin/pricing/versions",
    impl: (c) => async (offerId) =>
      wire((await c.enc.commerce.listPriceVersions({ offerId })).versions),
  },
  publishPriceVersion: {
    service: "commerce",
    endpoint: "POST /commerce/admin/pricing/versions",
    impl: (c) => (i) => wire(c.enc.commerce.publishPriceVersion(w(i))),
  },
  archivePriceVersion: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/pricing/versions/:id/archive",
    impl:
      (c) =>
      ({ id, ...i }) =>
        wire(c.enc.commerce.archivePriceVersion(id, i)),
  },
  createPaygRate: {
    service: "commerce",
    endpoint: "POST /commerce/admin/pricing/rates",
    impl: (c) => (i) => wire(c.enc.commerce.createPaygRate(w(i))),
  },
  archivePaygRate: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/pricing/rates/:id/archive",
    impl:
      (c) =>
      ({ id, ...i }) =>
        wire(c.enc.commerce.archivePaygRate(id, i)),
  },
  creditRules: {
    service: "commerce",
    endpoint: "GET /commerce/admin/pricing/credit-rules",
    impl: (c) => async () => wire((await c.enc.commerce.listCreditRules()).rules),
  },
  publishCreditRule: {
    service: "commerce",
    endpoint: "POST /commerce/admin/pricing/credit-rules",
    impl: (c) => (i) => wire(c.enc.commerce.publishCreditRule(w(i))),
  },
  archiveCreditRule: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/pricing/credit-rules/:id/archive",
    impl:
      (c) =>
      ({ id, ...i }) =>
        wire(c.enc.commerce.archiveCreditRule(id, i)),
  },
  bookingPolicyVersions: {
    service: "commerce",
    endpoint: "GET /commerce/admin/pricing/policies",
    impl: (c) => () => wire(c.enc.commerce.listPolicyVersions()),
  },
  publishPolicyVersion: {
    service: "commerce",
    endpoint: "POST /commerce/admin/pricing/policies",
    impl: (c) => (i) => wire(c.enc.commerce.publishPolicyVersion(w(i))),
  },
  archivePolicyVersion: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/pricing/policies/:id/archive",
    impl:
      (c) =>
      ({ id, ...i }) =>
        wire(c.enc.commerce.archivePolicyVersion(id, i)),
  },

  // --- console: entitlements, extras, exceptions ------------------------------------------------------
  entitlementPlayers: {
    service: "commerce",
    endpoint: "GET /commerce/admin/entitlements/players",
    impl: (c) => async (q) =>
      wire((await c.enc.commerce.listEntitlementPlayers({ athleteId: q?.athleteId })).players),
  },
  playerEntitlements: {
    service: "commerce",
    endpoint: "GET /commerce/admin/entitlements/players/:athleteId",
    impl: (c) => (athleteId) => wire(c.enc.commerce.playerEntitlements(athleteId)),
  },
  adjustEntitlement: {
    service: "commerce",
    endpoint: "POST /commerce/admin/entitlements/adjust",
    impl: (c) => (i) => wire(c.enc.commerce.adjustEntitlement(i)),
  },
  grantEntitlementException: {
    service: "commerce",
    endpoint: "POST /commerce/admin/entitlements/exception",
    impl: (c) => (i) => wire(c.enc.commerce.grantException(i)),
  },
  deferredRevenue: {
    service: "commerce",
    endpoint: "GET /commerce/admin/entitlements/deferred",
    impl: (c) => async () => wire((await c.enc.commerce.deferredRevenueSummary()).liabilities),
  },
  staffExtras: {
    service: "commerce",
    endpoint: "GET /commerce/admin/extras",
    impl: (c) => (q) =>
      wire(c.enc.commerce.listExtras({ status: q?.status, athleteId: q?.athleteId })),
  },
  decideExtras: {
    service: "commerce",
    endpoint: "POST /commerce/admin/extras/:id/decide + POST /commerce/admin/extras/decide",
    impl: (c) => async (i) => {
      // One extra with a price to enter goes through the single endpoint (it takes the amount).
      if (i.ids.length === 1 && i.amountMinor !== undefined) {
        const r = await c.enc.commerce.decideExtraSession(i.ids[0]!, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          reason: i.reason,
          amountMinor: i.amountMinor,
        });
        return wire({ results: [r] });
      }
      return wire(
        c.enc.commerce.decideExtraSessions({
          idempotencyKey: i.idempotencyKey,
          ids: [...i.ids],
          decision: i.decision,
          reason: i.reason,
        }),
      );
    },
  },
  entitlementExceptions: {
    service: "commerce",
    endpoint: "GET /commerce/admin/exceptions",
    impl: (c) => (q) =>
      wire(
        c.enc.commerce.listEntitlementExceptions({
          status: q?.status,
          kind: q?.kind,
          athleteId: q?.athleteId,
        }),
      ),
  },
  resolveEntitlementExceptions: {
    service: "commerce",
    endpoint: "POST /commerce/admin/exceptions/resolve",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.resolveEntitlementExceptions({
          idempotencyKey: i.idempotencyKey,
          ids: [...i.ids],
          resolution: i.resolution,
          reason: i.reason,
        }),
      ),
  },
};
