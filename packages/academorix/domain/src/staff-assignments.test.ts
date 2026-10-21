import { describe, expect, it } from "vitest";

import {
  assignmentOn,
  checkFirstAssignment,
  checkStaffTransferRequest,
  checkStaffTransferTransition,
  dayBefore,
  planStaffTransferCompletion,
  staffTransferDue,
  type StaffAssignment,
} from "./staff-assignments";

const north: StaffAssignment = {
  id: "sas_1",
  staffId: "stf_1",
  branchScopeId: "scp_north",
  role: "coach",
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  transferId: null,
};

const request = (over: Partial<Parameters<typeof checkStaffTransferRequest>[0]> = {}) =>
  checkStaffTransferRequest({
    current: north,
    toBranchScopeId: "scp_south",
    role: "head_coach",
    transfers: [],
    effectiveOn: "2026-11-01",
    today: "2026-10-18",
    reason: "Covering the south squad",
    ...over,
  });

describe("staff assignments", () => {
  it("dayBefore crosses month and year boundaries", () => {
    expect(dayBefore("2026-03-01")).toBe("2026-02-28");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });

  it("assignmentOn finds the assignment in effect, inclusive of both ends", () => {
    const old = { ...north, id: "sas_0", effectiveFrom: "2025-01-01", effectiveTo: "2025-12-31" };
    expect(assignmentOn([old, north], "2025-12-31")?.id).toBe("sas_0");
    expect(assignmentOn([old, north], "2026-01-01")?.id).toBe("sas_1");
    expect(assignmentOn([old, north], "2024-06-01")).toBeNull();
  });

  it("a first assignment is refused while one is open", () => {
    expect(
      checkFirstAssignment({ assignments: [north], role: "coach", effectiveFrom: "2026-01-01" }),
    ).toMatch(/transfer/);
    expect(
      checkFirstAssignment({ assignments: [], role: "coach", effectiveFrom: "2026-01-01" }),
    ).toBeNull();
    expect(
      checkFirstAssignment({ assignments: [], role: "chef", effectiveFrom: "2026-01-01" }),
    ).toMatch(/role/);
  });
});

describe("staff transfers", () => {
  it("accepts a valid request", () => {
    expect(request()).toBeNull();
  });

  it("refuses without a current branch, to the same branch, or with one open", () => {
    expect(request({ current: null })).toMatch(/Assign/);
    expect(request({ toBranchScopeId: "scp_north" })).toMatch(/already work/);
    expect(request({ transfers: [{ status: "approved" }] })).toMatch(/already open/);
    expect(request({ transfers: [{ status: "rejected" }] })).toBeNull();
  });

  it("refuses past dates, dates not after the current start, and missing reasons", () => {
    expect(request({ effectiveOn: "2026-10-17" })).toMatch(/past/);
    expect(request({ effectiveOn: "2026-01-01", today: "2025-12-01" })).toMatch(/after/);
    expect(request({ reason: "  " })).toMatch(/reason/);
    expect(request({ effectiveOn: "soon" })).toMatch(/date/);
  });

  it("follows the transfer state machine", () => {
    expect(checkStaffTransferTransition({ status: "requested" }, "approved")).toBeNull();
    expect(checkStaffTransferTransition({ status: "requested" }, "completed")).toMatch(/can't/);
    expect(checkStaffTransferTransition({ status: "completed" }, "cancelled")).toMatch(/can't/);
  });

  it("is due only once approved and on or after its date", () => {
    expect(staffTransferDue({ status: "approved", effectiveOn: "2026-10-18" }, "2026-10-18")).toBe(
      true,
    );
    expect(staffTransferDue({ status: "approved", effectiveOn: "2026-10-19" }, "2026-10-18")).toBe(
      false,
    );
    expect(staffTransferDue({ status: "requested", effectiveOn: "2026-10-01" }, "2026-10-18")).toBe(
      false,
    );
  });

  it("completion closes the old assignment the day before and opens the new one", () => {
    const { closed, opened } = planStaffTransferCompletion(
      {
        id: "stx_1",
        staffId: "stf_1",
        toBranchScopeId: "scp_south",
        role: "head_coach",
        effectiveOn: "2026-11-01",
      },
      north,
      "sas_2",
    );
    expect(closed).toEqual({ ...north, effectiveTo: "2026-10-31" });
    expect(opened).toEqual({
      id: "sas_2",
      staffId: "stf_1",
      branchScopeId: "scp_south",
      role: "head_coach",
      effectiveFrom: "2026-11-01",
      effectiveTo: null,
      transferId: "stx_1",
    });
    expect(assignmentOn([closed, opened], "2026-10-31")?.branchScopeId).toBe("scp_north");
    expect(assignmentOn([closed, opened], "2026-11-01")?.branchScopeId).toBe("scp_south");
  });
});
