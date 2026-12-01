import type { JourneyId, OnboardingSurface, RunState, StepAnswers, StepId } from "./onboarding";
import type { Role } from "../people/people";

/*
 * Journey engine (row 12.14), on top of onboarding's Journey Runs. A journey is a definition:
 * the surfaces it runs on and its steps, each with a type and an optional condition. The engine
 * decides which steps apply to a member, how far a run has got, and the per-step funnel across a
 * tenant's runs. Pure — no I/O; `services/academorix/academy/onboarding` stores the runs.
 *
 * The step order and ids stay those of `JOURNEY_STEPS` (the reducer's forward-only rules are
 * unchanged); a definition adds what a step *is* and *when* it applies.
 */

/** What a step asks of the member — the renderer picks the screen shape from it. */
export type StepType =
  /** Pick one or more from a list (language, plan, sports). */
  | "choice"
  /** Fill fields (profile, fees). */
  | "form"
  /** Do something elsewhere and come back (passkey, sample data). */
  | "action"
  /** Read and continue; links to screens that do the work (arrival persona steps). */
  | "info";

type AnswerScalar = string | number | boolean | null;

export type StepCondition =
  | { all: readonly StepCondition[] }
  | { any: readonly StepCondition[] }
  | { not: StepCondition }
  /** The member holds any of these roles. */
  | { role: readonly Role[] }
  /** The member holds this permission. */
  | { permission: string }
  | { surface: OnboardingSurface }
  /** An earlier step's answer equals the value (array answers: contains it). */
  | { answer: { step: StepId; key: string; equals: AnswerScalar } };

export interface StepDefinition {
  id: StepId;
  type: StepType;
  /** Absent: the step always applies. */
  when?: StepCondition;
}

export interface JourneyDefinition {
  id: JourneyId;
  surfaces: readonly OnboardingSurface[];
  steps: readonly StepDefinition[];
}

/** Who is walking the journey, where, and what they answered so far. */
export interface JourneyContext {
  roles: readonly Role[];
  permissions: readonly string[];
  surface?: OnboardingSurface;
  answers?: Readonly<Partial<Record<StepId, StepAnswers>>>;
}

export const JOURNEY_DEFINITIONS: Readonly<Record<JourneyId, JourneyDefinition>> = {
  personal: {
    id: "personal",
    surfaces: ["console", "mobile"],
    steps: [
      { id: "language", type: "choice" },
      { id: "appearance", type: "choice" },
      { id: "notifications", type: "form" },
      { id: "preferences", type: "form" },
      { id: "security", type: "action" },
      /** The console welcome tour (header controls); the app has none. */
      { id: "tour", type: "info", when: { surface: "console" } },
    ],
  },
  academy: {
    id: "academy",
    surfaces: ["console"],
    steps: [
      { id: "security", type: "action" },
      { id: "plan", type: "choice" },
      { id: "profile", type: "form" },
      { id: "sports", type: "choice" },
      { id: "branding", type: "form" },
      { id: "structure", type: "form" },
      { id: "staff", type: "form" },
      { id: "fees", type: "form" },
      { id: "sample", type: "action" },
    ],
  },
  arrival: {
    id: "arrival",
    surfaces: ["mobile"],
    steps: [
      { id: "profile", type: "form" },
      { id: "children", type: "info", when: { role: ["parent_guardian"] } },
      { id: "athlete", type: "info", when: { role: ["athlete"] } },
      { id: "roster", type: "info", when: { role: ["coach", "head_coach"] } },
      {
        id: "frontDesk",
        type: "info",
        when: { any: [{ role: ["front_desk"] }, { permission: "reception.checkin" }] },
      },
    ],
  },
};

export function evaluateCondition(c: StepCondition, ctx: JourneyContext): boolean {
  if ("all" in c) return c.all.every((x) => evaluateCondition(x, ctx));
  if ("any" in c) return c.any.some((x) => evaluateCondition(x, ctx));
  if ("not" in c) return !evaluateCondition(c.not, ctx);
  if ("role" in c) return c.role.some((r) => ctx.roles.includes(r));
  if ("permission" in c) return ctx.permissions.includes(c.permission);
  if ("surface" in c) return ctx.surface === c.surface;
  const v = ctx.answers?.[c.answer.step]?.[c.answer.key];
  return Array.isArray(v)
    ? typeof c.answer.equals === "string" && v.includes(c.answer.equals)
    : v === c.answer.equals;
}

/**
 * The steps of `journey` that apply to the member, in definition order. Empty when the journey
 * doesn't run on `ctx.surface`. Presentation only — each step's screens re-check on the server.
 */
export function applicableSteps(journey: JourneyId, ctx: JourneyContext): StepId[] {
  const def = JOURNEY_DEFINITIONS[journey];
  if (ctx.surface && !def.surfaces.includes(ctx.surface)) return [];
  return def.steps.filter((s) => !s.when || evaluateCondition(s.when, ctx)).map((s) => s.id);
}

export const stepType = (journey: JourneyId, step: StepId): StepType | null =>
  JOURNEY_DEFINITIONS[journey].steps.find((s) => s.id === step)?.type ?? null;

export interface JourneyProgress {
  done: number;
  total: number;
  /** 0–100, rounded down; 100 only when every applicable step is done. */
  percent: number;
  remaining: StepId[];
}

/** Progress of a run over the steps that apply to the member (`steps`). */
export function journeyProgress(
  run: Pick<RunState, "completed" | "skipped">,
  steps: readonly StepId[],
): JourneyProgress {
  const finished = new Set<StepId>([...run.completed, ...run.skipped]);
  const remaining = steps.filter((s) => !finished.has(s));
  const done = steps.length - remaining.length;
  const percent = steps.length === 0 ? 100 : Math.floor((done * 100) / steps.length);
  return { done, total: steps.length, percent, remaining };
}

/**
 * The step a renderer shows next: the first applicable step not finished yet that comes after
 * `after` (wrapping round to an earlier one left open), or the first open step with no `after`.
 * Null when every applicable step is done.
 */
export function nextApplicableStep(
  run: Pick<RunState, "completed" | "skipped">,
  steps: readonly StepId[],
  after?: StepId,
): StepId | null {
  const { remaining } = journeyProgress(run, steps);
  const from = after ? steps.indexOf(after) : -1;
  return remaining.find((s) => steps.indexOf(s) > from) ?? remaining[0] ?? null;
}

// --- analytics ---------------------------------------------------------------------------------

export interface StepFunnel {
  stepId: StepId;
  type: StepType;
  /** Runs that got to this step: finished it, or are on it now. */
  reached: number;
  completed: number;
  skipped: number;
  /** In-progress runs currently stopped on this step. */
  waiting: number;
}

export interface JourneyFunnel {
  journey: JourneyId;
  runs: number;
  notStarted: number;
  inProgress: number;
  complete: number;
  /** In-progress runs the member put off ("Finish later"). */
  deferred: number;
  /** complete / runs, 0–100 rounded down; 0 with no runs. */
  completionRate: number;
  steps: StepFunnel[];
}

/**
 * The funnel over a tenant's runs of one journey: counts only, never who. Runs of another
 * journey are ignored. Arrival steps that don't apply to a member are recorded as skipped when
 * the run starts (`newArrivalRun`), so their `skipped` includes "not applicable".
 */
export function journeyFunnel(
  journey: JourneyId,
  runs: readonly Pick<
    RunState,
    "journey" | "status" | "currentStep" | "completed" | "skipped" | "deferredAt"
  >[],
): JourneyFunnel {
  const mine = runs.filter((r) => r.journey === journey);
  const count = (p: (r: (typeof mine)[number]) => boolean) => mine.filter(p).length;
  const complete = count((r) => r.status === "complete");
  return {
    journey,
    runs: mine.length,
    notStarted: count((r) => r.status === "not_started"),
    inProgress: count((r) => r.status === "in_progress"),
    complete,
    deferred: count((r) => r.status === "in_progress" && r.deferredAt !== null),
    completionRate: mine.length === 0 ? 0 : Math.floor((complete * 100) / mine.length),
    steps: JOURNEY_DEFINITIONS[journey].steps.map((s) => {
      const completed = count((r) => r.completed.includes(s.id));
      const skipped = count((r) => r.skipped.includes(s.id) && !r.completed.includes(s.id));
      const waiting = count((r) => r.status === "in_progress" && r.currentStep === s.id);
      return {
        stepId: s.id,
        type: s.type,
        reached: completed + skipped + waiting,
        completed,
        skipped,
        waiting,
      };
    }),
  };
}
