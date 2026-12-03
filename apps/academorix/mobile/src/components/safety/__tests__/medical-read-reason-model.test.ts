import { ApiError } from "@academorix/api";
import { MEDICAL_READ_REASONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  READ_REASON_HANDOFF_MS,
  READ_REASON_WORD,
  handOverReadReason,
  matchesTeamFilter,
  needsReadReason,
  readReasonOptions,
  readReasonParam,
  takeReadReason,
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

  it("a reason travels between screens inside the app only, never from a link (rule-4 nit)", () => {
    // A deep link with `?reason=emergency`: nothing was handed over in the app, so nothing is taken
    // (the screens no longer read the URL's `reason` at all).
    expect(takeReadReason("ath_1", 1_000)).toBeUndefined();
    // The profile hands the logged reason to "Record clearance" for the same child: taken once.
    handOverReadReason("ath_1", "clearance_review", 1_000);
    expect(takeReadReason("ath_1", 1_500)).toBe("clearance_review");
    expect(takeReadReason("ath_1", 1_600)).toBeUndefined();
  });

  it("a hand-over is for one child, and goes stale", () => {
    handOverReadReason("ath_1", "emergency", 0);
    expect(takeReadReason("ath_2", 10)).toBeUndefined();
    // Taking it for the wrong child spends it: the right child doesn't get it later either.
    expect(takeReadReason("ath_1", 20)).toBeUndefined();
    handOverReadReason("ath_1", "emergency", 0);
    expect(takeReadReason("ath_1", READ_REASON_HANDOFF_MS + 1)).toBeUndefined();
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
