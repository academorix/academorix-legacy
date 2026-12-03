import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";
import { MEDICAL_READ_REASONS } from "@academorix/domain";

import {
  READ_REASON_REQUIRED,
  READ_REASON_WORD,
  immunisationDue,
  needsReadReason,
  readReasonOptions,
  readReasonStep,
  readReasonValue,
} from "../medical-read-reason-model";

/** ACA-3465: the console's reason to open a medical profile (server side ACA-3500). */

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
      reasonCode: "emergency",
    });
  });

  it("lets everyone else read without a reason (the server decides what they see)", () => {
    assert.deepEqual(readReasonStep({ askFirst: false, refused: false, picked: null }), {
      step: "read",
      reasonCode: null,
    });
  });
});

const refused = (errorCode: string) =>
  Object.assign(new ApiError("failed_precondition", "refused"), { errorCode });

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

  it("words every reason under the console's medical access namespace", () => {
    for (const r of MEDICAL_READ_REASONS)
      assert.match(READ_REASON_WORD[r], /^console\.care\.medicalAccess\.reasons\./);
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
