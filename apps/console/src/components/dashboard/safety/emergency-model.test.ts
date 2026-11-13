import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { alertNotSent, sentToast } from "./emergency-model";

const left = (reason: "academy_read_only" | "cancel_failed", n = 1) =>
  Array.from({ length: n }, (_, i) => ({
    eventId: `evt_${i}` as never,
    reason,
    message: "x",
  }));

describe("sentToast", () => {
  it("says sessions were cancelled only when the server left none behind", () => {
    assert.deepEqual(sentToast({ notCancelled: [] }, true), {
      kind: "success",
      sessionsCancelled: true,
    });
    assert.deepEqual(sentToast({}, true), { kind: "success", sessionsCancelled: true });
    assert.deepEqual(sentToast({}, false), { kind: "success", sessionsCancelled: false });
  });

  it("warns with the count, and the no-active-plan reason first", () => {
    assert.deepEqual(sentToast({ notCancelled: left("academy_read_only", 3) }, true), {
      kind: "warning",
      count: 3,
      reasonKey: "console.care.safety.emergency.notCancelledReadOnly",
    });
    assert.deepEqual(
      sentToast({ notCancelled: [...left("cancel_failed"), ...left("academy_read_only")] }, true),
      {
        kind: "warning",
        count: 2,
        reasonKey: "console.care.safety.emergency.notCancelledReadOnly",
      },
    );
  });

  it("a scheduling refusal reads as a warning, never as success", () => {
    assert.deepEqual(sentToast({ notCancelled: left("cancel_failed") }, true), {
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
