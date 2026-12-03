import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";
import { MEDICAL_READ_REASONS } from "@academorix/domain";

import {
  READ_REASON_OPTIONS,
  READ_REASON_REQUIRED,
  READ_REASON_WORD,
  immunisationDue,
  needsReadReason,
  readReasonOptions,
  readReasonStep,
  readReasonValue,
} from "../medical-read-reason-model";

/**
 * The console's reason to open a child's medical record: the session card's reason step
 * (ACA-3500 / ACA-3960) and the medical page's profile reason step (ACA-3465) share one model.
 */

/** An API error as the live client throws it, with its stable code. */
const refused = (errorCode: string) =>
  Object.assign(new ApiError("failed_precondition", "refused"), { errorCode });

describe("console medical read reason (ACA-3500 / ACA-3960)", () => {
  it("asks only when the server refuses for a missing reason", () => {
    assert.equal(needsReadReason(refused("medical_read_reason_required")), true);
    assert.equal(needsReadReason(refused("medical_athlete_not_found")), false);
    assert.equal(needsReadReason(new Error("network")), false);
    assert.equal(needsReadReason(null), false);
  });

  it("offers every listed reason in the server's order, each worded", () => {
    assert.deepEqual([...READ_REASON_OPTIONS], [...MEDICAL_READ_REASONS]);
    for (const r of MEDICAL_READ_REASONS)
      assert.match(READ_REASON_WORD[r], /^console\.medicalReason\.reasons\./);
  });
});

describe("readReasonStep", () => {
  it("asks medical staff before the first read", () => {
    assert.deepEqual(readReasonStep({ askFirst: true, refused: false, picked: null }), {
      step: "ask",
    });
  });

  it("asks again when the server refused for a missing reason", () => {
    assert.deepEqual(readReasonStep({ askFirst: false, refused: true, picked: null }), {
      step: "ask",
    });
  });

  it("reads with the picked reason", () => {
    assert.deepEqual(readReasonStep({ askFirst: true, refused: true, picked: "emergency" }), {
      step: "read",
      reasonKind: "emergency",
    });
  });

  it("lets everyone else read without a reason (the server decides what they see)", () => {
    assert.deepEqual(readReasonStep({ askFirst: false, refused: false, picked: null }), {
      step: "read",
      reasonKind: null,
    });
  });
});

describe("needsReadReason", () => {
  it("is the server's refusal code only", () => {
    assert.equal(needsReadReason(refused(READ_REASON_REQUIRED)), true);
    assert.equal(needsReadReason(refused("medical_read_reason_unknown")), false);
    assert.equal(needsReadReason(new ApiError("not_found", "gone")), false);
    assert.equal(needsReadReason({ errorCode: READ_REASON_REQUIRED }), false);
    assert.equal(needsReadReason(null), false);
    assert.equal(needsReadReason(undefined), false);
  });
});

describe("readReasonValue", () => {
  it("keeps a listed reason and drops anything else", () => {
    assert.equal(readReasonValue("pre_session_check"), "pre_session_check");
    assert.equal(readReasonValue("Console medical page"), null);
    assert.equal(readReasonValue(""), null);
    assert.equal(readReasonValue(null), null);
  });
});

describe("readReasonOptions", () => {
  it("lists every server reason once, in the server's order, in the reader's words", () => {
    const opts = readReasonOptions((k) => `w:${k}`);
    assert.deepEqual(
      opts.map((o) => o.id),
      [...MEDICAL_READ_REASONS],
    );
    for (const o of opts) assert.equal(o.label, `w:${READ_REASON_WORD[o.id]}`);
  });

  it("words the profile step with the same keys as the session card", () => {
    const opts = readReasonOptions((k) => k);
    assert.deepEqual(
      opts.map((o) => o.label),
      READ_REASON_OPTIONS.map((r) => READ_REASON_WORD[r]),
    );
  });
});

describe("immunisationDue", () => {
  const TODAY = "2026-11-17";
  it("is nothing without a next date", () => {
    assert.equal(immunisationDue({ dueOn: null }, TODAY), null);
  });
  it("is overdue once the date has passed", () => {
    assert.equal(immunisationDue({ dueOn: "2026-11-16" }, TODAY), "overdue");
  });
  it("is due soon from today to 30 days ahead", () => {
    assert.equal(immunisationDue({ dueOn: "2026-11-17" }, TODAY), "due_soon");
    assert.equal(immunisationDue({ dueOn: "2026-12-17" }, TODAY), "due_soon");
  });
  it("is nothing further out", () => {
    assert.equal(immunisationDue({ dueOn: "2026-12-18" }, TODAY), null);
    assert.equal(immunisationDue({ dueOn: "2034-03-12" }, TODAY), null);
  });
});
