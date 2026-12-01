import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { REVIEW_ACTIONS, REVIEW_REASONS } from "#core/platform/verification";
import { VERIFICATION_ROUTES } from "../routes-verification";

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
  const calls: string[] = [];
  const bizCase = {
    id: "vcs_biz",
    purpose: "business_payouts",
    status: "not_started",
    reason: null,
    policyVersion: "v1",
    attempts: 0,
    attemptsLeft: 3,
    consented: false,
    createdAt: "2026-10-18T00:00:00Z",
    verifiedAt: null,
  };
  const party = {
    id: "vpt_1",
    role: "authorized_representative",
    userId: "usr_a",
    source: "declared",
    required: true,
    caseId: "vcs_rep",
    status: "not_started",
  };
  const getBusinessCase = vi.fn(async () => ({
    businessCase: null,
    parties: [],
    missingRoles: [],
  }));
  const openBusinessCase = vi.fn(async () => ({
    businessCase: bizCase,
    parties: [party],
    missingRoles: ["ubo"],
  }));
  const recordConsent = vi.fn(async (id: string) => {
    calls.push(`consent:${id}`);
    return { ...bizCase, consented: true };
  });
  const createSession = vi.fn(async (id: string) => {
    calls.push(`session:${id}`);
    return { attemptId: "vat_1", launchUrl: "https://verify.example.test/s/1" };
  });
  const c = {
    enc: {
      verification: {
        badges,
        requestCheck,
        getBusinessCase,
        openBusinessCase,
        recordConsent,
        createSession,
        myCases: async () => ({ items: [bizCase] }),
        appealCase: async (id: string, p: { idempotencyKey: string }) => {
          calls.push(`appeal:${id}:${p.idempotencyKey}`);
          return { ...bizCase, id, status: "needs_review", reason: "manual_review_required" };
        },
      },
    },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, badges, requestCheck, openBusinessCase, recordConsent, createSession, calls };
}

describe("business verification routes (row 17.6)", () => {
  it("reads and opens the academy's business check without the wire's internals", async () => {
    const { c, openBusinessCase } = ctx();
    expect(await VERIFICATION_ROUTES.businessVerification!.impl(c)()).toEqual({
      businessCase: null,
      parties: [],
      missingRoles: [],
    });
    const r = await VERIFICATION_ROUTES.openBusinessVerification!.impl(c)({ idempotencyKey: "k2" });
    expect(openBusinessCase).toHaveBeenCalledWith({ idempotencyKey: "k2" });
    expect(r.businessCase).toEqual({
      id: "vcs_biz",
      purpose: "business_payouts",
      status: "not_started",
      reason: null,
      attemptsLeft: 3,
      consented: false,
      verifiedAt: null,
    });
    expect(r.parties[0]).toMatchObject({ role: "authorized_representative", required: true });
    const mine = await VERIFICATION_ROUTES.myVerificationChecks!.impl(c)();
    expect(mine.items).toEqual([r.businessCase]);
  });

  it("start: records consent before the session, then returns only the launch URL", async () => {
    const { c, recordConsent, createSession, calls } = ctx();
    const r = await VERIFICATION_ROUTES.startVerificationCheck!.impl(c)({
      idempotencyKey: "k3",
      caseId: "vcs_biz",
      noticeVersion: "kyb-2026-10",
      locale: "ar",
      returnUrl: "https://app.academorix.test/settings/payments",
    });
    expect(calls).toEqual(["consent:vcs_biz", "session:vcs_biz"]);
    expect(recordConsent).toHaveBeenCalledWith("vcs_biz", {
      idempotencyKey: "k3",
      noticeVersion: "kyb-2026-10",
      locale: "ar",
    });
    expect(createSession).toHaveBeenCalledWith("vcs_biz", {
      idempotencyKey: "k3",
      locale: "ar",
      returnUrl: "https://app.academorix.test/settings/payments",
    });
    expect(r).toEqual({ launchUrl: "https://verify.example.test/s/1" });
  });
});

describe("appeal route (row 17.5)", () => {
  it("forwards the case id and idempotency key, returns the summary only", async () => {
    const { c, calls } = ctx();
    const r = await VERIFICATION_ROUTES.appealVerificationCase!.impl(c)({
      idempotencyKey: "k9",
      caseId: "vcs_rep",
    });
    expect(calls).toEqual(["appeal:vcs_rep:k9"]);
    expect(r).toEqual({
      id: "vcs_rep",
      purpose: "business_payouts",
      status: "needs_review",
      reason: "manual_review_required",
      attemptsLeft: 3,
      consented: false,
      verifiedAt: null,
    });
  });
});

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

describe("requirement register routes (ACA-2444)", () => {
  const item = {
    id: "vrq_1",
    tenantId: "ten_1",
    kind: "trade_licence",
    requester: "academorix",
    state: "submitted",
    referenceMasked: "•••• 3210",
    hasDocument: true,
    caseId: null,
    sentAt: "2026-11-26T00:00:00Z",
    createdAt: "2026-11-26T00:00:00Z",
    updatedAt: "2026-11-26T00:00:00Z",
    escalated: false,
  };
  const review = {
    ...item,
    academySees: { status: "in_review", reason: null },
    history: [],
  };
  function reqCtx() {
    const verification = {
      listRequirements: vi.fn(async () => ({ items: [] })),
      submitRequirement: vi.fn(async () => ({})),
      requirementQueue: vi.fn(async () => ({ items: [item], nextCursor: null })),
      requirementReview: vi.fn(async () => review),
      openRequirementDocument: vi.fn(async () => ({
        url: "https://files.example/signed",
        expiresAt: "2026-11-26T00:05:00Z",
        openingsToday: 1,
        cacheControl: "private, no-cache, no-store, max-age=0",
      })),
      requirementOpenings: vi.fn(async () => ({ count: 1, since: "2026-11-26T00:00:00Z" })),
      revealRequirementReference: vi.fn(async () => ({ reference: "CN-1" })),
      decideRequirementReview: vi.fn(async () => ({ ...review, state: "approved" })),
      decidedRequirements: vi.fn(async () => ({ items: [], nextCursor: null, total: 0 })),
      askRequirement: vi.fn(async () => ({
        ...review,
        state: "asked",
        hasDocument: false,
        academySees: { status: "asked", reason: null },
      })),
    };
    const c = {
      enc: { verification },
      now: () => 0,
      tenancyChanged: () => undefined,
    } as unknown as RouteContext;
    return { c, v: verification };
  }

  it("submit: forwards the key and the fields, nothing else", async () => {
    const { c, v } = reqCtx();
    await VERIFICATION_ROUTES.submitRequirement!.impl(c)({
      idempotencyKey: "k1",
      kind: "trade_licence",
      fileId: "fil_1",
      reference: "CN-1",
    });
    expect(v.submitRequirement).toHaveBeenCalledWith({
      idempotencyKey: "k1",
      kind: "trade_licence",
      requester: undefined,
      fileId: "fil_1",
      reference: "CN-1",
      caseId: undefined,
    });
  });

  it("queue: forwards only the filter fields", async () => {
    const { c, v } = reqCtx();
    const r = await VERIFICATION_ROUTES.requirementQueue!.impl(c)({ escalated: true });
    expect(v.requirementQueue).toHaveBeenCalledWith({
      cursor: undefined,
      limit: undefined,
      escalated: true,
    });
    expect(r).toEqual({ items: [item], nextCursor: null });
  });

  it("open and reveal: the id in the path, the key and the reason in the body", async () => {
    const { c, v } = reqCtx();
    const openRoute = VERIFICATION_ROUTES.openRequirementDocument;
    expect(openRoute).toBeDefined();
    if (!openRoute) throw new Error("openRequirementDocument is not a verification route");
    const opened = await openRoute.impl(c)({
      idempotencyKey: "k2",
      id: "vrq_1",
      reason: "Checking the holder's name",
    });
    expect(v.openRequirementDocument).toHaveBeenCalledWith("vrq_1", {
      idempotencyKey: "k2",
      reason: "Checking the holder's name",
    });
    // The Cache-Control header stays a header: the answer is the link, its end and the count.
    expect(opened).toEqual({
      url: "https://files.example/signed",
      expiresAt: "2026-11-26T00:05:00Z",
      openingsToday: 1,
    });
    await VERIFICATION_ROUTES.revealRequirementReference!.impl(c)({
      idempotencyKey: "k3",
      id: "vrq_1",
      reason: "Checking the registry",
    });
    expect(v.revealRequirementReference).toHaveBeenCalledWith("vrq_1", {
      idempotencyKey: "k3",
      reason: "Checking the registry",
    });
  });

  it("decision: the id in the path; key, action, reason and the academy's reason in the body", async () => {
    const { c, v } = reqCtx();
    const r = await VERIFICATION_ROUTES.decideRequirement!.impl(c)({
      idempotencyKey: "k4",
      id: "vrq_1",
      action: "reject",
      reason: "Checking the registry",
      academyReason: "The licence has expired.",
    });
    expect(v.decideRequirementReview).toHaveBeenCalledWith("vrq_1", {
      idempotencyKey: "k4",
      action: "reject",
      reason: "Checking the registry",
      academyReason: "The licence has expired.",
    });
    expect(r.state).toBe("approved");
  });

  it("ask: the academy in the path; kind, requester, reason and key in the body", async () => {
    const { c, v } = reqCtx();
    const r = await VERIFICATION_ROUTES.askRequirement!.impl(c)({
      idempotencyKey: "k5",
      academyId: "ten_1",
      kind: "proof_of_address",
      reason: "Stripe needs proof of address",
    });
    expect(v.askRequirement).toHaveBeenCalledWith("ten_1", {
      idempotencyKey: "k5",
      kind: "proof_of_address",
      requester: undefined,
      reason: "Stripe needs proof of address",
    });
    expect(r).toMatchObject({ state: "asked", academySees: { status: "asked", reason: null } });
  });

  it("decided: forwards the page and keeps the total", async () => {
    const { c, v } = reqCtx();
    const r = await VERIFICATION_ROUTES.decidedRequirements!.impl(c)({ limit: 20 });
    expect(v.decidedRequirements).toHaveBeenCalledWith({ cursor: undefined, limit: 20 });
    expect(r.total).toBe(0);
  });
});

describe("REVIEW_REASONS (row 17.5)", () => {
  it("gives every action at least one reason and keeps fraud codes off approve", () => {
    for (const a of REVIEW_ACTIONS) expect(REVIEW_REASONS[a].length).toBeGreaterThan(0);
    expect(REVIEW_REASONS.approve).not.toContain("suspected_fraud");
  });
});
