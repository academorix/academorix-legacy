// Academorix file contract:
// Purpose: pins the Assistant hand-off strip's label and phase rules (R1-29, board `AiHandoff`).
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HANDOFF_LABEL_MAX, handoffCanStop, handoffLabel, handoffPhase } from "../handoff-model.ts";

describe("handoffLabel", () => {
  it("keeps one trimmed line", () => {
    assert.equal(handoffLabel("  5 overdue\n invoices "), "5 overdue invoices");
  });

  it("treats an empty label as no hand-off", () => {
    assert.equal(handoffLabel(""), null);
    assert.equal(handoffLabel("   "), null);
    assert.equal(handoffLabel(null), null);
    assert.equal(handoffLabel(undefined), null);
  });

  it("ends a long label in an ellipsis within the limit", () => {
    const out = handoffLabel("a".repeat(200));
    assert.ok(out);
    assert.equal(out.length, HANDOFF_LABEL_MAX);
    assert.ok(out.endsWith("…"));
  });
});

describe("handoffPhase", () => {
  it("waits until the panel starts the turn", () => {
    assert.equal(handoffPhase(null), "waiting");
    assert.equal(handoffPhase(undefined), "waiting");
  });

  it("works while the turn streams", () => {
    assert.equal(handoffPhase({ status: "streaming" }), "working");
    assert.equal(handoffPhase({ status: "paused" }), "working");
  });

  it("hands back a draft to confirm before anything else", () => {
    assert.equal(handoffPhase({ status: "paused", approval: { token: "t" } }), "needsApproval");
    assert.equal(
      handoffPhase({ status: "paused", approval: { token: "t" }, ask: { q: 1 } }),
      "needsApproval",
    );
  });

  it("waits for the person's answer to its one question", () => {
    assert.equal(handoffPhase({ status: "paused", ask: { q: 1 } }), "needsAnswer");
  });

  it("is ready when the turn is done", () => {
    assert.equal(handoffPhase({ status: "done" }), "ready");
  });

  it("is stopped when the turn failed or was cancelled, whatever it held", () => {
    assert.equal(handoffPhase({ status: "failed" }), "stopped");
    assert.equal(handoffPhase({ status: "cancelled", approval: { token: "t" } }), "stopped");
  });
});

describe("handoffCanStop", () => {
  it("offers Stop only while the hand-off runs", () => {
    assert.equal(handoffCanStop("working"), true);
    assert.equal(handoffCanStop("needsAnswer"), true);
    assert.equal(handoffCanStop("needsApproval"), true);
    assert.equal(handoffCanStop("waiting"), false);
    assert.equal(handoffCanStop("ready"), false);
    assert.equal(handoffCanStop("stopped"), false);
  });
});
