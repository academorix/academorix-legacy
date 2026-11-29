import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  firstInvalidStep,
  moveStep,
  stepIsValid,
  stepOfErrors,
  type AutomationFlowState,
} from "../automation-flow-model";

const ok: AutomationFlowState = {
  audienceId: "aud_1",
  delayDays: 3,
  channelCount: 1,
  contentValid: true,
  maxDelayDays: 90,
};

describe("automation flow", () => {
  it("accepts a complete flow", () => {
    assert.equal(firstInvalidStep(ok), null);
  });
  it("flags the first broken step", () => {
    assert.equal(firstInvalidStep({ ...ok, audienceId: null }), "trigger");
    assert.equal(firstInvalidStep({ ...ok, delayDays: 91 }), "wait");
    assert.equal(firstInvalidStep({ ...ok, contentValid: false }), "message");
    assert.equal(stepIsValid("message", { ...ok, channelCount: 0 }), false);
    assert.equal(stepIsValid("wait", { ...ok, delayDays: 1.5 }), false);
  });
  it("moves within bounds", () => {
    assert.equal(moveStep("trigger", -1), "trigger");
    assert.equal(moveStep("trigger", 1), "wait");
    assert.equal(moveStep("message", 1), "message");
  });
});

it("a server field error opens the step that holds it, in flow order", () => {
  assert.equal(stepOfErrors(["name"]), null);
  assert.equal(stepOfErrors(["body", "delayDays"]), "wait");
  assert.equal(stepOfErrors(["audienceId"]), "trigger");
});
