import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { kpiIsInteractive, kpiPhase, kpiSummary } from "../kpi-model";

describe("kpiPhase", () => {
  it("stays blank while loading until the delay has passed", () => {
    assert.equal(kpiPhase({ state: "loading", hasValue: false, delayElapsed: false }), "blank");
    assert.equal(kpiPhase({ state: "loading", hasValue: false, delayElapsed: true }), "skeleton");
  });
  it("a ready tile without a value is empty", () => {
    assert.equal(kpiPhase({ hasValue: false, delayElapsed: false }), "empty");
    assert.equal(kpiPhase({ hasValue: true, delayElapsed: false }), "value");
  });
  it("failed and no-access win over a value", () => {
    assert.equal(kpiPhase({ state: "failed", hasValue: true, delayElapsed: false }), "failed");
    assert.equal(
      kpiPhase({ state: "no-access", hasValue: true, delayElapsed: false }),
      "no-access",
    );
  });
  it("stale and offline keep the figure", () => {
    assert.equal(kpiPhase({ state: "stale", hasValue: true, delayElapsed: false }), "stale");
    assert.equal(kpiPhase({ state: "offline", hasValue: true, delayElapsed: false }), "offline");
  });
});

describe("kpiIsInteractive", () => {
  it("needs a figure and a target", () => {
    assert.equal(kpiIsInteractive("value", { href: "/x" }), true);
    assert.equal(kpiIsInteractive("value", {}), false);
    assert.equal(kpiIsInteractive("failed", { onPress: () => {} }), false);
  });
});

describe("kpiSummary", () => {
  it("drops empty parts", () => {
    assert.equal(kpiSummary(["A: 3", null, "up 2%", false, ""]), "A: 3, up 2%");
  });
});
