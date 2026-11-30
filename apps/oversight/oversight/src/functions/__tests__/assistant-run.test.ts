import assert from "node:assert/strict";
import { test } from "node:test";

import type { AssistantRun } from "@academorix/oversight-api";

import {
  applyRun,
  canStop,
  isBusy,
  limitEnd,
  limitLeft,
  needsPolling,
  phaseOf,
  writtenBlocks,
} from "../assistant-run.function.ts";

const run = (state: AssistantRun["state"], over: Partial<AssistantRun> = {}) =>
  ({ runId: "r1", state, blocks: [], lookingAt: [], startedAt: "x", ...over }) as AssistantRun;
const turn = (over: Record<string, unknown> = {}) => ({
  runId: null as string | null,
  run: null as AssistantRun | null,
  answer: null,
  ...over,
});

test("a turn is starting until its run exists, then follows the run's state", () => {
  assert.equal(phaseOf(turn()), "starting");
  assert.equal(phaseOf(turn({ runId: "r1" })), "running");
  assert.equal(phaseOf(turn({ runId: "r1", run: run("answered") })), "answered");
  assert.equal(phaseOf(turn({ runId: "r1", run: run("refused") })), "refused");
  assert.equal(phaseOf(turn({ runId: "r1", run: run("stopped") })), "stopped");
  assert.equal(phaseOf(turn({ runId: "r1", run: run("failed") })), "failed");
});

test("a run is read again while it is made or running, and not once it is final", () => {
  assert.equal(needsPolling(turn()), false);
  assert.equal(needsPolling(turn({ runId: "r1" })), true);
  assert.equal(needsPolling(turn({ runId: "r1", run: run("running") })), true);
  assert.equal(needsPolling(turn({ runId: "r1", run: run("answered") })), false);
  assert.equal(needsPolling(turn({ runId: "r1", run: run("failed") })), false);
});

test("Stop is offered only for a run that exists and is still writing", () => {
  assert.equal(canStop(turn()), false);
  assert.equal(canStop(turn({ runId: "r1" })), true);
  assert.equal(canStop(turn({ runId: "r1", run: run("running") })), true);
  assert.equal(canStop(turn({ runId: "r1", run: run("stopped") })), false);
});

test("a turn is busy while starting or running", () => {
  assert.equal(isBusy(turn()), true);
  assert.equal(isBusy(turn({ runId: "r1", run: run("running") })), true);
  assert.equal(isBusy(turn({ runId: "r1", run: run("answered") })), false);
});

test("the answer is kept when the run answered or refused, never for a stopped or failed run", () => {
  const answer = { kind: "unknown", questionId: null, text: { key: "k" } } as never;
  const answered = applyRun(turn({ runId: "r1" }), run("answered", { answer }));
  assert.equal(answered.answer, answer);
  const refused = applyRun(turn({ runId: "r1" }), run("refused", { answer }));
  assert.equal(refused.answer, answer);
  const stopped = applyRun(turn({ runId: "r1" }), run("stopped", { answer }));
  assert.equal(stopped.answer, null);
  const failed = applyRun(turn({ runId: "r1" }), run("failed"));
  assert.equal(failed.answer, null);
});

test("blocks arrive as they are written and an older snapshot never replaces a final one", () => {
  const block = { kind: "paragraph", text: { key: "a" }, sourceIds: [] } as never;
  const one = applyRun(turn({ runId: "r1" }), run("running", { blocks: [block] }));
  assert.equal(writtenBlocks(one).length, 1);
  const two = applyRun(one, run("running", { blocks: [block, block] }));
  assert.equal(writtenBlocks(two).length, 2);
  const stopped = applyRun(two, run("stopped", { blocks: [block, block] }));
  const late = applyRun(stopped, run("running", { blocks: [block] }));
  assert.equal(phaseOf(late), "stopped");
  assert.equal(writtenBlocks(late).length, 2);
});

test("a rate limit ends after the seconds the server said, or ten when it said none", () => {
  assert.equal(limitEnd(1000, 7), 8000);
  assert.equal(limitEnd(1000, 0.2), 2000);
  assert.equal(limitEnd(1000, undefined), 11_000);
  assert.equal(limitLeft(8000, 1000), 7);
  assert.equal(limitLeft(8000, 7500), 1);
  assert.equal(limitLeft(8000, 9000), 0);
});
