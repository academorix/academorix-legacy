import {
  arrivalStepsFor,
  isStepOf,
  JOURNEY_STEPS,
  newArrivalRun,
  newRun,
  reduceRun,
  RunTransitionError,
  shouldAutoOpen,
  type DraftEnvelope,
  type ArrivalStepId,
  type JourneyId,
  type Role,
  type RunAction,
  type RunState,
  type RunStatus,
  type StepAnswers,
  type StepId,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/core";
import { LockMode } from "@mikro-orm/core";

import type { AuthData } from "../../lib/auth-data";
import { can } from "../../lib/authz";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { JourneyRunRow, type JourneyRun } from "./entities";
import { getOrm } from "./orm";
import { coded } from "../../lib/errors";

/*
 * Journey runs: load-or-create, access, the domain reducer applied under a row lock, and the
 * wire shape. Personal and arrival runs belong to (tenant, user) and only that user reads or
 * writes them;
 * the academy run belongs to the tenant and needs `settings.tenant.edit`. Anything else is
 * `not_found` (no existence leak).
 */

export type AnswerValue = string | number | boolean | string[] | null;
export type AnswersWire = Record<string, AnswerValue>;

export interface DraftWire {
  stepId: string;
  answers: AnswersWire;
  updatedAt: string;
  device: "console" | "mobile";
}

export interface JourneyRunWire {
  id: string;
  journey: JourneyId;
  status: RunStatus;
  currentStep: string | null;
  /** The step the member last had on screen (resume); null until one is recorded. */
  lastStep: string | null;
  /** The journey's steps, in order. */
  steps: string[];
  completed: string[];
  skipped: string[];
  /** Finished steps' answers, by step id. */
  answers: Record<string, AnswersWire>;
  draft: DraftWire | null;
  deferredAt: string | null;
  autoOpen: boolean;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

/** Answers must stay small and plain: no credential-like keys, ≤ 50 keys, ≤ 16 KB. */
const SECRETISH = /(password|passcode|secret|token|otp|backupcodes?|cardnumber|iban|cvc|cvv|pin)$/i;
const MAX_ANSWER_BYTES = 16_384;
export function assertSafeAnswers(answers: AnswersWire): void {
  const keys = Object.keys(answers);
  if (keys.length > 50)
    throw coded.invalidArgument(
      "onboarding_too_many_answers_for_one_step",
      "Too many answers for one step",
    );
  for (const k of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(k))
      throw coded.invalidArgument("onboarding_invalid_answer_key", "Invalid answer key");
    if (SECRETISH.test(k))
      throw coded.invalidArgument(
        "onboarding_never_stores_credentials_or_payment_details",
        "Onboarding never stores credentials or payment details",
      );
    const v = answers[k];
    if (Array.isArray(v) && (v.length > 100 || v.some((x) => typeof x !== "string")))
      throw coded.invalidArgument("onboarding_invalid_answer_list", "Invalid answer list");
  }
  if (JSON.stringify(answers).length > MAX_ANSWER_BYTES)
    throw coded.invalidArgument("onboarding_answers_are_too_large", "Answers are too large");
}

export function stepIdOf(journey: JourneyId, step: string): StepId {
  if (!isStepOf(journey, step))
    throw coded.invalidArgument(
      "onboarding_that_step_is_not_part",
      "That step isn't part of this journey",
    );
  return step;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toState(row: JourneyRun): RunState {
  return {
    journey: row.journey as JourneyId,
    status: row.status as RunStatus,
    currentStep: (row.currentStep as StepId | null) ?? null,
    completed: row.completedSteps,
    skipped: row.skippedSteps,
    answers: row.answers,
    draft: row.draft ?? null,
    deferredAt: iso(row.deferredAt),
  };
}

export function toWire(row: JourneyRun): JourneyRunWire {
  const s = toState(row);
  return {
    id: row.id,
    journey: s.journey,
    status: s.status,
    currentStep: s.currentStep,
    lastStep: row.lastStep ?? null,
    steps: [...JOURNEY_STEPS[s.journey]],
    completed: [...s.completed],
    skipped: [...s.skipped],
    answers: row.answers as Record<string, AnswersWire>,
    draft: (row.draft as DraftWire | null) ?? null,
    deferredAt: s.deferredAt,
    autoOpen: shouldAutoOpen(s),
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Personal and arrival runs are per member; the academy run is the tenant's. */
const perUser = (journey: string) => journey === "personal" || journey === "arrival";

/** The arrival steps the caller's grants call for (presentation; each screen re-checks). */
export const arrivalStepsOf = (a: Pick<AuthData, "grants" | "permissions">): ArrivalStepId[] =>
  arrivalStepsFor({
    roles: a.grants.flatMap((g) => (g.role ? [g.role as Role] : [])),
    permissions: a.permissions,
  });

function assertAccess(a: AuthData, row: JourneyRun): void {
  const ok = perUser(row.journey) ? row.userId === a.userID : can(a, "settings.tenant.edit", null);
  if (!ok) throw coded.notFound("onboarding_journey_run_not_found", "journey run not found");
}

export function assertMayStart(a: AuthData, journey: JourneyId): void {
  if (journey === "academy" && !can(a, "settings.tenant.edit", null))
    throw coded.permissionDenied(
      "onboarding_only_academy_owner_or_admin_sets",
      "Only the academy's owner or an admin sets the academy up",
    );
}

const ownerFilter = (a: { userID: string }, journey: JourneyId) =>
  perUser(journey) ? { journey, userId: a.userID } : { journey, userId: null };

export async function findRun(
  em: EntityManager,
  a: { userID: string },
  journey: JourneyId,
): Promise<JourneyRun | null> {
  return em.findOne(JourneyRunRow, ownerFilter(a, journey));
}

/** The caller's run for `journey`, created `not_started` if there is none. */
export async function startRun(a: AuthData & { tenantID: string }, journey: JourneyId) {
  assertMayStart(a, journey);
  const orm = await getOrm();
  return retryOnConflict(() =>
    withTenant(orm, a, async (em) => {
      const existing = await findRun(em, a, journey);
      if (existing) return toWire(existing);
      const now = new Date();
      const init = journey === "arrival" ? newArrivalRun(arrivalStepsOf(a)) : newRun(journey);
      const row = em.create(JourneyRunRow, {
        id: newPublicId("onboardingRun"),
        tenantId: a.tenantID,
        userId: perUser(journey) ? a.userID : null,
        journey,
        status: "not_started",
        currentStep: init.currentStep,
        lastStep: null,
        completedSteps: [],
        skippedSteps: [...init.skipped],
        answers: {},
        draft: null,
        deferredAt: null,
        startedAt: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
      return toWire(row);
    }),
  );
}

export async function readRun(a: AuthData & { tenantID: string }, runId: string) {
  return withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOne(JourneyRunRow, { id: runId });
    if (!row) throw coded.notFound("onboarding_journey_run_not_found", "journey run not found");
    assertAccess(a, row);
    return toWire(row);
  });
}

/**
 * Record the step on screen. Touches `lastStep` only: status, steps, answers, draft, `deferredAt`
 * and `updatedAt` stay as they were. A complete run ignores it (returned unchanged), as drafts do.
 */
export async function savePosition(
  a: AuthData & { tenantID: string },
  runId: string,
  step: string,
): Promise<JourneyRunWire> {
  return withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOne(
      JourneyRunRow,
      { id: runId },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!row) throw coded.notFound("onboarding_journey_run_not_found", "journey run not found");
    assertAccess(a, row);
    const stepId = stepIdOf(row.journey as JourneyId, step);
    if (row.status !== "complete" && row.lastStep !== stepId) {
      row.lastStep = stepId;
      await em.flush();
    }
    return toWire(row);
  });
}

/** Lock the run, check access, apply `change`, persist. */
export async function mutateRun(
  a: AuthData & { tenantID: string },
  runId: string,
  change: (row: JourneyRun, em: EntityManager) => RunState | null,
): Promise<{ wire: JourneyRunWire; before: RunStatus }> {
  return withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOne(
      JourneyRunRow,
      { id: runId },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!row) throw coded.notFound("onboarding_journey_run_not_found", "journey run not found");
    assertAccess(a, row);
    const before = row.status as RunStatus;
    const next = change(row, em);
    if (next) {
      const now = new Date();
      row.status = next.status;
      row.currentStep = next.currentStep;
      row.completedSteps = [...next.completed];
      row.skippedSteps = [...next.skipped];
      row.answers = { ...next.answers };
      row.draft = next.draft;
      row.deferredAt = next.deferredAt ? new Date(next.deferredAt) : null;
      if (next.status !== "not_started" && !row.startedAt) row.startedAt = now;
      if (next.status === "complete" && !row.completedAt) row.completedAt = now;
      row.updatedAt = now;
      await em.flush();
    }
    return { wire: toWire(row), before };
  });
}

export function applyAction(row: JourneyRun, action: RunAction): RunState {
  try {
    return reduceRun(toState(row), action);
  } catch (e) {
    if (e instanceof RunTransitionError)
      throw coded.invalidArgument("onboarding_invalid_argument", e.message);
    throw e;
  }
}

/** Newest wins: an older envelope (another device's stale write) is ignored, not an error. */
export function applyDraft(row: JourneyRun, draft: DraftEnvelope): RunState | null {
  const state = toState(row);
  if (state.status === "complete") return null;
  if (state.draft && Date.parse(state.draft.updatedAt) >= Date.parse(draft.updatedAt)) return null;
  return {
    ...state,
    draft,
    status: "in_progress",
    deferredAt: null,
  };
}

export const asAnswers = (a: AnswersWire): StepAnswers => a;
