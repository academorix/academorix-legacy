/**
 * @file export-guard.test.ts
 * @description Purpose: the pure export rules of ACA-3228 (which runs name people, the reason check,
 * the 10,000-row stop). Boundary: domain only; the reports service's enforcement is Lukas's Encore
 * track. Governing contract: ../export-guard.ts.
 */
import { describe, expect, it } from "vitest";

import {
  checkReportExportReason,
  exportGuardFrom,
  overReportRowLimit,
  REPORT_EXPORT_NOTE_MAX,
  REPORT_ROW_LIMIT,
  reportNamesPeople,
} from "../export-guard";

describe("reportNamesPeople", () => {
  it("is true for runs whose rows are people", () => {
    expect(reportNamesPeople("arrears")).toBe(true);
    expect(reportNamesPeople("coach_utilisation")).toBe(true);
    expect(reportNamesPeople("attendance", "athlete")).toBe(true);
    expect(reportNamesPeople("attendance", "coach")).toBe(true);
  });

  it("is false for totals, and for attendance by team when no breakdown is given", () => {
    expect(reportNamesPeople("attendance")).toBe(false);
    expect(reportNamesPeople("attendance", null)).toBe(false);
    expect(reportNamesPeople("attendance", "team")).toBe(false);
    expect(reportNamesPeople("attendance", "branch")).toBe(false);
    expect(reportNamesPeople("attendance", "sport")).toBe(false);
    expect(reportNamesPeople("revenue")).toBe(false);
    expect(reportNamesPeople("retention")).toBe(false);
    expect(reportNamesPeople("venue_occupancy")).toBe(false);
    expect(reportNamesPeople("enrollment_funnel")).toBe(false);
  });
});

describe("checkReportExportReason", () => {
  it("refuses no reason and an unknown kind", () => {
    expect(checkReportExportReason(undefined)).toEqual({ ok: false, problem: "missing" });
    expect(checkReportExportReason(null)).toEqual({ ok: false, problem: "missing" });
    expect(checkReportExportReason({})).toEqual({ ok: false, problem: "missing" });
    expect(checkReportExportReason({ kind: "curious" })).toEqual({
      ok: false,
      problem: "unknown_kind",
    });
  });

  it("keeps a listed reason's words, with the note after it", () => {
    expect(checkReportExportReason({ kind: "family_letters" })).toEqual({
      ok: true,
      kind: "family_letters",
      text: "End of term letters to families",
    });
    expect(
      checkReportExportReason({ kind: "guardian_request", note: "  Sara's   mother " }),
    ).toEqual({
      ok: true,
      kind: "guardian_request",
      text: "Asked for by an athlete's guardian: Sara's mother",
    });
  });

  it("needs the member's own words for something else", () => {
    expect(checkReportExportReason({ kind: "other" })).toEqual({
      ok: false,
      problem: "note_needed",
    });
    expect(checkReportExportReason({ kind: "other", note: " ok " })).toEqual({
      ok: false,
      problem: "note_needed",
    });
    expect(
      checkReportExportReason({
        kind: "other",
        note: "Attendance review with the head coach of U10 Boys",
      }),
    ).toEqual({
      ok: true,
      kind: "other",
      text: "Attendance review with the head coach of U10 Boys",
    });
  });

  it("drops control characters and refuses a note past the limit", () => {
    expect(checkReportExportReason({ kind: "other", note: "Term\nreview\u0000now" })).toEqual({
      ok: true,
      kind: "other",
      text: "Term review now",
    });
    expect(
      checkReportExportReason({ kind: "other", note: "x".repeat(REPORT_EXPORT_NOTE_MAX + 1) }),
    ).toEqual({ ok: false, problem: "note_too_long" });
  });
});

describe("overReportRowLimit", () => {
  it("stops past 10,000 rows, not at them", () => {
    expect(REPORT_ROW_LIMIT).toBe(10_000);
    expect(overReportRowLimit(10_000)).toBe(false);
    expect(overReportRowLimit(10_001)).toBe(true);
    expect(overReportRowLimit(0)).toBe(false);
  });
});

describe("exportGuardFrom (fail closed)", () => {
  it("is off only when the flag store itself answers off", () => {
    expect(exportGuardFrom({ on: false, source: "store" })).toBe(false);
    expect(exportGuardFrom({ on: true, source: "store" })).toBe(true);
  });

  it("applies the guard when the flag store can't be read", () => {
    expect(exportGuardFrom({ on: false, source: "defaults" })).toBe(true);
    expect(exportGuardFrom({ on: true, source: "defaults" })).toBe(true);
    expect(exportGuardFrom("unreadable")).toBe(true);
  });
});
