import type { VerificationRequestResult } from "../verification";
import type { HttpRoutes } from "./routes";

/* Identity verification (services/platform/verification, row 17.6) — spread into `HTTP_ROUTES`. */

export const VERIFICATION_ROUTES: HttpRoutes = {
  verificationBadges: {
    service: "verification",
    endpoint: "GET /verification/badges",
    impl: (c) => async (userIds) =>
      userIds.length === 0
        ? []
        : (await c.enc.verification.badges({ userIds: userIds.join(",") })).items,
  },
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
