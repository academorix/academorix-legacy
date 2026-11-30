import {
  BUSINESS_PARTY_ROLES as CLIENT_PARTY_ROLES,
  REVIEW_REASONS as CLIENT_REASONS,
  REVIEWABLE_STATUSES as CLIENT_REVIEWABLE,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  APPEAL_WINDOW_DAYS,
  appealRefusal,
  isReviewAction,
  PARTY_ROLES,
  REVIEW_REASONS,
  REVIEWABLE,
  reviewOutcome,
} from "../modules/verification/functions/domain.function";

// The ops console offers reason codes from the client copy; a drift would surface as invalid_argument.
describe("client copy of the review rules (17.5 / 17.6)", () => {
  it("matches REVIEW_REASONS and REVIEWABLE exactly", () => {
    expect(CLIENT_REASONS).toEqual(REVIEW_REASONS);
    expect(CLIENT_REVIEWABLE).toEqual(REVIEWABLE);
    expect(CLIENT_PARTY_ROLES).toEqual(PARTY_ROLES);
  });
});

describe("reviewer decisions (17.5)", () => {
  it("only a case awaiting review can be decided", () => {
    for (const from of ["not_started", "in_progress", "verified", "rejected"] as const)
      expect(reviewOutcome(from, "approve", "documents_consistent")).toBeNull();
    expect(reviewOutcome("submitted", "approve", "documents_consistent")?.status).toBe("verified");
  });

  it("the reason code must fit the action", () => {
    expect(reviewOutcome("needs_review", "approve", "suspected_fraud")).toBeNull();
    expect(reviewOutcome("needs_review", "reject", "documents_consistent")).toBeNull();
    expect(reviewOutcome("needs_review", "reject", "made_up")).toBeNull();
  });

  it("a restricted code never reaches the subject as a reason", () => {
    expect(reviewOutcome("needs_review", "reject", "suspected_fraud")).toEqual({
      status: "rejected",
      reason: null,
      extraAttempt: false,
      escalated: false,
    });
    expect(reviewOutcome("needs_review", "reject", "document_expired")?.reason).toBe(
      "document_expired",
    );
  });

  it("resubmission and provider issue reopen the case with one more attempt", () => {
    for (const [action, code] of [
      ["request_resubmission", "document_unreadable"],
      ["provider_issue", "provider_unavailable"],
    ] as const)
      expect(reviewOutcome("needs_review", action, code)).toMatchObject({
        status: "not_started",
        extraAttempt: true,
      });
  });

  it("escalation keeps the status and marks the case", () => {
    expect(reviewOutcome("needs_review", "escalate", "needs_senior_review")).toMatchObject({
      status: "needs_review",
      escalated: true,
    });
  });

  it("isReviewAction rejects anything else", () => {
    expect(isReviewAction("approve")).toBe(true);
    expect(isReviewAction("appeal")).toBe(false);
    expect(isReviewAction("toString")).toBe(false);
  });
});

describe("appeal (17.5)", () => {
  const now = new Date("2026-10-17T00:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  it("a rejected case may be appealed once inside the window", () => {
    expect(appealRefusal("rejected", daysAgo(1), 0, now)).toBeNull();
    expect(appealRefusal("rejected", daysAgo(1), 1, now)).toBe("already_appealed");
    expect(appealRefusal("rejected", daysAgo(APPEAL_WINDOW_DAYS + 1), 0, now)).toBe(
      "window_closed",
    );
    expect(appealRefusal("verified", daysAgo(1), 0, now)).toBe("not_rejected");
  });
});
