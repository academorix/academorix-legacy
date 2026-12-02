import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { suggestionsForEnrollment } from "../suggestion-model";

const rows = [
  { id: "s1", enrollmentId: "enr_football", attribute: "pace" },
  { id: "s2", enrollmentId: "enr_swimming", attribute: "pace" },
  { id: "s3", enrollmentId: "enr_football", attribute: "shooting" },
];

describe("test-result suggestions in an open assessment (M11)", () => {
  it("drops a rating from another sport's enrolment", () => {
    const kept = suggestionsForEnrollment(rows, "enr_football");
    expect(kept.map((s) => s.id)).toEqual(["s1", "s3"]);
    expect(kept.some((s) => s.enrollmentId === "enr_swimming")).toBe(false);
  });

  it("keeps nothing when no suggestion belongs to the enrolment", () => {
    expect(suggestionsForEnrollment(rows, "enr_other")).toEqual([]);
  });

  it("keeps the team list as it is (no open assessment, already narrowed to a team)", () => {
    expect(suggestionsForEnrollment(rows, undefined)).toHaveLength(3);
  });

  it("the queue filters both the pending and the approved rows by the assessment's enrolment", () => {
    const src = readFileSync(resolve(__dirname, "..", "suggestion-queue.tsx"), "utf8");
    expect(src).toContain("suggestionsForEnrollment(tests, enrollment?.id)");
    expect(src).toContain("suggestionsForEnrollment(approvedTests, enrollment?.id)");
    expect(src).toContain("{testRows.map((s) => (");
  });
});
