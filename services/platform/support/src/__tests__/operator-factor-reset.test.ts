import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../../service-kit/auth-data";
import { idem } from "../../../service-kit/testing";
import {
  factorResetActions,
  factorResetApproverNotice,
} from "../modules/support/actions/operator-factor-reset";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * ACA-2707 wave 0: "Reset second step" in Ops (support/operator-factor-reset.ts and the ask in
 * ops-platform.ts). Who sees the requests, what each operator may do with one, the trail lines, and
 * the refusals the second-approver rule adds. Identity's half (clearing the factors, the events, the
 * lapse) is identity/operator-factor-reset-requests.test.ts. Written for `encore test`.
 */

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const code = fieldOf(e, "code");
    return `${typeof code === "string" ? code : String(e)}/${errorCodeOf(fieldOf(e, "details")) ?? "-"}`;
  }
};

const STEP_UP = "permission_denied/operator_step_up_required";
const REASON = "Lost phone, checked on a video call";

describe("Reset second step in Ops (support)", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld();
  });

  const ask = (a: AuthData, userId: string) =>
    support.resetOperatorFactor(
      { userId, idempotencyKey: idem(), reason: REASON },
      { authData: a },
    );

  const decide = (a: AuthData, id: string, decision: "approve" | "decline" | "cancel") =>
    support.decideOperatorFactorReset(
      { id, decision, idempotencyKey: idem(), reason: "Second operator checked it" },
      { authData: a },
    );

  it("the list: roster or platform_config only; what each operator may do is presented, not trusted", async () => {
    const target = await operatorWithCapabilities(["support"], { name: "Lea Listed" });
    const asked = await ask(W.operator, target.userID);
    const second = await operatorWithCapabilities(["platform_config"], { name: "Pat Second" });

    const forSecond = await support.operatorFactorResets({ authData: second });
    expect(forSecond.requests.find((r) => r.id === asked.id)).toMatchObject({
      status: "pending",
      targetName: "Lea Listed",
      requestedById: W.operator.userID,
      reason: REASON,
      canApprove: true,
      canDecline: true,
      canCancel: false,
    });
    const forAsker = await support.operatorFactorResets({ authData: W.operator });
    expect(forAsker.requests.find((r) => r.id === asked.id)).toMatchObject({
      canApprove: false,
      canDecline: false,
      canCancel: true,
    });
    // Anyone without either capability: not_found, as for every operator route; a member too.
    expect(await outcome(support.operatorFactorResets({ authData: target }))).toBe(
      "not_found/support_not_found",
    );
    expect(await outcome(support.operatorFactorResets({ authData: W.owner }))).toBe(
      "not_found/support_not_found",
    );
  });

  it("deciding: a capability, then a fresh factor, then the second-approver rule", async () => {
    const target = await operatorWithCapabilities(["support"], { name: "Ivo Target" });
    const asked = await ask(W.operator, target.userID);
    // Without roster or platform_config: not_found; a member: not_found.
    expect(
      await outcome(decide(await operatorWithCapabilities(["billing"]), asked.id, "approve")),
    ).toBe("not_found/support_not_found");
    expect(await outcome(decide(W.owner, asked.id, "approve"))).toBe("not_found/support_not_found");
    // A second operator without a fresh factor is asked for one.
    const staleSecond = await operatorWithCapabilities(["roster"], { fresh: false });
    expect(await outcome(decide(staleSecond, asked.id, "approve"))).toBe(STEP_UP);
    // The asker alone is never enough.
    expect(await outcome(decide(W.operator, asked.id, "approve"))).toBe(
      "permission_denied/identity_factor_reset_single_approver",
    );
    // An unknown decision word, or a short reason, is refused before anything happens.
    expect(
      await outcome(
        support.decideOperatorFactorReset(
          { id: asked.id, decision: "approve", idempotencyKey: idem(), reason: "short" },
          { authData: await operatorWithCapabilities(["roster"]) },
        ),
      ),
    ).toMatch(/^invalid_argument\//);
    // Declined by a second operator: written to the trail, nothing cleared, no window reopened.
    const second = await operatorWithCapabilities(["roster"], { name: "Dan Decliner" });
    expect(await decide(second, asked.id, "decline")).toEqual({
      status: "declined",
      enrolmentReopened: false,
      reset: null,
    });
    expect((await support.isOperator({ userId: target.userID })).enrolUntil).toBeNull();
    const { entries } = await support.operatorChangeHistory(
      { source: "trail", actorId: second.userID },
      { authData: W.operator },
    );
    const line = entries.find((e) => e.action === "operator.factor_reset_declined");
    expect(line?.reason).toContain("Ivo Target");
    expect(line?.reason).not.toContain("@");
  });

  it("the asker withdraws their own pending request; nobody else can", async () => {
    const target = await operatorWithCapabilities(["support"], { name: "Wim Withdrawn" });
    const asked = await ask(W.operator, target.userID);
    const second = await operatorWithCapabilities(["platform_config"]);
    expect(await outcome(decide(second, asked.id, "cancel"))).toBe(
      "not_found/identity_factor_reset_not_found",
    );
    expect(await decide(W.operator, asked.id, "cancel")).toEqual({
      status: "cancelled",
      enrolmentReopened: false,
      reset: null,
    });
    expect(await outcome(decide(second, asked.id, "approve"))).toBe(
      "failed_precondition/identity_factor_reset_not_pending",
    );
    const { entries } = await support.operatorChangeHistory(
      { source: "trail", actorId: W.operator.userID },
      { authData: W.operator },
    );
    expect(entries.some((e) => e.action === "operator.factor_reset_cancelled")).toBe(true);
  });

  it("approved by a second operator: factors cleared, the 7-day set-up window reopened, both trail lines", async () => {
    const target = await operatorWithCapabilities(["support"], { name: "Ada Approved" });
    expect((await support.isOperator({ userId: target.userID })).enrolUntil).toBeNull();
    const asked = await ask(W.operator, target.userID);
    const second = await operatorWithCapabilities(["platform_config"], { name: "Ola Second" });
    const before = Date.now();
    const r = await decide(second, asked.id, "approve");
    expect(r).toMatchObject({ status: "approved", enrolmentReopened: true });
    expect(r.reset).not.toBeNull();
    const enrolUntil = (await support.isOperator({ userId: target.userID })).enrolUntil;
    expect(enrolUntil).not.toBeNull();
    const until = new Date(String(enrolUntil)).getTime();
    expect(until).toBeGreaterThan(before + 6 * 24 * 60 * 60_000);
    expect(until).toBeLessThanOrEqual(Date.now() + 7 * 24 * 60 * 60_000 + 60_000);
    // Approving again is refused: the request is spent.
    expect(
      await outcome(decide(await operatorWithCapabilities(["roster"]), asked.id, "approve")),
    ).toBe("failed_precondition/identity_factor_reset_not_pending");
    const asks = await support.operatorChangeHistory(
      { source: "trail", actorId: W.operator.userID },
      { authData: W.operator },
    );
    expect(
      asks.entries.some(
        (e) => e.action === "operator.factor_reset_requested" && e.reason?.includes("Ada Approved"),
      ),
    ).toBe(true);
    const approvals = await support.operatorChangeHistory(
      { source: "trail", actorId: second.userID },
      { authData: W.operator },
    );
    const line = approvals.entries.find((e) => e.action === "operator.factor_reset");
    expect(line?.reason).toContain("Ada Approved");
    expect(line?.reason).not.toContain("did not open");
    expect(line?.reason).not.toContain("@");
  });

  it("the target can't approve the reset of their own factors, whatever they hold", async () => {
    const target = await operatorWithCapabilities(["roster", "platform_config"], {
      name: "Sol Self",
    });
    const asked = await ask(W.operator, target.userID);
    expect(await outcome(decide(target, asked.id, "approve"))).toBe(
      "permission_denied/identity_factor_reset_self",
    );
  });

  it("presentation flags follow the rule (pure)", () => {
    const r = { status: "pending" as const, targetId: "usr_t", requestedById: "usr_a" };
    expect(factorResetActions(r, { userId: "usr_b", capabilities: ["roster"] })).toEqual({
      canApprove: true,
      canDecline: true,
      canCancel: false,
    });
    expect(factorResetActions(r, { userId: "usr_a", capabilities: ["roster"] })).toEqual({
      canApprove: false,
      canDecline: false,
      canCancel: true,
    });
    expect(
      factorResetActions(r, { userId: "usr_t", capabilities: ["roster", "platform_config"] }),
    ).toEqual({ canApprove: false, canDecline: false, canCancel: false });
    expect(factorResetActions(r, { userId: "usr_b", capabilities: ["support"] })).toEqual({
      canApprove: false,
      canDecline: false,
      canCancel: false,
    });
    expect(
      factorResetActions(
        { ...r, status: "approved" },
        { userId: "usr_b", capabilities: ["roster"] },
      ),
    ).toEqual({ canApprove: false, canDecline: false, canCancel: false });
  });

  it("the second operators' notice carries no name, address, factor or link", () => {
    for (const locale of ["en", "ar", null]) {
      const n = factorResetApproverNotice(locale);
      expect(n.body).not.toMatch(/@|https?:\/\/|\d{6}/);
      expect(n.subject.length).toBeGreaterThan(0);
    }
  });
});
