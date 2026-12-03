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
  printAsksReason,
  printRecordedFirst,
  reasonToSend,
  riskNamesInPrint,
  serverAsksReason,
  termReviewAsksReason,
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

describe("riskNamesInPrint", () => {
  it("keeps the analytics page's named drop-out risk list out of the print while the guard is on", () => {
    assert.equal(riskNamesInPrint(true), false);
    assert.equal(riskNamesInPrint(false), true);
  });

  it("so the page's print by team names nobody, as the server's record of it says", () => {
    // The print by team asks no reason (the server records it without one): fine only because the
    // risk list, the one part of the page that names athletes in every grouping, is not printed.
    assert.equal(printAsksReason(true, "attendance", "team"), false);
    assert.equal(riskNamesInPrint(true), false);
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

describe("the server's answer wins (ACA-4005)", () => {
  it("opens the reason step on the server's reason_required refusal only", () => {
    const asked = Object.assign(new ApiError("invalid_argument", "say why"), {
      errorCode: "reports_export_reason_required",
    });
    assert.equal(serverAsksReason(asked), true);
    const other = Object.assign(new ApiError("invalid_argument", "x"), {
      errorCode: "reports_export_reason_unknown",
    });
    assert.equal(serverAsksReason(other), false);
    assert.equal(serverAsksReason(new Error("x")), false);
    assert.equal(serverAsksReason(null), false);
  });

  it("records a print of rows that name people with the server first, whatever the flag read", () => {
    assert.equal(printRecordedFirst("attendance", "athlete"), true);
    assert.equal(printRecordedFirst("attendance", "coach"), true);
    assert.equal(printRecordedFirst("arrears"), true);
    assert.equal(printRecordedFirst("coach_utilisation"), true);
    assert.equal(printRecordedFirst("attendance", "team"), false);
    assert.equal(printRecordedFirst("revenue"), false);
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

describe("every output that names people asks why (ACA-3228 fix-up)", () => {
  it("Print / save as PDF of a report asks exactly when its CSV does", () => {
    const cases: [boolean, Parameters<typeof printAsksReason>[1], string | undefined][] = [
      [true, "attendance", "athlete"],
      [true, "attendance", "coach"],
      [true, "attendance", "team"],
      [true, "arrears", undefined],
      [true, "coach_utilisation", undefined],
      [true, "revenue", undefined],
      [false, "arrears", undefined],
      [false, "attendance", "athlete"],
    ];
    for (const [on, key, groupBy] of cases)
      assert.equal(printAsksReason(on, key, groupBy), exportAsksReason(on, key, groupBy));
    assert.equal(printAsksReason(true, "arrears"), true);
    assert.equal(printAsksReason(true, "revenue"), false);
  });

  it("a term review (CSV or PDF) always asks while the guard is on: it names its athlete", () => {
    assert.equal(termReviewAsksReason(true), true);
    assert.equal(termReviewAsksReason(false), false);
  });
});
