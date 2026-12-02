import type { AssistantAnswer, AssistantRun, AssistantRunState } from "@academorix/oversight-api";

/*
 * How a question to the Assistant moves, with no React (the node test runs this file as it is). A question is a
 * run the server answers block by block: `running` while it writes, then `answered` (the whole answer), `refused`
 * (it does not answer this: a child's name, outside reach, a decision only officials make; a refusal is never
 * streamed), `stopped` (the official pressed Stop: what was written stays) or `failed` (the provider could not
 * be reached). A turn of the conversation holds the run's last snapshot; this file says what the panel shows:
 *
 *   phase     starting (the run is being made), running, or the run's final state
 *   answer    the whole answer once there is one; a stopped or failed run has only the blocks written so far
 *   polling   a run is read again while it is running, and not once it is final
 *   limit     past six runs a minute the server says wait (`resource_exhausted` with `retryAfterSeconds`): the panel
 *             counts it down and asks nothing until it ends
 */

export type TurnPhase = "starting" | AssistantRunState;

export interface TurnLike {
  runId: string | null;
  run: AssistantRun | null;
  answer: AssistantAnswer | null;
}

export const isFinalState = (state: AssistantRunState): boolean => state !== "running";

export function phaseOf(turn: Pick<TurnLike, "runId" | "run">): TurnPhase {
  if (turn.run) return turn.run.state;
  return turn.runId === null ? "starting" : "running";
}

/** A turn is read again while its run is on the way: made, or running. */
export const needsPolling = (turn: Pick<TurnLike, "runId" | "run">): boolean =>
  turn.runId !== null && (turn.run === null || turn.run.state === "running");

/** Stop is offered once the run exists and is still writing. */
export const canStop = (turn: Pick<TurnLike, "runId" | "run">): boolean =>
  turn.runId !== null && phaseOf(turn) === "running";

/** A turn that holds the conversation's attention: nothing else is asked while one is being answered. */
export const isBusy = (turn: Pick<TurnLike, "runId" | "run">): boolean => {
  const phase = phaseOf(turn);
  return phase === "starting" || phase === "running";
};

/**
 * The turn after the server's latest snapshot of its run. The whole answer is kept once the run answered or
 * refused (the draft's "sent" state is written on it later); a stopped or failed run has no answer, only the
 * blocks it wrote. An older snapshot never replaces a final one.
 */
export function applyRun<T extends TurnLike>(turn: T, run: AssistantRun): T {
  if (turn.run && isFinalState(turn.run.state)) return turn;
  const final = run.state === "answered" || run.state === "refused";
  return { ...turn, run, answer: final && run.answer ? run.answer : turn.answer };
}

/** Blocks written so far, in order: what a running, stopped or failed turn shows. */
export const writtenBlocks = (turn: Pick<TurnLike, "run">) => turn.run?.blocks ?? [];

/** The instant a rate limit ends, from the seconds the server said (a default when it said none). */
export function limitEnd(nowMs: number, retryAfterSeconds: number | undefined): number {
  const seconds = retryAfterSeconds !== undefined && retryAfterSeconds > 0 ? retryAfterSeconds : 10;
  return nowMs + Math.ceil(seconds) * 1000;
}

/** Whole seconds left of a limit, never negative. */
export const limitLeft = (untilMs: number, nowMs: number): number =>
  Math.max(0, Math.ceil((untilMs - nowMs) / 1000));
