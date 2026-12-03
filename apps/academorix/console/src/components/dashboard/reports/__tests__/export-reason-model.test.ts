/**
 * @file export-reason-model.test.ts
 * @description Purpose: the console's export-guard presentation rules (ACA-3228): when the reason
 * dialog opens, the reason it sends and how a too-much-data refusal is read. Governing contract:
 * ../export-reason-model.ts.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";

import {
  exportAsksReason,
  exportHistoryFacts,
  namedPeople,
  reasonToSend,
  tooManyRowsOf,
} from "../export-reason-model";

describe("exportAsksReason", () => {
  it("asks only while the guard is on and the rows name people", () => {
    assert.equal(exportAsksReason(true, "attendance", "athlete"), true);
    assert.equal(exportAsksReason(true, "arrears"), true);
    assert.equal(exportAsksReason(true, "attendance", "team"), false);
    assert.equal(exportAsksReason(true, "revenue"), false);
    assert.equal(exportAsksReason(false, "attendance", "athlete"), false);
  });

  it("names who the rows are", () => {
    assert.equal(namedPeople("arrears"), "payer");
    assert.equal(namedPeople("coach_utilisation"), "coach");
    assert.equal(namedPeople("attendance", "coach"), "coach");
    assert.equal(namedPeople("attendance", "athlete"), "athlete");
  });
});

describe("reasonToSend", () => {
  it("needs a choice, and words for something else", () => {
    assert.deepEqual(reasonToSend(null, ""), { ok: false, problem: "choose" });
    assert.deepEqual(reasonToSend("other", "  "), { ok: false, problem: "words" });
    assert.deepEqual(reasonToSend("other", "x".repeat(301)), { ok: false, problem: "too_long" });
  });

  it("sends a listed kind alone and something else with its trimmed words", () => {
    assert.deepEqual(reasonToSend("family_letters", "ignored"), {
      ok: true,
      reason: { kind: "family_letters" },
    });
    assert.deepEqual(reasonToSend("other", "  Review with   the head coach "), {
      ok: true,
      reason: { kind: "other", note: "Review with the head coach" },
    });
  });
});

describe("tooManyRowsOf", () => {
  it("reads the rows and the limit of the refusal", () => {
    const e = Object.assign(new ApiError("failed_precondition", "too much"), {
      errorCode: "reports_too_many_rows",
      extra: { rows: 18_400, limit: 10_000 },
    });
    assert.deepEqual(tooManyRowsOf(e), { rows: 18_400, limit: 10_000 });
  });

  it("keeps the default limit when the details are missing, and ignores other errors", () => {
    const bare = Object.assign(new ApiError("failed_precondition", "too much"), {
      errorCode: "reports_too_many_rows",
    });
    assert.deepEqual(tooManyRowsOf(bare), { rows: null, limit: 10_000 });
    const other = Object.assign(new ApiError("failed_precondition", "x"), {
      errorCode: "reports_unknown_report",
    });
    assert.equal(tooManyRowsOf(other), null);
    assert.equal(tooManyRowsOf(new Error("x")), null);
  });
});

describe("exportHistoryFacts", () => {
  it("reads the rows and a listed reason's kind", () => {
    assert.deepEqual(
      exportHistoryFacts({
        changes: [
          { field: "rows", after: 412 },
          { field: "reasonKind", after: "family_letters" },
        ],
        reason: "End of term letters to families",
      }),
      { rows: 412, reasonKind: "family_letters", reasonText: "End of term letters to families" },
    );
  });

  it("keeps the words when a listed reason carries the member's own note", () => {
    assert.deepEqual(
      exportHistoryFacts({
        changes: [{ field: "reasonKind", after: "guardian_request" }],
        reason: "Asked for by an athlete's guardian: Sara's mother",
      }),
      {
        rows: null,
        reasonKind: null,
        reasonText: "Asked for by an athlete's guardian: Sara's mother",
      },
    );
  });

  it("keeps the member's own words for something else, and nothing for totals", () => {
    assert.deepEqual(
      exportHistoryFacts({
        changes: [{ field: "reasonKind", after: "other" }],
        reason: "Review with the head coach",
      }),
      { rows: null, reasonKind: null, reasonText: "Review with the head coach" },
    );
    assert.deepEqual(exportHistoryFacts({ changes: [{ field: "rows", after: 7 }], reason: null }), {
      rows: 7,
      reasonKind: null,
      reasonText: null,
    });
  });

  it("never reads a masked value", () => {
    assert.deepEqual(
      exportHistoryFacts({ changes: [{ field: "rows", after: 9, masked: true }], reason: null }),
      { rows: null, reasonKind: null, reasonText: null },
    );
  });
});
