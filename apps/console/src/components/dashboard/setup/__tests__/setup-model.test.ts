import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  groupRequirements,
  nextStep,
  setupProgress,
  showSetupMode,
  type StepLike,
} from "../setup-model";

const s = (id: string, state: StepLike["state"], required = true): StepLike => ({
  id,
  state,
  required,
  link: `/x/${id}`,
});

describe("set-up progress", () => {
  it("counts done steps and open required steps", () => {
    const p = setupProgress([s("a", "done"), s("b", "in_progress"), s("c", "not_started", false)]);
    assert.deepEqual(p, { done: 1, total: 3, percent: 33, requiredOpen: 1 });
  });
  it("is zero for no steps", () => {
    assert.equal(setupProgress([]).percent, 0);
  });
});

describe("next step", () => {
  it("prefers an open required step that is not blocked", () => {
    const steps = [
      s("a", "done"),
      s("b", "blocked"),
      s("c", "not_started", false),
      s("d", "in_progress"),
    ];
    assert.equal(nextStep(steps)?.id, "d");
  });
  it("falls back to a blocked required step, then optional", () => {
    assert.equal(nextStep([s("a", "blocked"), s("b", "not_started", false)])?.id, "a");
    assert.equal(nextStep([s("a", "done"), s("b", "not_started", false)])?.id, "b");
  });
  it("is null when all are done", () => {
    assert.equal(nextStep([s("a", "done")]), null);
  });
});

describe("requirement groups", () => {
  it("splits required, optional and done", () => {
    const g = groupRequirements([
      s("a", "done"),
      s("b", "not_started"),
      s("c", "not_started", false),
    ]);
    assert.deepEqual([g.required.length, g.optional.length, g.done.length], [1, 1, 1]);
  });
});

describe("set-up mode", () => {
  it("shows only once loaded and not live", () => {
    assert.equal(showSetupMode(false, true), true);
    assert.equal(showSetupMode(true, true), false);
    assert.equal(showSetupMode(undefined, false), false);
  });
});
