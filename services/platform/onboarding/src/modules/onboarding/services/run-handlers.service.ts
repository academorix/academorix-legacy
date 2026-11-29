// Academorix file contract:
// Purpose: Holds the handler and prepare functions of the generated run endpoints (read, draft, complete, skip, finish later, position, analytics), which run inside the generated wrapper's transaction on the ORM manager and are called by api.ts.
// Boundary: what run-handlers.service declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { isJourneyId, journeyFunnel, type JourneyId, type StepAnswers } from "@academorix/domain";

import { can, tenantCaller } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import type { ActionContext } from "../../../../../../lib/kit/action";
import { JourneyRunRow } from "../../../../entities";
import {
  applyAction,
  applyDraft,
  asAnswers,
  assertSafeAnswers,
  mutateRunIn,
  readRunIn,
  savePositionIn,
  stepIdOf,
  toState,
} from "./journey-runs.service";
import type {
  AnalyticsRequest,
  CompleteRequest,
  DraftRequest,
  JourneyFunnelWire,
  JourneyRunWire,
  PositionRequest,
  RunRequest,
  StepRequest,
} from "../../../../wire";

/*
 * The handlers of the eight endpoints the generator writes (the wrappers are in the generated
 * api.ts, which owns the session, the replay and the transaction):
 *
 *   GET  /onboarding/runs/:runId                         readRunHandler
 *   PATCH /onboarding/runs/:runId/draft                  prepareDraft, saveDraftHandler
 *   PUT  /onboarding/runs/:runId/steps/:stepId/complete  prepareComplete, completeStepHandler
 *   PUT  /onboarding/runs/:runId/steps/:stepId/skip      skipStepHandler
 *   PUT  /onboarding/runs/:runId/finish-later            finishLaterHandler
 *   PUT  /onboarding/runs/:runId/position                savePositionHandler
 *   GET  /onboarding/analytics?journey=                  prepareAnalytics, analyticsHandler
 *   GET  /onboarding/sample                              sampleStateHandler (sample.ts)
 *
 * The run writes record no audit line (progress only, nothing to review), so they answer the run
 * itself. The ownership rule (`assertAccess`) reads the run row inside the transaction, inside
 * the replay. A step's settings are written by their owners (tenancy, notifications, iam ...)
 * through the owners' APIs before `complete` is called, each with the key
 * `stepWriteKey(run, step, record)`, so a retried step replays rather than duplicates; this
 * service records progress only. `startOnboardingRun` (start.ts), `onboardingSummary` (summary.ts), the two sample
 * writes (sample.ts) and the internal summary (internal.ts) are written by hand.
 */

export async function readRunHandler(
  { a, em }: ActionContext,
  req: { runId: string },
): Promise<JourneyRunWire> {
  return readRunIn(a, em, req.runId);
}

/** The input checks that ran before the replay: safe answers, an ISO time, clamped to now + 60 s. */
export function prepareDraft(req: DraftRequest): string {
  assertSafeAnswers(req.answers);
  const at = Date.parse(req.updatedAt);
  if (Number.isNaN(at))
    throw coded.invalidArgument(
      "onboarding_updatedat_must_be_iso_time",
      "updatedAt must be an ISO time",
    );
  // A clock far ahead would pin a draft forever: clamp to now.
  return new Date(Math.min(at, Date.now() + 60_000)).toISOString();
}

export async function saveDraftHandler(
  { a, em }: ActionContext,
  req: DraftRequest,
  updatedAt: string,
): Promise<JourneyRunWire> {
  return mutateRunIn(a, em, req.runId, (row) =>
    applyDraft(row, {
      stepId: stepIdOf(toState(row).journey, req.stepId),
      answers: asAnswers(req.answers),
      updatedAt,
      device: req.device,
    }),
  );
}

/** The input check that ran before the replay: no credential-like or oversized answers. */
export function prepareComplete(req: CompleteRequest): StepAnswers {
  assertSafeAnswers(req.answers);
  return asAnswers(req.answers);
}

export async function completeStepHandler(
  { a, em }: ActionContext,
  req: CompleteRequest,
  answers: StepAnswers,
): Promise<JourneyRunWire> {
  return mutateRunIn(a, em, req.runId, (row) =>
    applyAction(row, {
      kind: "complete",
      stepId: stepIdOf(toState(row).journey, req.stepId),
      answers,
    }),
  );
}

export async function skipStepHandler(
  { a, em }: ActionContext,
  req: StepRequest,
): Promise<JourneyRunWire> {
  return mutateRunIn(a, em, req.runId, (row) =>
    applyAction(row, {
      kind: "skip",
      stepId: stepIdOf(toState(row).journey, req.stepId),
    }),
  );
}

export async function finishLaterHandler(
  { a, em }: ActionContext,
  req: RunRequest,
): Promise<JourneyRunWire> {
  return mutateRunIn(a, em, req.runId, (row) => applyAction(row, { kind: "finish_later" }));
}

export async function savePositionHandler(
  { a, em }: ActionContext,
  req: PositionRequest,
): Promise<JourneyRunWire> {
  return savePositionIn(a, em, req.runId, req.step);
}

/**
 * The two checks that ran before the read, in this order: a known journey (invalid_argument),
 * then the academy's owner / admin (the service's own permission_denied code). Reads the session
 * itself: a `prepare` has no caller argument, and the permission is not declared on the endpoint
 * because it must answer after the journey check, with this code.
 */
export function prepareAnalytics(req: AnalyticsRequest): JourneyId {
  const a = tenantCaller();
  if (!isJourneyId(req.journey))
    throw coded.invalidArgument("onboarding_unknown_journey", "unknown journey");
  if (!can(a, "settings.tenant.edit", null))
    throw coded.permissionDenied(
      "onboarding_only_academy_owner_or_admin_sees",
      "Only the academy's owner or an admin sees onboarding analytics",
    );
  return req.journey;
}

export async function analyticsHandler(
  { em }: ActionContext,
  _req: AnalyticsRequest,
  journey: JourneyId,
): Promise<JourneyFunnelWire> {
  const rows = await em.find(JourneyRunRow, { journey });
  return journeyFunnel(journey, rows.map(toState));
}
