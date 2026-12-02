import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextPanel } from "../panel-model";

describe("panel slot exclusivity", () => {
  it("opens one panel", () => {
    assert.equal(nextPanel(null, { type: "open", id: "help" }), "help");
  });

  it("opening another replaces the open one", () => {
    assert.equal(nextPanel("help", { type: "open", id: "assistant" }), "assistant");
  });

  it("toggling the open one closes it, toggling another switches", () => {
    assert.equal(nextPanel("activity", { type: "toggle", id: "activity" }), null);
    assert.equal(nextPanel("activity", { type: "toggle", id: "help" }), "help");
  });

  it("close empties the slot", () => {
    assert.equal(nextPanel("assistant", { type: "close" }), null);
  });
});
