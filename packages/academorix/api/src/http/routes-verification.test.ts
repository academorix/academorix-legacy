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
  const c = {
    enc: { verification: { badges, requestCheck } },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, badges, requestCheck };
}

describe("verification routes (row 17.6)", () => {
  it("badges: one call with comma-joined ids; none for an empty list", async () => {
    const { c, badges } = ctx();
    const read = VERIFICATION_ROUTES.verificationBadges!.impl(c);
    expect(await read([])).toEqual([]);
    expect(badges).not.toHaveBeenCalled();
    const items = await read(["usr_a", "usr_b"]);
    expect(badges).toHaveBeenCalledWith({ userIds: "usr_a,usr_b" });
    expect(items.map((b) => b.userId)).toEqual(["usr_a", "usr_b"]);
  });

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
