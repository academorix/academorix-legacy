/**
 * Onboarding (spec 045) — services/academorix/academy/onboarding: journey runs (personal + academy), drafts, the
 * summary the gates read, and "start with sample data". Every method is served over http.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const ONBOARDING_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  onboardingSummary: {
    service: "onboarding",
    endpoint: "GET /onboarding/summary",
    impl: (c) => () => wire(c.enc.onboarding.onboardingSummary()),
  },
  startOnboardingRun: {
    service: "onboarding",
    endpoint: "POST /onboarding/runs",
    impl: (c) => (i) =>
      wire(
        c.enc.onboarding.startOnboardingRun({
          idempotencyKey: i.idempotencyKey,
          journey: i.journey,
        }),
      ),
  },
  onboardingRun: {
    service: "onboarding",
    endpoint: "GET /onboarding/runs/:runId",
    impl: (c) => (runId) => wire(c.enc.onboarding.onboardingRun(runId)),
  },
  saveOnboardingDraft: {
    service: "onboarding",
    endpoint: "PATCH /onboarding/runs/:runId/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.onboarding.saveOnboardingDraft(i.runId, {
          idempotencyKey: i.idempotencyKey,
          stepId: i.stepId,
          answers: i.answers as Record<string, string | number | boolean | string[] | null>,
          updatedAt: i.updatedAt,
          device: i.device,
        }),
      ),
  },
  completeOnboardingStep: {
    service: "onboarding",
    endpoint: "PUT /onboarding/runs/:runId/steps/:stepId/complete",
    impl: (c) => (i) =>
      wire(
        c.enc.onboarding.completeOnboardingStep(i.runId, i.stepId, {
          idempotencyKey: i.idempotencyKey,
          answers: i.answers as Record<string, string | number | boolean | string[] | null>,
        }),
      ),
  },
  skipOnboardingStep: {
    service: "onboarding",
    endpoint: "PUT /onboarding/runs/:runId/steps/:stepId/skip",
    impl: (c) => (i) =>
      wire(
        c.enc.onboarding.skipOnboardingStep(i.runId, i.stepId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  saveOnboardingPosition: {
    service: "onboarding",
    endpoint: "PUT /onboarding/runs/:runId/position",
    impl: (c) => (i) =>
      wire(
        c.enc.onboarding.saveOnboardingPosition(i.runId, {
          idempotencyKey: i.idempotencyKey,
          step: i.step,
        }),
      ),
  },
  finishOnboardingLater: {
    service: "onboarding",
    endpoint: "PUT /onboarding/runs/:runId/finish-later",
    impl: (c) => (i) =>
      wire(c.enc.onboarding.finishOnboardingLater(i.runId, { idempotencyKey: i.idempotencyKey })),
  },
  onboardingSample: {
    service: "onboarding",
    endpoint: "GET /onboarding/sample",
    impl: (c) => () => wire(c.enc.onboarding.onboardingSample()),
  },
  loadOnboardingSample: {
    service: "onboarding",
    endpoint: "POST /onboarding/sample",
    impl: (c) => (i) =>
      wire(
        c.enc.onboarding.loadOnboardingSample({ idempotencyKey: i.idempotencyKey, size: i.size }),
      ),
  },
  removeOnboardingSample: {
    service: "onboarding",
    endpoint: "DELETE /onboarding/sample",
    impl: (c) => (i) =>
      wire(c.enc.onboarding.removeOnboardingSample({ idempotencyKey: i.idempotencyKey })),
  },
  onboardingAnalytics: {
    service: "onboarding",
    endpoint: "GET /onboarding/analytics",
    impl: (c) => (journey) => wire(c.enc.onboarding.onboardingAnalytics({ journey })),
  },
};
