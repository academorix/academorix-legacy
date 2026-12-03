import { ApiError } from "@academorix/api";
import { MEDICAL_READ_REASONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  READ_REASON_WORD,
  matchesTeamFilter,
  needsReadReason,
  readReasonOptions,
  readReasonParam,
} from "../medical-read-reason-model";

/** An API error as the live client throws it, with its stable code. */
const refused = (errorCode: string) =>
  Object.assign(new ApiError("failed_precondition", "refused"), { errorCode });

describe("medical read reason (ACA-3500)", () => {
  it("asks only when the server refuses for a missing reason", () => {
    expect(needsReadReason(refused("medical_read_reason_required"))).toBe(true);
    expect(needsReadReason(refused("medical_athlete_not_found"))).toBe(false);
    expect(needsReadReason(new Error("network"))).toBe(false);
    expect(needsReadReason(null)).toBe(false);
  });

  it("sends only a listed reason from a route parameter", () => {
    expect(readReasonParam("clearance_review")).toBe("clearance_review");
    expect(readReasonParam("Clearance review")).toBeUndefined();
    expect(readReasonParam(["emergency"])).toBeUndefined();
    expect(readReasonParam(undefined)).toBeUndefined();
  });

  it("words every listed reason, in the server's order", () => {
    const options = readReasonOptions((k) => `t:${k}`);
    expect(options.map((o) => o.value)).toEqual([...MEDICAL_READ_REASONS]);
    for (const r of MEDICAL_READ_REASONS)
      expect(READ_REASON_WORD[r]).toMatch(/^mobile\.medicalAccess\.reasons\./);
  });

  it("filters the team list by the server's words", () => {
    const injured = { status: { status: "injured" as const }, clearance: "valid" as const };
    const expired = { status: { status: "available" as const }, clearance: "expired" as const };
    expect(matchesTeamFilter(injured, "any")).toBe(true);
    expect(matchesTeamFilter(injured, "injured")).toBe(true);
    expect(matchesTeamFilter(injured, "expired")).toBe(false);
    expect(matchesTeamFilter(expired, "expired")).toBe(true);
    expect(matchesTeamFilter(expired, "injured")).toBe(false);
  });
});
