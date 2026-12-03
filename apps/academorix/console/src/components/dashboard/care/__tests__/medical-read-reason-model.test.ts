import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";
import { MEDICAL_READ_REASONS } from "@academorix/domain";

import {
  READ_REASON_OPTIONS,
  READ_REASON_WORD,
  needsReadReason,
} from "../medical-read-reason-model";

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
