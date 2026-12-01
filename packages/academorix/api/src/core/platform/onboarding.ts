import type {
  ArrivalStepId,
  JourneyFunnel,
  JourneyId,
  RunStatus,
  SampleSize,
  SampleStatus,
  StepId,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/*
 * Onboarding (spec 045, `services/academorix/onboarding`): the personal journey (every member) and the
 * academy journey (the founder's first run), resumable on any device, plus "start with sample
 * data". The service records progress only: a step's settings are written by their owners'
 * hooks (each with `stepWriteKey(run, step, record)` as the idempotency key) before the step is
 * completed. Tenant and user come from the session.
 */

export type AnswerValue = string | number | boolean | readonly string[] | null;
export type Answers = Readonly<Record<string, AnswerValue>>;

export interface OnboardingDraft {
  stepId: StepId;
  answers: Answers;
  updatedAt: string;
  device: "console" | "mobile";
}

export interface JourneyRunView {
  id: string;
  journey: JourneyId;
  status: RunStatus;
  currentStep: StepId | null;
  /** The step the member last had on screen (resume); null until one is recorded. */
  lastStep: StepId | null;
  steps: readonly StepId[];
  completed: readonly StepId[];
  skipped: readonly StepId[];
  answers: Readonly<Partial<Record<StepId, Answers>>>;
  draft: OnboardingDraft | null;
  deferredAt: string | null;
  /** Open before the home screen (a new account's run that wasn't put off). */
  autoOpen: boolean;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface JourneySummary {
  journey: JourneyId;
  runId: string | null;
  status: RunStatus;
  nextStep: StepId | null;
  autoOpen: boolean;
  /** Finished steps, INCLUDING skipped ones (`completed + skipped`). A skipped step is not done. */
  done: number;
  /** Steps completed (not skipped). */
  completed: number;
  /** Steps skipped ("later"). */
  skipped: number;
  total: number;
  /** Security was put off — the settings screen shows a reminder. */
  securityReminder: boolean;
}

export interface SampleDataState {
  status: SampleStatus;
  size: Exclude<SampleSize, "none"> | null;
  loadId: string | null;
  counts: Readonly<Record<string, number>>;
  removedCounts: Readonly<Record<string, number>> | null;
  loadedAt: string | null;
  removedAt: string | null;
  error: string | null;
}

export interface OnboardingSummary {
  personal: JourneySummary;
  /** Null unless the caller may set the academy up. */
  academy: JourneySummary | null;
  /**
   * The app's per-persona first run (spec 057 §6.3): `steps` are the ones the caller's roles call
   * for, and `done` / `total` count those only. Auto-opens for a member who has never seen it.
   */
  arrival: JourneySummary & { steps: readonly ArrivalStepId[] };
  sample: SampleDataState;
}

export interface OnboardingApi {
  /** `GET /onboarding/summary` — both journeys and the sample state (gates, banners, resume). */
  onboardingSummary(): Promise<OnboardingSummary>;
  /** `POST /onboarding/runs` — the caller's run, created `not_started` the first time. */
  startOnboardingRun(input: Idempotent & { journey: JourneyId }): Promise<JourneyRunView>;
  /** `GET /onboarding/runs/:runId` */
  onboardingRun(runId: string): Promise<JourneyRunView>;
  /** `PATCH /onboarding/runs/:runId/draft` — an older envelope than the stored one is ignored. */
  saveOnboardingDraft(
    input: Idempotent & { runId: string } & OnboardingDraft,
  ): Promise<JourneyRunView>;
  /** `PUT /onboarding/runs/:runId/steps/:stepId/complete` */
  completeOnboardingStep(
    input: Idempotent & { runId: string; stepId: StepId; answers: Answers },
  ): Promise<JourneyRunView>;
  /** `PUT /onboarding/runs/:runId/steps/:stepId/skip` */
  skipOnboardingStep(
    input: Idempotent & { runId: string; stepId: StepId },
  ): Promise<JourneyRunView>;
  /**
   * `PUT /onboarding/runs/:runId/position` — record the step on screen (resume). Changes
   * `lastStep` only; a complete run ignores it; the step must belong to the run's journey.
   */
  saveOnboardingPosition(
    input: Idempotent & { runId: string; step: StepId },
  ): Promise<JourneyRunView>;
  /** `PUT /onboarding/runs/:runId/finish-later` */
  finishOnboardingLater(input: Idempotent & { runId: string }): Promise<JourneyRunView>;
  /** `GET /onboarding/sample` */
  onboardingSample(): Promise<SampleDataState>;
  /** `POST /onboarding/sample` — `none` records nothing. */
  loadOnboardingSample(input: Idempotent & { size: SampleSize }): Promise<SampleDataState>;
  /** `DELETE /onboarding/sample` */
  removeOnboardingSample(input: Idempotent): Promise<SampleDataState>;
  /**
   * `GET /onboarding/analytics?journey=` — the per-step funnel over the academy's runs of one
   * journey (row 12.14). Counts only, never who; owner / admin (`settings.tenant.edit`).
   */
  onboardingAnalytics(journey: JourneyId): Promise<JourneyFunnel>;
}

/** A sample load runs in the background (rows 20.3 / 20.14): follow it until it settles. */
export const onboardingSampleLoading = (
  sample: Pick<SampleDataState, "status"> | undefined,
): boolean => sample?.status === "loading";
