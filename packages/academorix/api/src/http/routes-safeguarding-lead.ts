/**
 * @file routes-safeguarding-lead.ts
 * @description Naming the safeguarding lead (`SafeguardingLeadApi`, safeguarding-lead.ts) over
 * iam's dsl-nominations.ts (ACA-2881) and dsl-confirmations.ts (ACA-2885). The wire answers already have the contract's shape, so they
 * are returned as they are; every write passes its idempotency key and the one id it acts on.
 *
 * Purpose: map each contract method to its Encore endpoint.
 * Boundary: no tenant, scope or member is ever sent (the session decides them); no logic here.
 * Runtime: the HTTP adapter (browser, React Native, node).
 * ACA-2886: a nomination passes its position (lead or deputy).
 * Governing contract: Linear ACA-2881, ACA-2885, ACA-2886.
 */
import type { HttpRoutes } from "./routes";

export const SAFEGUARDING_LEAD_ROUTES: HttpRoutes = {
  safeguardingLead: {
    service: "iam",
    endpoint: "GET /iam/safeguarding-lead",
    impl: (c) => () => c.enc.iam.safeguardingLead(),
  },
  nominateSafeguardingLead: {
    service: "iam",
    endpoint: "POST /iam/safeguarding-lead/nominations",
    impl: (c) => (i) =>
      c.enc.iam.nominateSafeguardingLead({
        idempotencyKey: i.idempotencyKey,
        nomineeUserId: i.nomineeUserId,
        position: i.position,
      }),
  },
  cancelSafeguardingLeadNomination: {
    service: "iam",
    endpoint: "PUT /iam/safeguarding-lead/nominations/:nominationId/cancel",
    impl: (c) => (i) =>
      c.enc.iam.cancelSafeguardingLeadNomination(i.nominationId, {
        idempotencyKey: i.idempotencyKey,
      }),
  },
  mySafeguardingLeadOffer: {
    service: "iam",
    endpoint: "GET /iam/safeguarding-lead/offer",
    impl: (c) => () => c.enc.iam.mySafeguardingLeadOffer(),
  },
  acceptSafeguardingLead: {
    service: "iam",
    endpoint: "POST /iam/safeguarding-lead/offer/:nominationId/accept",
    impl: (c) => (i) =>
      c.enc.iam.acceptSafeguardingLead(i.nominationId, { idempotencyKey: i.idempotencyKey }),
  },
  declineSafeguardingLead: {
    service: "iam",
    endpoint: "POST /iam/safeguarding-lead/offer/:nominationId/decline",
    impl: (c) => (i) =>
      c.enc.iam.declineSafeguardingLead(i.nominationId, { idempotencyKey: i.idempotencyKey }),
  },
  confirmSafeguardingLeadGrant: {
    service: "iam",
    endpoint: "PUT /iam/safeguarding-lead/confirmations/:confirmationId/confirm",
    impl: (c) => (i) =>
      c.enc.iam.confirmSafeguardingLeadGrant(i.confirmationId, {
        idempotencyKey: i.idempotencyKey,
      }),
  },
};
