import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";
import { HttpApiError } from "@academorix/api/http";

import { UPLOADS_UNAVAILABLE_KEY, uploadFailure } from "../upload-failure";

/* ACA-2192: the dropzone maps "no scanner here" to its own plain row, never a failed upload. */

describe("uploadFailure", () => {
  it("maps files_scanning_unavailable to the unavailable row (no retry, catalogue sentence)", () => {
    const e = new HttpApiError(
      "failed_precondition",
      "Uploads aren't available yet. You can carry on without one.",
      [],
      "failed_precondition",
      400,
      "files_scanning_unavailable",
    );
    assert.deepEqual(uploadFailure(e), { phase: "unavailable", error: null });
    assert.equal(UPLOADS_UNAVAILABLE_KEY, "error.code.files_scanning_unavailable");
  });

  it("keeps every other failure a failed row with the server's words", () => {
    assert.deepEqual(uploadFailure(new ApiError("invalid_argument", "Too big")), {
      phase: "failed",
      error: "Too big",
    });
    assert.deepEqual(uploadFailure(new Error("boom")), { phase: "failed", error: null });
  });
});
