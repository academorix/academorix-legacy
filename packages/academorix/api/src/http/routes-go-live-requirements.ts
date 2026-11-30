/**
 * @file routes-go-live-requirements.ts
 * @description The go-live requirements and agreement acceptance (`GoLiveRequirementsApi`,
 * go-live-requirements.ts) over tenancy's `requirements.ts` (ACA-2165, ACA-2585). The wire answer
 * already has the contract's shape, so it is returned as it is; the acceptance passes exactly the
 * fields the page showed, plus the idempotency key.
 */
import type { HttpRoutes } from "./routes";

export const GO_LIVE_REQUIREMENTS_ROUTES: HttpRoutes = {
  goLiveRequirements: {
    service: "tenancy",
    endpoint: "GET /tenancy/requirements",
    impl: (c) => () => c.enc.tenancy.getRequirements(),
  },
  acceptAgreement: {
    service: "tenancy",
    endpoint: "POST /tenancy/agreements/accept",
    impl: (c) => (i) =>
      c.enc.tenancy.acceptAgreement({
        idempotencyKey: i.idempotencyKey,
        kind: i.kind,
        version: i.version,
        locale: i.locale,
        documentSha256: i.documentSha256,
        signerName: i.signerName,
      }),
  },
};
