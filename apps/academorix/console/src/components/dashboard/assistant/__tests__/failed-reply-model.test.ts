import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AI_TURN_BUDGET_MESSAGE,
  applyError,
  applyFrame,
  attachmentRefusalView,
  newTurn,
  type AiFailure,
  type Turn,
} from "@academorix/api";

import { failedReply } from "../failed-reply-model";

const asked = () =>
  newTurn(1, "Who missed Saturday?", {
    about: { kind: null, label: null },
    capability: null,
    subjectId: null,
  });

const written = (text: string): Turn => applyFrame(asked(), { t: "delta", turnId: "t1", text }, 0);

const failWith = (turn: Turn, code: string, message = ""): Turn =>
  applyError(turn, { code, message, open: false }, 0);

test("partial text then a provider error: the text, the stopped notice and Try again", () => {
  const turn = failWith(written("Two players missed Saturday:\n- Omar"), "unavailable");
  assert.deepEqual(failedReply(turn), {
    failure: "generic",
    partial: "Two players missed Saturday:\n- Omar",
    retry: true,
  });
});

test("partial text then a rate limit keeps the text and offers Try again", () => {
  const turn = failWith(written("Two players"), "resource_exhausted", "Too many requests");
  assert.deepEqual(failedReply(turn), { failure: "rate", partial: "Two players", retry: true });
});

test("no partial text keeps today's view: the failure line and Try again, no stopped notice", () => {
  const turn = failWith(asked(), "unavailable");
  assert.deepEqual(failedReply(turn), { failure: "generic", partial: "", retry: true });
  const blank = failWith(written("   \n"), "unavailable");
  assert.equal(failedReply(blank).partial, "");
});

test("a budget stop never offers Try again, with or without partial text", () => {
  const stop = failWith(asked(), "resource_exhausted", AI_TURN_BUDGET_MESSAGE);
  assert.deepEqual(failedReply(stop), { failure: "budget", partial: "", retry: false });
  const stopAfterText = failWith(written("Two players"), "unavailable", AI_TURN_BUDGET_MESSAGE);
  assert.deepEqual(failedReply(stopAfterText), {
    failure: "budget",
    partial: "Two players",
    retry: false,
  });
});

test("the credit cap and settings failures keep their own rules: no Try again", () => {
  const noRetry: readonly AiFailure[] = ["cap", "off", "notConfigured", "denied", "unavailable"];
  for (const failure of noRetry) {
    const turn: Turn = { ...written("Two players"), status: "failed", failure };
    assert.equal(failedReply(turn).retry, false, failure);
    assert.equal(failedReply(turn).partial, "Two players", failure);
  }
});

test("a refusal of the files stays the panel's own notice: no partial answer", () => {
  const refused: Turn = {
    ...written("Two players"),
    status: "failed",
    failure: "generic",
    attachmentRefusal: "type",
  };
  assert.ok(attachmentRefusalView(refused, { size: (n) => `${n}`, percent: (n) => `${n}` }));
  assert.equal(failedReply(refused).partial, "");
});

test("a saved conversation's answer that was not kept shows no partial text", () => {
  const turn: Turn = { ...written("Two"), status: "failed", failure: "generic", notKept: true };
  assert.equal(failedReply(turn).partial, "");
});
