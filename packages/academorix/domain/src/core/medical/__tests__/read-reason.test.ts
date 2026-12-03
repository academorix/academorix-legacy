import { describe, expect, it } from "vitest";

import {
  MEDICAL_READ_REASON_LOG,
  MEDICAL_READ_REASONS,
  basisWithReadReason,
  isMedicalReadReason,
  medicalReadReasonNeeded,
} from "../read-reason";

describe("medical read reasons (ACA-3500)", () => {
  it("has the server's log words for every listed reason", () => {
    for (const r of MEDICAL_READ_REASONS) expect(MEDICAL_READ_REASON_LOG[r]).toBeTruthy();
    expect(Object.keys(MEDICAL_READ_REASON_LOG).sort()).toEqual([...MEDICAL_READ_REASONS].sort());
  });

  it("accepts only a listed code", () => {
    expect(isMedicalReadReason("pre_session_check")).toBe(true);
    expect(isMedicalReadReason("Pre-session check")).toBe(false);
    expect(isMedicalReadReason("")).toBe(false);
    expect(isMedicalReadReason(undefined)).toBe(false);
    expect(isMedicalReadReason("court_order")).toBe(false);
  });

  it("asks medical staff reading someone else's child, nobody else", () => {
    const staff = { basis: "medical_staff", scope: "full" } as const;
    const family = { isGuardian: false, isSelf: false };
    expect(medicalReadReasonNeeded(staff, family)).toBe(true);
    // A medic who is the child's guardian, or the adult athlete themself, reads as family.
    expect(medicalReadReasonNeeded(staff, { isGuardian: true, isSelf: false })).toBe(false);
    expect(medicalReadReasonNeeded(staff, { isGuardian: false, isSelf: true })).toBe(false);
    // The on-duty coach's basis is the session; guardians and status readers are never asked.
    expect(medicalReadReasonNeeded({ basis: "on_duty", scope: "emergency" }, family)).toBe(false);
    expect(medicalReadReasonNeeded({ basis: "guardian", scope: "full" }, family)).toBe(false);
    expect(medicalReadReasonNeeded({ basis: "none", scope: "status" }, family)).toBe(false);
  });

  it("logs the server's words after the basis, never the code", () => {
    expect(basisWithReadReason("Medical staff", "pre_session_check")).toBe(
      "Medical staff · Pre-session check",
    );
    expect(basisWithReadReason("Medical staff", null)).toBe("Medical staff");
  });
});
