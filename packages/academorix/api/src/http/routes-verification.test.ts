import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "./routes";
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
    required: true,
    caseId: "vcs_rep",
    status: "not_started",
  };
  const getBusinessCase = vi.fn(async () => ({ businessCase: null, parties: [] }));
  const openBusinessCase = vi.fn(async () => ({ businessCase: bizCase, parties: [party] }));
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
