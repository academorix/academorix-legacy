import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "./routes";
import { REVIEW_ACTIONS, REVIEW_REASONS } from "../verification";
import { VERIFICATION_ROUTES } from "./routes-verification";

function ctx() {
  const badges = vi.fn(async (p: { userIds: string }) => ({
    items: p.userIds.split(",").map((userId) => ({ userId, verified: true, verifiedAt: null })),
  }));
  const requestCheck = vi.fn(async () => ({
    id: "vcs_1",
    purpose: "staff_onboarding",
    status: "not_started",
    reason: null,
    policyVersion: "v1",
    attempts: 0,
    attemptsLeft: 3,
    consented: false,
    createdAt: "2026-10-18T00:00:00Z",
    verifiedAt: null,
  }));
  const c = {
    enc: { verification: { badges, requestCheck } },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, badges, requestCheck };
}

describe("verification routes (row 17.6)", () => {
  it("request: forwards the idempotency key, subject and purpose only", async () => {
    const { c, requestCheck } = ctx();
    const r = await VERIFICATION_ROUTES.requestVerification!.impl(c)({
      idempotencyKey: "k1",
      subjectUserId: "usr_a",
      purpose: "guardian_step_up",
    });
    expect(requestCheck).toHaveBeenCalledWith({
      idempotencyKey: "k1",
      subjectUserId: "usr_a",
      purpose: "guardian_step_up",
    });
    expect(r.id).toBe("vcs_1");
  });
});

describe("verification review routes (row 17.5)", () => {
  const reviewCase = {
    id: "vcs_1",
    tenantId: "ten_1",
    purpose: "staff_onboarding",
    country: "AE",
    status: "needs_review",
    reason: "manual_review_required",
    policyVersion: "v1",
    attempts: 1,
    escalated: false,
    createdAt: "2026-10-18T00:00:00Z",
    updatedAt: "2026-10-18T00:00:00Z",
    attemptAllowance: 3,
    verifiedAt: null,
    attemptList: [],
    decisions: [],
  };
  function reviewCtx() {
    const reviewQueue = vi.fn(async () => ({ items: [reviewCase], nextCursor: null }));
    const decideCase = vi.fn(async () => ({ ...reviewCase, status: "verified" }));
    const getCase = vi.fn(async () => reviewCase);
    const c = {
      enc: { verification: { reviewQueue, decideCase, reviewCase: getCase } },
      now: () => 0,
      tenancyChanged: () => undefined,
    } as unknown as RouteContext;
    return { c, reviewQueue, decideCase, getCase };
  }

  it("queue: forwards only the filter fields", async () => {
    const { c, reviewQueue } = reviewCtx();
    const r = await VERIFICATION_ROUTES.verificationReviewQueue!.impl(c)({
      escalated: true,
      purpose: "staff_onboarding",
    });
    expect(reviewQueue).toHaveBeenCalledWith({
      cursor: undefined,
      limit: undefined,
      purpose: "staff_onboarding",
      country: undefined,
      escalated: true,
    });
    expect(r).toEqual({ items: [reviewCase], nextCursor: null });
  });

  it("case: reads by id", async () => {
    const { c, getCase } = reviewCtx();
    await VERIFICATION_ROUTES.verificationReviewCase!.impl(c)("vcs_1");
    expect(getCase).toHaveBeenCalledWith("vcs_1");
  });

  it("decision: sends the id in the path and the key, action, code and notes in the body", async () => {
    const { c, decideCase } = reviewCtx();
    const r = await VERIFICATION_ROUTES.decideVerificationCase!.impl(c)({
      idempotencyKey: "k2",
      id: "vcs_1",
      action: "approve",
      reasonCode: "documents_consistent",
      notes: "checked",
    });
    expect(decideCase).toHaveBeenCalledWith("vcs_1", {
      idempotencyKey: "k2",
      action: "approve",
      reasonCode: "documents_consistent",
      notes: "checked",
    });
    expect(r.status).toBe("verified");
  });
});

describe("REVIEW_REASONS (row 17.5)", () => {
  it("gives every action at least one reason and keeps fraud codes off approve", () => {
    for (const a of REVIEW_ACTIONS) expect(REVIEW_REASONS[a].length).toBeGreaterThan(0);
    expect(REVIEW_REASONS.approve).not.toContain("suspected_fraud");
  });
});
