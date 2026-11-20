/*
 * Set-up mode, pure (R1-45): what the strip, the floating guide, Home before go-live and the
 * Requirements page read out of the server's readiness answer (`GET /tenancy/readiness`). Nothing
 * here decides readiness; it only counts and orders what the server sent.
 */

export type StepState = "not_started" | "in_progress" | "done" | "blocked";

export interface StepLike {
  id: string;
  state: StepState;
  required: boolean;
  link: string;
}

export interface SetupProgress {
  done: number;
  total: number;
  /** Whole percent, 0 to 100; 0 when there are no steps. */
  percent: number;
  requiredOpen: number;
}

export function setupProgress(steps: readonly StepLike[]): SetupProgress {
  const total = steps.length;
  const done = steps.filter((s) => s.state === "done").length;
  return {
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    requiredOpen: steps.filter((s) => s.required && s.state !== "done").length,
  };
}

/**
 * The next step to do: the first open required step that is not waiting on another one, then the
 * first open required step, then the first open optional one. null when everything is done.
 */
export function nextStep<T extends StepLike>(steps: readonly T[]): T | null {
  const open = steps.filter((s) => s.state !== "done");
  return (
    open.find((s) => s.required && s.state !== "blocked") ??
    open.find((s) => s.required) ??
    open.find((s) => s.state !== "blocked") ??
    open[0] ??
    null
  );
}

/** The Requirements page's groups: what blocks go-live, then what is optional, then what is done. */
export function groupRequirements<T extends StepLike>(
  steps: readonly T[],
): { required: T[]; optional: T[]; done: T[] } {
  return {
    required: steps.filter((s) => s.required && s.state !== "done"),
    optional: steps.filter((s) => !s.required && s.state !== "done"),
    done: steps.filter((s) => s.state === "done"),
  };
}

/** Set-up mode shows only to people who manage the academy, and only until it is live. */
export const showSetupMode = (live: boolean | undefined, loaded: boolean): boolean =>
  loaded && live === false;
