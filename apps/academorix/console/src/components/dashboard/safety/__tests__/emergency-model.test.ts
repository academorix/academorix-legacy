import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  alertNotSent,
  alertState,
  allReachedTicked,
  closeNeedsReached,
  handoffState,
  isSafetyPath,
  isSafetySettingsPath,
  notDelivered,
  notDeliveredReasonKey,
  rollCallGroups,
  sentToast,
} from "../emergency-model";

const left = (reason: "academy_read_only" | "academy_suspended" | "cancel_failed", n = 1) =>
  Array.from({ length: n }, (_, i) => ({
    eventId: `evt_${i}` as never,
    reason,
    message: "x",
  }));

describe("sentToast", () => {
  it("says sessions were cancelled only when the server left none behind", () => {
    assert.deepEqual(sentToast({ notCancelled: [], sessionsCancelled: 2 }), {
      kind: "success",
      sessionsCancelled: 2,
    });
    // Nothing asked (or Send again of an alert that asked nothing): no "sessions cancelled".
    assert.deepEqual(sentToast({ notCancelled: [], sessionsCancelled: 0 }), {
      kind: "success",
      sessionsCancelled: 0,
    });
    assert.deepEqual(sentToast({}), { kind: "success", sessionsCancelled: 0 });
  });

  it("warns with the count, and the no-active-plan reason first", () => {
    assert.deepEqual(sentToast({ notCancelled: left("academy_read_only", 3) }), {
      kind: "warning",
      count: 3,
      reasonKey: "console.care.safety.emergency.notCancelledReadOnly",
    });
    assert.deepEqual(
      sentToast({ notCancelled: [...left("cancel_failed"), ...left("academy_read_only")] }),
      {
        kind: "warning",
        count: 2,
        reasonKey: "console.care.safety.emergency.notCancelledReadOnly",
      },
    );
  });

  it("a scheduling refusal reads as a warning, never as success", () => {
    assert.deepEqual(sentToast({ notCancelled: left("cancel_failed") }), {
      kind: "warning",
      count: 1,
      reasonKey: "console.care.safety.emergency.notCancelledFailed",
    });
  });
});

describe("alertNotSent", () => {
  it("is true only for the server's 'alert not sent' answer", () => {
    assert.equal(alertNotSent({ errorCode: "safety_alert_not_sent", code: "unavailable" }), true);
    assert.equal(alertNotSent({ errorCode: "safety_invalid_argument" }), false);
    assert.equal(alertNotSent(new Error("network")), false);
    assert.equal(alertNotSent(null), false);
  });
});

describe("alertState", () => {
  it("an alert nobody was told about is 'not sent'; a discarded one never reads as closed", () => {
    assert.equal(alertState({ closedAt: null, notifiedAt: null, discardedAt: null }), "not_sent");
    assert.equal(alertState({ closedAt: null, notifiedAt: "2026-11-14T10:00:00Z" }), "sent");
    assert.equal(
      alertState({ closedAt: "2026-11-14T11:00:00Z", notifiedAt: "2026-11-14T10:00:00Z" }),
      "closed",
    );
    assert.equal(
      alertState({
        closedAt: "2026-11-14T11:00:00Z",
        notifiedAt: null,
        discardedAt: "2026-11-14T11:00:00Z",
      }),
      "discarded",
    );
    assert.equal(alertState({ closedAt: null }), "sent");
  });
});

describe("alertState: sending and partial", () => {
  it("live for some, not yet all: 'sending'; a discarded flag never hides an alert that reached anyone", () => {
    assert.equal(
      alertState({ closedAt: null, notifiedAt: "2026-11-14T10:00:00Z", handoffCompletedAt: null }),
      "sending",
    );
    assert.equal(
      alertState({
        closedAt: null,
        notifiedAt: "2026-11-14T10:00:00Z",
        handoffCompletedAt: "2026-11-14T10:01:00Z",
      }),
      "sent",
    );
    assert.equal(
      alertState({
        closedAt: "2026-11-14T11:00:00Z",
        notifiedAt: "2026-11-14T10:00:00Z",
        discardedAt: "2026-11-14T11:00:00Z",
      }),
      "closed",
    );
  });
});

describe("alertState: asked for, nobody reached yet (ACA-2190)", () => {
  it("'sending' while the job delivers; 'not sent' again once the sweeper gave up", () => {
    const asked = "2026-11-14T10:00:00Z";
    assert.equal(
      alertState({ closedAt: null, notifiedAt: null, handoffRequestedAt: asked }),
      "sending",
    );
    assert.equal(
      alertState({
        closedAt: null,
        notifiedAt: null,
        handoffRequestedAt: asked,
        handoffGaveUpAt: "2026-11-14T11:00:00Z",
      }),
      "not_sent",
    );
    assert.equal(
      alertState({
        closedAt: "2026-11-14T10:30:00Z",
        notifiedAt: null,
        handoffRequestedAt: asked,
        discardedAt: "2026-11-14T10:30:00Z",
      }),
      "discarded",
    );
  });
});

describe("sentToast: suspended", () => {
  it("a suspended academy's sessions say so, not 'scheduling refused'", () => {
    assert.deepEqual(sentToast({ notCancelled: left("academy_suspended", 2) }), {
      kind: "warning",
      count: 2,
      reasonKey: "console.care.safety.emergency.notCancelledSuspended",
    });
  });
});

describe("rollCallGroups, handoffState, isSafetyPath", () => {
  it("puts every recipient in exactly one group", () => {
    const g = rollCallGroups([
      { ack: { status: "need_help" as const } },
      { ack: null },
      { ack: { status: "safe" as const } },
      { ack: null },
    ]);
    assert.deepEqual([g.help.length, g.pending.length, g.safe.length], [1, 2, 1]);
    const h = rollCallGroups([
      { ack: { status: "reached" } },
      { ack: { status: "safe" } },
      { ack: null },
    ]);
    assert.deepEqual(
      [h.help.length, h.pending.length, h.safe.length, h.reached.length],
      [0, 1, 1, 1],
    );
  });
  it("reads the hand-off from the server's timestamps", () => {
    assert.equal(handoffState({ notifiedAt: null }), "not_started");
    assert.equal(handoffState({}), "done");
    assert.equal(handoffState({ notifiedAt: "t" }), "done");
    assert.equal(handoffState({ notifiedAt: "t", handoffCompletedAt: null }), "in_progress");
    assert.equal(handoffState({ notifiedAt: "t", handoffCompletedAt: "t" }), "done");
  });
  it("keeps the safety screens reachable", () => {
    assert.equal(isSafetyPath("/health/emergency/emb_1"), true);
    assert.equal(isSafetyPath("/health/emergencyx"), false);
    assert.equal(isSafetyPath("/finance"), false);
    assert.equal(isSafetyPath("/health/consents"), true);
    assert.equal(isSafetyPath("/health/access-log"), true);
  });
  it("keeps registers, check-in, the desk and the visitor log reachable (ACA-3186)", () => {
    assert.equal(isSafetyPath("/attendance/registers"), true);
    assert.equal(isSafetyPath("/attendance/check-in"), true);
    assert.equal(isSafetyPath("/front-desk"), true);
    assert.equal(isSafetyPath("/front-desk/visitors"), true);
    assert.equal(isSafetyPath("/front-desk/visitors/new"), true);
    // Set-up, money and the rest of the desk stay paused.
    assert.equal(isSafetyPath("/front-desk/visitors/day-pass"), false);
    assert.equal(isSafetyPath("/front-desk/approvals"), false);
    assert.equal(isSafetyPath("/front-desk/kiosk"), false);
    assert.equal(isSafetyPath("/attendance/analytics"), false);
    assert.equal(isSafetyPath("/health/credentials"), false);
  });
  it("closes safety settings while suspended, without closing the safety screens", () => {
    assert.equal(isSafetyPath("/health/pickup"), false);
    assert.equal(isSafetySettingsPath("/health/pickup"), true);
    assert.equal(isSafetySettingsPath("/health/pickupx"), false);
    assert.equal(isSafetySettingsPath("/health/emergency"), false);
  });
});

describe("not delivered and the close confirmation (ACA-2251)", () => {
  const people = [
    { userId: "usr_a", delivery: "not_delivered" as const, deliveryReason: "no_device" as const },
    { userId: "usr_b", delivery: "not_delivered" as const, deliveryReason: "failed" as const },
    { userId: "usr_c", delivery: null },
    { userId: "usr_d" },
  ];
  it("lists only the recipients the server says were not delivered", () => {
    assert.deepEqual(
      notDelivered(people).map((r) => r.userId),
      ["usr_a", "usr_b"],
    );
  });
  it("says why, an answer without a reason reading 'delivery failed'", () => {
    assert.equal(
      notDeliveredReasonKey("no_device"),
      "console.care.safety.emergency.reasonNoDevice",
    );
    assert.equal(notDeliveredReasonKey("failed"), "console.care.safety.emergency.reasonFailed");
    assert.equal(notDeliveredReasonKey(undefined), "console.care.safety.emergency.reasonFailed");
  });
  it("enables Close only once every one is ticked", () => {
    const u = notDelivered(people);
    assert.equal(allReachedTicked(u, new Set()), false);
    assert.equal(allReachedTicked(u, new Set(["usr_a"])), false);
    assert.equal(allReachedTicked(u, new Set(["usr_a", "usr_b"])), true);
    assert.equal(allReachedTicked([], new Set()), true);
  });
  it("recognises the server's refusal", () => {
    assert.equal(
      closeNeedsReached({ errorCode: "safety_emergency_close_unconfirmed_undelivered" }),
      true,
    );
    assert.equal(closeNeedsReached({ errorCode: "safety_alert_not_sent" }), false);
    assert.equal(closeNeedsReached(null), false);
  });
});
