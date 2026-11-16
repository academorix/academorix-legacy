import {
  isJourneyId,
  JOURNEY_STEPS,
  journeyFunnel,
  shouldAutoOpen,
  type StepType,
  type JourneyId,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { JourneyRunRow } from "./entities";
import { getOrm } from "./orm";
import {
  applyAction,
  arrivalStepsOf,
  applyDraft,
  assertSafeAnswers,
  asAnswers,
  findRun,
  mutateRun,
  readRun,
  savePosition,
  startRun,
  stepIdOf,
  toState,
  type AnswersWire,
  type JourneyRunWire,
} from "./runs";
import { sampleState, type SampleStateWire } from "./sample";

/*
 * Journey runs (spec 045 Req 1, 2, 4):
 *
 *   POST /onboarding/runs                               start (or return) the caller's run
 *   GET  /onboarding/runs/:runId                        the run with its draft
 *   PATCH /onboarding/runs/:runId/draft                 save the Draft Envelope (newest wins)
 *   PUT  /onboarding/runs/:runId/steps/:stepId/complete record the step's answers, advance
 *   PUT  /onboarding/runs/:runId/steps/:stepId/skip     mark skipped, advance
 *   PUT  /onboarding/runs/:runId/position               record the step on screen (resume)
 *   PUT  /onboarding/runs/:runId/finish-later           keep in progress, stop auto-opening
 *   GET  /onboarding/summary                            the journeys + sample state, for gates
 *   GET  /onboarding/analytics?journey=                 per-step funnel over the academy's runs
 *
 * A step's settings are written by their owners (tenancy, notifications, iam …) through the
 * owners' APIs before `complete` is called, each with the key `stepWriteKey(run, step, record)`,
 * so a retried step replays rather than duplicates. This service records progress only.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

interface StartRequest extends Idem {
  journey: JourneyId;
}

export const startOnboardingRun = api(
  { expose: true, auth: true, method: "POST", path: "/onboarding/runs" },
  async (req: StartRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isJourneyId(req.journey))
        throw coded.invalidArgument("onboarding_unknown_journey", "unknown journey");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `startOnboardingRun:${a.userID}`,
          key: req.idempotencyKey,
        },
        () => startRun(a, req.journey),
      );
    }),
);

export const onboardingRun = api(
  { expose: true, auth: true, method: "GET", path: "/onboarding/runs/:runId" },
  async ({ runId }: { runId: string }): Promise<JourneyRunWire> =>
    guard(async () => readRun(tenantCaller(), runId)),
);

interface DraftRequest extends Idem {
  runId: string;
  stepId: string;
  answers: AnswersWire;
  /** ISO time the device wrote it (newest wins across devices). */
  updatedAt: string;
  device: "console" | "mobile";
}

export const saveOnboardingDraft = api(
  { expose: true, auth: true, method: "PATCH", path: "/onboarding/runs/:runId/draft" },
  async (req: DraftRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      assertSafeAnswers(req.answers);
      const at = Date.parse(req.updatedAt);
      if (Number.isNaN(at))
        throw coded.invalidArgument(
          "onboarding_updatedat_must_be_iso_time",
          "updatedAt must be an ISO time",
        );
      // A clock far ahead would pin a draft forever: clamp to now.
      const updatedAt = new Date(Math.min(at, Date.now() + 60_000)).toISOString();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `saveOnboardingDraft:${req.runId}`,
          key: req.idempotencyKey,
        },
        async () =>
          (
            await mutateRun(a, req.runId, (row) =>
              applyDraft(row, {
                stepId: stepIdOf(toState(row).journey, req.stepId),
                answers: asAnswers(req.answers),
                updatedAt,
                device: req.device,
              }),
            )
          ).wire,
      );
    }),
);

interface CompleteRequest extends Idem {
  runId: string;
  stepId: string;
  answers: AnswersWire;
}

export const completeOnboardingStep = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/onboarding/runs/:runId/steps/:stepId/complete",
  },
  async (req: CompleteRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      assertSafeAnswers(req.answers);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `completeOnboardingStep:${req.runId}`,
          key: req.idempotencyKey,
        },
        async () =>
          (
            await mutateRun(a, req.runId, (row) =>
              applyAction(row, {
                kind: "complete",
                stepId: stepIdOf(toState(row).journey, req.stepId),
                answers: asAnswers(req.answers),
              }),
            )
          ).wire,
      );
    }),
);

interface StepRequest extends Idem {
  runId: string;
  stepId: string;
}

export const skipOnboardingStep = api(
  { expose: true, auth: true, method: "PUT", path: "/onboarding/runs/:runId/steps/:stepId/skip" },
  async (req: StepRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `skipOnboardingStep:${req.runId}`,
          key: req.idempotencyKey,
        },
        async () =>
          (
            await mutateRun(a, req.runId, (row) =>
              applyAction(row, {
                kind: "skip",
                stepId: stepIdOf(toState(row).journey, req.stepId),
              }),
            )
          ).wire,
      );
    }),
);

interface RunRequest extends Idem {
  runId: string;
}

export const finishOnboardingLater = api(
  { expose: true, auth: true, method: "PUT", path: "/onboarding/runs/:runId/finish-later" },
  async (req: RunRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `finishOnboardingLater:${req.runId}`,
          key: req.idempotencyKey,
        },
        async () =>
          (await mutateRun(a, req.runId, (row) => applyAction(row, { kind: "finish_later" }))).wire,
      );
    }),
);

interface PositionRequest extends Idem {
  runId: string;
  /** A step of the run's journey. */
  step: string;
}

/**
 * Resume on the step left: records `lastStep` only. The run's status, steps, answers and draft
 * never change, and a complete run ignores it. Same ownership as every other run write.
 */
export const saveOnboardingPosition = api(
  { expose: true, auth: true, method: "PUT", path: "/onboarding/runs/:runId/position" },
  async (req: PositionRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `saveOnboardingPosition:${req.runId}`,
          key: req.idempotencyKey,
        },
        () => savePosition(a, req.runId, req.step),
      );
    }),
);

// --- summary ----------------------------------------------------------------------------------

export interface JourneySummaryWire {
  journey: JourneyId;
  runId: string | null;
  status: "not_started" | "in_progress" | "complete";
  nextStep: string | null;
  /** Open the journey before the home screen (a new account's run, not deferred). */
  autoOpen: boolean;
  /**
   * Steps finished, INCLUDING skipped ones (`completed + skipped`). Kept for the mobile cards;
   * new callers read `completed` and `skipped`, because a skipped step is not done.
   */
  done: number;
  /** Steps completed (not skipped). */
  completed: number;
  /** Steps skipped ("later"). */
  skipped: number;
  total: number;
  /** Personal / academy: security was put off ("I'll do it later") — show the reminder item. */
  securityReminder: boolean;
}

export interface OnboardingSummaryWire {
  personal: JourneySummaryWire;
  /** Null unless the caller may set the academy up (`settings.tenant.edit`). */
  academy: JourneySummaryWire | null;
  /**
   * Spec 057 §6.3, the app's per-persona first run. `steps` are the ones the caller's roles call
   * for; `done` / `total` count those only. Auto-opens for a member who has never seen it.
   */
  arrival: ArrivalSummaryWire;
  sample: SampleStateWire;
}

export interface ArrivalSummaryWire extends JourneySummaryWire {
  steps: string[];
}

export async function arrivalSummary(
  a: AuthData & { tenantID: string },
): Promise<ArrivalSummaryWire> {
  const steps = arrivalStepsOf(a);
  const row = await withTenant(await getOrm(), a, (em) => findRun(em, a, "arrival"));
  const s = row ? toState(row) : null;
  const finished = s ? [...s.completed, ...s.skipped] : [];
  return {
    journey: "arrival",
    runId: row?.id ?? null,
    status: s?.status ?? "not_started",
    nextStep: s ? s.currentStep : (steps[0] ?? null),
    autoOpen: !s || shouldAutoOpen(s),
    done: steps.filter((x) => finished.includes(x)).length,
    completed: s ? steps.filter((x) => s.completed.includes(x)).length : 0,
    skipped: s ? steps.filter((x) => s.skipped.includes(x)).length : 0,
    total: steps.length,
    securityReminder: false,
    steps,
  };
}

export async function journeySummary(
  a: { tenantID: string; userID: string },
  journey: JourneyId,
): Promise<JourneySummaryWire> {
  const row = await withTenant(await getOrm(), a, (em) => findRun(em, a, journey));
  const total = JOURNEY_STEPS[journey].length;
  if (!row)
    return {
      journey,
      runId: null,
      status: "not_started",
      nextStep: JOURNEY_STEPS[journey][0] ?? null,
      autoOpen: false,
      done: 0,
      completed: 0,
      skipped: 0,
      total,
      securityReminder: false,
    };
  const s = toState(row);
  const security = s.answers.security;
  return {
    journey,
    runId: row.id,
    status: s.status,
    nextStep: s.currentStep,
    autoOpen: shouldAutoOpen(s),
    done: s.completed.length + s.skipped.length,
    completed: s.completed.length,
    skipped: s.skipped.length,
    total,
    securityReminder:
      // The founder's one journey (academy) carries the security step too.
      journey !== "arrival" && (s.skipped.includes("security") || security?.later === true),
  };
}

export async function summaryFor(
  a: AuthData & { tenantID: string },
): Promise<OnboardingSummaryWire> {
  const [personal, academy, arrival, sample] = await Promise.all([
    journeySummary(a, "personal"),
    can(a, "settings.tenant.edit", null) ? journeySummary(a, "academy") : Promise.resolve(null),
    arrivalSummary(a),
    sampleState(a),
  ]);
  return { personal, academy, arrival, sample };
}

export const onboardingSummary = api(
  { expose: true, auth: true, method: "GET", path: "/onboarding/summary" },
  async (): Promise<OnboardingSummaryWire> => guard(async () => summaryFor(tenantCaller())),
);

// --- analytics (row 12.14) -----------------------------------------------------------------------

interface AnalyticsRequest {
  journey: Query<string>;
}

/** `JourneyFunnel` with plain step ids (Encore's parser can't read `StepId`). */
export interface JourneyFunnelWire {
  journey: JourneyId;
  runs: number;
  notStarted: number;
  inProgress: number;
  complete: number;
  deferred: number;
  completionRate: number;
  steps: {
    stepId: string;
    type: StepType;
    reached: number;
    completed: number;
    skipped: number;
    waiting: number;
  }[];
}

/** Counts only, never who: the academy's owner / admin sees where members stop. */
export const onboardingAnalytics = api(
  { expose: true, auth: true, method: "GET", path: "/onboarding/analytics" },
  async (req: AnalyticsRequest): Promise<JourneyFunnelWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isJourneyId(req.journey))
        throw coded.invalidArgument("onboarding_unknown_journey", "unknown journey");
      if (!can(a, "settings.tenant.edit", null))
        throw coded.permissionDenied(
          "onboarding_only_academy_owner_or_admin_sees",
          "Only the academy's owner or an admin sees onboarding analytics",
        );
      const journey = req.journey;
      const rows = await withTenant(await getOrm(), a, (em) => em.find(JourneyRunRow, { journey }));
      return journeyFunnel(journey, rows.map(toState));
    }),
);
