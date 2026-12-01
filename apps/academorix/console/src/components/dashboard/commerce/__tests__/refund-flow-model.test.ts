import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  approvalRoute,
  approveControl,
  awaitsDecision,
  deadlineStrip,
  orderLoaded,
  refundCancelled,
  scopeAmount,
} from "../refund-flow-model";
import { refundDestinationOptions } from "../refund-destinations";

describe("orderLoaded (X14: never confirm with another order's amount)", () => {
  it("a picked order counts as loaded only once its refundable amount is known", () => {
    assert.equal(orderLoaded("ord_2", null), false);
    assert.equal(orderLoaded("ord_2", 4500), true);
    assert.equal(orderLoaded("ord_2", 0), true);
  });
  it("with no order picked there is nothing to wait for (the order field says what is missing)", () => {
    assert.equal(orderLoaded(null, null), true);
  });
});

describe("refundCancelled (X14: a cancelled confirm is not a failure)", () => {
  it("carries the code the flow skips, with the sentence for the person", () => {
    const e = refundCancelled("Nothing was sent.");
    assert.equal(e.code, "cancelled");
    assert.equal(e.message, "Nothing was sent.");
    assert.ok(e instanceof Error);
  });
});

const pending = (decide: boolean, blocker: string | null = null) => ({
  status: "pending_approval" as const,
  resolution: null,
  can: { decide, blocker },
});

describe("scopeAmount", () => {
  it("full sends what is still refundable, part sends what was typed", () => {
    assert.equal(scopeAmount("full", 5000, 1200), 5000);
    assert.equal(scopeAmount("part", 5000, 1200), 1200);
    assert.equal(scopeAmount("part", 5000, null), null);
  });
});

describe("approvalRoute", () => {
  it("needs a second person only above the threshold, as the server does", () => {
    assert.equal(approvalRoute(10_000, 10_000), "direct");
    assert.equal(approvalRoute(10_001, 10_000), "second");
  });
  it("never guesses when the threshold or the amount is missing", () => {
    assert.equal(approvalRoute(500, null), "unknown");
    assert.equal(approvalRoute(null, 10_000), "unknown");
    assert.equal(approvalRoute(0, 10_000), "unknown");
  });
});

describe("approveControl: the requester can never approve", () => {
  it("is disabled with the server's reason when the server says no", () => {
    assert.deepEqual(approveControl(pending(false, "You asked for this refund."), true), {
      state: "disabled",
      reason: "You asked for this refund.",
    });
  });
  it("is disabled with no reason text when the server gave none", () => {
    assert.deepEqual(approveControl(pending(false), true), { state: "disabled", reason: null });
  });
  it("is enabled only when the server allows it", () => {
    assert.deepEqual(approveControl(pending(true), true), { state: "enabled" });
  });
  it("is absent without the role, and for a refund nobody waits on", () => {
    assert.deepEqual(approveControl(pending(true), false), { state: "none" });
    assert.deepEqual(
      approveControl(
        { status: "processed", resolution: null, can: { decide: true, blocker: null } },
        true,
      ),
      { state: "none" },
    );
  });
  it("a failed refund still waits until it is settled", () => {
    assert.equal(awaitsDecision({ status: "failed", resolution: null }), true);
    assert.equal(awaitsDecision({ status: "failed", resolution: "closed" }), false);
  });
});

describe("deadlineStrip", () => {
  const window = { openedAt: "2026-11-01T00:00:00Z", dueBy: "2026-11-11T00:00:00Z" };
  const mid = Date.parse("2026-11-06T00:00:00Z");
  it("says days from two days up and hours below", () => {
    assert.deepEqual(deadlineStrip({ hoursLeft: 120, urgency: "ok" }, window, mid), {
      kind: "days",
      count: 5,
      tone: "default",
      elapsed: 0.5,
    });
    assert.equal(deadlineStrip({ hoursLeft: 30, urgency: "urgent" }, window, mid).kind, "hours");
  });
  it("overdue is a full danger bar; closed is quiet", () => {
    const o = deadlineStrip({ hoursLeft: -4, urgency: "overdue" }, window, mid);
    assert.equal(o.kind, "overdue");
    assert.equal(o.tone, "danger");
    assert.equal(o.elapsed, 1);
    assert.equal(deadlineStrip({ hoursLeft: 9, urgency: "closed" }, window, mid).kind, "closed");
  });
});

describe("deadlineStrip with a clock past the fetch", () => {
  const window = { openedAt: "2026-11-01T00:00:00Z", dueBy: "2026-11-11T00:00:00Z" };
  it("never reads more time than is left now", () => {
    const late = Date.parse("2026-11-10T00:00:00Z");
    const s = deadlineStrip({ hoursLeft: 120, urgency: "ok" }, window, late);
    assert.equal(s.kind, "hours");
    assert.equal(s.count, 24);
  });
  it("is never overdue while time is left: 40 minutes reads one hour (no flooring)", () => {
    const close = Date.parse("2026-11-10T23:20:00Z");
    const s = deadlineStrip({ hoursLeft: 1, urgency: "urgent" }, window, close);
    assert.equal(s.kind, "hours");
    assert.equal(s.count, 1);
    assert.equal(s.tone, "danger");
  });
  it("keeps the server's urgency as the tone", () => {
    assert.equal(
      deadlineStrip({ hoursLeft: 30, urgency: "soon" }, window, Date.parse("2026-11-06T00:00:00Z"))
        .tone,
      "warning",
    );
  });
  it("turns overdue when the due time has passed", () => {
    const after = Date.parse("2026-11-12T00:00:00Z");
    assert.equal(deadlineStrip({ hoursLeft: 5, urgency: "urgent" }, window, after).kind, "overdue");
  });
});

describe("approvalRoute guards", () => {
  it("is unknown for a NaN amount or threshold", () => {
    assert.equal(approvalRoute(Number.NaN, 1000), "unknown");
    assert.equal(approvalRoute(500, Number.NaN), "unknown");
  });
});

describe("refund destinations by how it was paid", () => {
  it("offers the card only when a card payment exists", () => {
    assert.deepEqual(refundDestinationOptions(0, null), ["original", "wallet"]);
    assert.deepEqual(refundDestinationOptions(100, 0), ["original", "card", "wallet"]);
  });
});
