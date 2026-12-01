/*
 * When a setup may call the console "ready" after a load, and what it may retry (ACA-2236).
 *
 * The console decides whether to open the member's onboarding journey from
 * `GET /onboarding/summary` (apps/academorix/console/src/components/onboarding/journey-gate.tsx), so a setup
 * that puts the journey off must see that answer before it looks at the URL. Under CI load the
 * backend can take well over a test's own 60 s to answer it, so the setups wait on it with their
 * own budget, here, instead of the per-test timeout.
 *
 * Retrying is limited to what is safe: loading `/` again is a plain GET and changes nothing, so a
 * slow (no answer in time) or overloaded (5xx, 429) summary is retried while the budget lasts. Any
 * other answer (401, 403, 404 …) means the session or the route is wrong, and a reload would only
 * hide that, so it fails at once.
 * Pure, no Playwright import: unit-tested by console-ready-policy.unit.mjs.
 */

/** Everything a setup may spend on making the console ready, across all its loads. */
export const READY_BUDGET_MS = 240_000;
/** One load of `/` waiting for its summary answer; the rest of the budget goes to the next load. */
export const LOAD_WAIT_MS = 90_000;
/** The setup test's own timeout: sign-in plus READY_BUDGET_MS plus the steps after it. */
export const SETUP_TIMEOUT_MS = 360_000;
/**
 * After the summary answered, the gate's hop to `/onboarding/…` is a client-side navigation (no
 * request), so a short bound tells "the journey opened" from "it did not".
 */
export const GATE_HOP_MS = 5_000;
/** One UI step of the setup once the console is ready (a click's write, the shell showing). */
export const STEP_MS = 60_000;

/** What one load produced: the summary's HTTP status, or no answer before its wait ran out. */
export type LoadOutcome = { kind: "answered"; status: number } | { kind: "no-answer" };

export type LoadVerdict = "ready" | "retry" | "fail";

/** Whether this load proved the console ready, may be retried with a fresh load, or must fail. */
export function judgeLoad(outcome: LoadOutcome): LoadVerdict {
  if (outcome.kind === "no-answer") return "retry";
  const { status } = outcome;
  if (status >= 200 && status < 300) return "ready";
  if (status >= 500 || status === 429 || status === 408) return "retry";
  return "fail";
}

/** How long the next load may wait: the per-load wait, cut to what is left of the budget. */
export function nextWaitMs(deadline: number, now: number): number {
  return Math.max(0, Math.min(LOAD_WAIT_MS, deadline - now));
}

/** The summary route, whatever the API origin or query string. */
export function isSummaryUrl(url: string): boolean {
  try {
    return new URL(url).pathname.endsWith("/onboarding/summary");
  } catch {
    return false;
  }
}

function describe(outcome: LoadOutcome): string {
  return outcome.kind === "no-answer" ? "no answer" : `HTTP ${outcome.status}`;
}

/** The error a setup fails with: what it waited for, for how long, and what it saw. */
export function readinessError(who: string, outcomes: readonly LoadOutcome[], spentMs: number) {
  const last = outcomes.at(-1);
  const seen = outcomes.map(describe).join(", ") || "nothing";
  const why =
    last && judgeLoad(last) === "fail"
      ? `it answered ${describe(last)}, which a reload cannot fix (is the session signed in?)`
      : "the backend is too slow or down";
  return new Error(
    `console not ready for ${who}: waited ${Math.round(spentMs / 1000)} s over ${outcomes.length} ` +
      `load(s) of / for GET /onboarding/summary to answer 2xx (the answer the console's onboarding ` +
      `gate decides on); saw ${seen}; ${why}.`,
  );
}
