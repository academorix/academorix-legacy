import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import { withGlobal } from "@academorix/db";
import { OperatorTenantLogRow } from "./entities";
import { getOrm } from "./orm";
import { rosterAdd } from "./internal";
import { PAUSED_ACTION, RESUMED_ACTION } from "./revocation-check-rule";

/*
 * ACA-2919 kill switch (CTO FIG-88, 30 Nov), Encore suite: written, run on the test track (no
 * Encore suites on box 1). The pure rules are identity's token-revocation-switch-rule.test.ts and
 * revocation-check-rule.test.ts here.
 */

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

/** An operator's AuthData (the Ops claim already passed), with a fresh strong factor or not. */
const operatorAuth = (userID: string, fresh: boolean) => ({
  ...authAs({ tenantID: null, userID, name: "Ops operator" }),
  operator: true,
  secondFactor: "passkey" as const,
  secondFactorAt: fresh ? new Date().toISOString() : new Date(Date.now() - 3_600_000).toISOString(),
});

describe("ACA-2919 kill switch: the Ops incident pause", () => {
  it("a non-operator is refused (not_found), at Ops and at identity", async () => {
    const member = {
      ...authAs({ tenantID: null, userID: "usr_0000000000000000000000000a", name: "M" }),
    };
    expect(
      await codeOf(
        support.operatorPauseTokenRevocationCheck(
          { idempotencyKey: crypto.randomUUID(), reason: "incident drill, no real outage" },
          { authData: member },
        ),
      ),
    ).toBe("support_not_found");
    expect(
      await codeOf(identity.pauseTokenRevocationCheck({ reason: "drill" }, { authData: member })),
    ).toBe("identity_not_found");
  });

  it("an operator without a fresh second factor is asked to step up", async () => {
    expect(
      await codeOf(
        identity.pauseTokenRevocationCheck(
          { reason: "drill" },
          { authData: operatorAuth("usr_0000000000000000000000000b", false) },
        ),
      ),
    ).toBe("operator_step_up_required");
  });

  it("a pause writes the audit row, holds 60 minutes, never extends, and can end early", async () => {
    const auth = operatorAuth("usr_0000000000000000000000000c", true);
    const first = await identity.pauseTokenRevocationCheck({ reason: "drill" }, { authData: auth });
    expect(Date.parse(first.pause.resumesAt) - Date.parse(first.pause.pausedAt)).toBe(3_600_000);
    const again = await identity.pauseTokenRevocationCheck({ reason: "drill" }, { authData: auth });
    expect(again.alreadyPaused).toBe(true);
    expect(again.pause.resumesAt).toBe(first.pause.resumesAt);
    const state = await identity.tokenRevocationCheckState({ authData: auth });
    expect(state.enforced).toBe(false);
    expect(
      (await identity.resumeTokenRevocationCheck({ reason: "done" }, { authData: auth })).resumed,
    ).toBe(true);
    expect((await identity.tokenRevocationCheckState({ authData: auth })).enforced).toBe(true);
  });

  it("the Ops pause writes its operator trail row (the audit), then ends early with its own", async () => {
    const u = await identity.createUser({
      email: `ops-${crypto.randomUUID()}@example.test`,
      name: "Rana Ops",
      password: null,
      givenName: "Rana",
      familyName: "Ops",
    });
    await rosterAdd(null, {
      userId: u.userId,
      capabilities: ["platform_config"],
      reason: "test track: the revoked-before check pause",
    });
    const auth = {
      ...operatorAuth(u.userId, true),
      operatorSession: { state: "active" },
    } as unknown as ReturnType<typeof authAs>;
    const reason = "INC-drill: revocation reads time out on one region";
    const out = await support.operatorPauseTokenRevocationCheck(
      { idempotencyKey: crypto.randomUUID(), reason },
      { authData: auth },
    );
    const rows = await withGlobal(await getOrm(), (em) =>
      em.find(OperatorTenantLogRow, { action: PAUSED_ACTION, operatorUserId: u.userId as never }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tenantId ?? null).toBeNull();
    expect(rows[0]?.body).toContain(out.pause.resumesAt);
    expect(rows[0]?.body).toContain(reason);
    await support.operatorResumeTokenRevocationCheck(
      { idempotencyKey: crypto.randomUUID(), reason: "drill over, the check is back on" },
      { authData: auth },
    );
    const ended = await withGlobal(await getOrm(), (em) =>
      em.find(OperatorTenantLogRow, { action: RESUMED_ACTION, operatorUserId: u.userId as never }),
    );
    expect(ended).toHaveLength(1);
  });
});
