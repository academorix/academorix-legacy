import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import { versionBelow } from "../../../ops/actions/ops-platform.action";
import { selfLockout } from "../../../support/functions/policy.function";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../../../../contracts/testing/test-world";

describe("pure rules (ACA-505)", () => {
  it("versionBelow compares dotted numbers, not strings", () => {
    expect(versionBelow("1.9.2", "1.10.0")).toBe(true);
    expect(versionBelow("1.10.0", "1.9.2")).toBe(false);
    expect(versionBelow("1.4", "1.4.0")).toBe(false);
    expect(versionBelow("2.0.0", "2.0.1")).toBe(true);
  });

  it("an operator cannot take roster from themselves", () => {
    expect(selfLockout("usr_a", "usr_a", ["support"])).toBe(true);
    expect(selfLockout("usr_a", "usr_a", null)).toBe(true);
    expect(selfLockout("usr_a", "usr_a", ["support", "roster"])).toBe(false);
    expect(selfLockout("usr_a", "usr_b", [])).toBe(false);
  });
});

/* ACA-505: releases, the roster (least privilege) and the operator trail — operator only. */
describe("ops console platform modules (ops-platform.ts)", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("supp");
  });

  it("academy members get not_found everywhere", async () => {
    const as = { authData: W.owner };
    for (const call of [
      () => support.operatorReleases(as),
      () => support.operatorRoster(as),
      () => support.operatorTrail({}, as),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
  });

  it("releases: every operator reads; writing needs the releases capability and a reason", async () => {
    const as = { authData: W.operator };
    const r = await support.operatorReleases(as);
    expect(r.releases.map((x) => x.platform)).toEqual(["ios", "android", "web"]);
    expect(r.canEdit).toBe(false);
    const write = (reason: string, minimumVersion = "1.0.0", forceUpdateBelow = "0.9.0") =>
      support.setOperatorRelease(
        {
          // android: config's own test drives the ios policy, so the two never race.
          platform: "android",
          idempotencyKey: idem(),
          minimumVersion,
          forceUpdateBelow,
          updateUrl: null,
          reason,
        },
        as,
      );
    await expect(write("Raise Android minimum for the launch")).rejects.toMatchObject({
      code: "not_found",
    });

    // Least privilege: the roster holder grants themself `releases` (keeping `roster`).
    await support.setOperatorRoster(
      {
        userId: W.operator.userID,
        idempotencyKey: idem(),
        capabilities: ["support", "roster", "platform_config", "billing", "releases"],
        reason: "Release manager for launch week",
      },
      as,
    );
    expect((await support.operatorReleases(as)).canEdit).toBe(true);
    await expect(write("short")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(write("Force above minimum is refused", "1.0.0", "1.2.0")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(await write("Raise Android minimum for the launch")).toMatchObject({
      platform: "android",
      minimumVersion: "1.0.0",
      forceUpdateBelow: "0.9.0",
    });

    const { entries } = await support.operatorTrail({}, as);
    expect(entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(["release.policy_changed", "roster.changed"]),
    );
    const rel = entries.find((e) => e.action === "release.policy_changed")!;
    expect(rel).toMatchObject({ tenantId: null, source: "action" });
  });

  it("roster: lists operators, refuses self-lockout, needs a reason", async () => {
    const as = { authData: W.operator };
    const { operators } = await support.operatorRoster(as);
    expect(operators.find((o) => o.userId === W.operator.userID)).toMatchObject({ you: true });
    await expect(
      support.setOperatorRoster(
        {
          userId: W.operator.userID,
          idempotencyKey: idem(),
          capabilities: ["support"],
          reason: "Dropping my own roster capability",
        },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      support.removeOperatorRoster(
        { userId: W.operator.userID, idempotencyKey: idem(), reason: "Removing myself by mistake" },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      support.setOperatorRoster(
        {
          userId: W.operator.userID,
          idempotencyKey: idem(),
          capabilities: ["support", "roster", "superuser"],
          reason: "Unknown capability is refused",
        },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("resetting another operator's second factor: roster asks, never self or a non-operator; a second operator approves", async () => {
    const as = { authData: W.operator };
    const colleague = await identity.createUser({
      email: `${testSlug("op2")}@example.test`,
      name: "Lina Lost",
      password: null,
      givenName: "Lina",
      familyName: "Lost",
    });
    await support.setOperatorRoster(
      {
        userId: colleague.userId,
        idempotencyKey: idem(),
        capabilities: ["support"],
        reason: "Second support operator for the launch",
      },
      as,
    );
    const reset = (userId: string, reason = "Lost phone, verified by video call") =>
      support.resetOperatorFactor({ userId, idempotencyKey: idem(), reason }, as);

    // Not for oneself, not for a member who is not on the roster, not without a reason.
    await expect(reset(W.operator.userID)).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(reset(W.owner.userID)).rejects.toMatchObject({ code: "not_found" });
    await expect(reset(colleague.userId, "short")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    // Without the roster capability the route is not_found, as for any operator route: a real
    // operator (on the roster with `support` only, second factor passed) is refused the same way.
    const supportOnly = {
      ...authAs({ tenantID: null, userID: colleague.userId, name: "Lina Lost" }),
      operator: true,
      secondFactor: "totp" as const,
    };
    await expect(
      support.resetOperatorFactor(
        {
          userId: W.operator.userID,
          idempotencyKey: idem(),
          reason: "Lost phone, verified by call",
        },
        { authData: supportOnly },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      support.resetOperatorFactor(
        {
          userId: colleague.userId,
          idempotencyKey: idem(),
          reason: "Lost phone, verified by call",
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    // Only an ask: a second operator with roster or platform_config approves it.
    const asked = await reset(colleague.userId);
    expect(asked).toMatchObject({ status: "pending", targetName: "Lina Lost" });
    const second = await operatorWithCapabilities(["roster"], { name: "Ravi Roster" });
    expect(
      await support.decideOperatorFactorReset(
        {
          id: asked.id,
          decision: "approve",
          idempotencyKey: idem(),
          reason: "Checked with Lina by video call",
        },
        { authData: second },
      ),
    ).toMatchObject({ status: "approved", reset: { totpRemoved: false, passkeysRemoved: 0 } });
    const { entries } = await support.operatorTrail({}, as);
    const row = entries.find((e) => e.action === "operator.factor_reset");
    expect(row).toMatchObject({ tenantId: null, source: "action", operatorName: "Ravi Roster" });
    expect(row?.body).toContain("Lina Lost");
    expect(row?.body).toContain("Checked with Lina by video call");
    expect(row?.body).not.toContain("@");
    const askRow = entries.find((e) => e.action === "operator.factor_reset_requested");
    expect(askRow).toMatchObject({ operatorName: "Sam Support" });
    expect(askRow?.body).toContain("Lost phone, verified by video call");
  });

  it("a global flag change lands in the trail as a platform-wide action", async () => {
    const as = { authData: W.operator };
    const { flags } = await support.operatorFlags(as);
    const f = flags.find((x) => x.type === "boolean")!;
    await support.setGlobalFlag(
      { idempotencyKey: idem(), key: f.key, value: null, reason: "Reset to default for launch" },
      as,
    );
    const { entries } = await support.operatorTrail({}, as);
    expect(entries.some((e) => e.action === "feature_flag.overridden" && e.tenantId === null)).toBe(
      true,
    );
  });
});
