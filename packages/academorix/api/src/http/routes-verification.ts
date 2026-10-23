import type { ReviewCase, ReviewQueueItem, VerificationRequestResult } from "../verification";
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
  // Manual review console (row 17.5): the server gates every call (operator + MFA + capability).
  verificationReviewQueue: {
    service: "verification",
    endpoint: "GET /verification/review/queue",
    impl: (c) => async (f) => {
      const r = await c.enc.verification.reviewQueue({
        cursor: f.cursor,
        limit: f.limit,
        purpose: f.purpose,
        country: f.country,
        escalated: f.escalated,
      });
      return { items: r.items as ReviewQueueItem[], nextCursor: r.nextCursor };
    },
  },
  verificationReviewCase: {
    service: "verification",
    endpoint: "GET /verification/review/cases/:id",
    impl: (c) => async (id) => (await c.enc.verification.reviewCase(id)) as ReviewCase,
  },
  decideVerificationCase: {
    service: "verification",
    endpoint: "POST /verification/review/cases/:id/decision",
    impl: (c) => async (i) =>
      (await c.enc.verification.decideCase(i.id, {
        idempotencyKey: i.idempotencyKey,
        action: i.action,
        reasonCode: i.reasonCode,
        notes: i.notes,
      })) as ReviewCase,
  },
};
