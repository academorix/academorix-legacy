import type { VerificationRequestResult } from "../verification";
import type { HttpRoutes } from "./routes";

/* Identity verification requests (services/platform/verification, row 17.6; badges live in routes.ts) — spread into `HTTP_ROUTES`. */

export const VERIFICATION_ROUTES: HttpRoutes = {
  requestVerification: {
    service: "verification",
    endpoint: "POST /verification/requests",
    impl: (c) => async (i) =>
      (await c.enc.verification.requestCheck({
        idempotencyKey: i.idempotencyKey,
        subjectUserId: i.subjectUserId,
        purpose: i.purpose,
      })) as VerificationRequestResult,
  },
};
