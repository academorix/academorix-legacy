import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";
import { identity, notifications, support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "../../../service-kit/synthetic-auth";
import { withGlobal } from "@academorix/db";
import { OperatorTenantLogRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { rosterAdd } from "../modules/support_access/actions/internal.action";
import { PAUSED_ACTION, RESUMED_ACTION } from "../modules/support/actions/revocation-check-rule";

/*
 * ACA-2919 kill switch (CTO FIG-88, 30 Nov), Encore suite: written, run on the test track (no
 * Encore suites on box 1). The pure rules are identity's token-revocation-switch-rule.test.ts and
 * revocation-check-rule.test.ts here (r4b: the endpoint's order, every refusal, the notices); the
 * 60-minute end against the database is identity's token-revocation-switch.test.ts.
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
    const { auth, userId } = await rosteredOperator(true);
    const u = { userId };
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

  it("r4b: through Ops, a rostered operator without step-up is refused and nothing is written", async () => {
    const { auth, userId } = await rosteredOperator(false);
    expect(
      await codeOf(
        support.operatorPauseTokenRevocationCheck(
          { idempotencyKey: crypto.randomUUID(), reason: "INC-drill: no step-up given" },
          { authData: auth },
        ),
      ),
    ).toBe("operator_step_up_required");
    const rows = await withGlobal(await getOrm(), (em) =>
      em.find(OperatorTenantLogRow, { action: PAUSED_ACTION, operatorUserId: userId as never }),
    );
    expect(rows).toHaveLength(0);
    expect((await identity.tokenRevocationCheckState({ authData: auth })).pause).toBeNull();
  });

  it("r4b: through Ops, a pause without a reason is refused (and a short one)", async () => {
    const { auth } = await rosteredOperator(true);
    for (const reason of ["", "   ", "short"])
      expect(
        await codeOf(
          support.operatorPauseTokenRevocationCheck(
            { idempotencyKey: crypto.randomUUID(), reason },
            { authData: auth },
          ),
        ),
      ).toBe("support_reason_must_be_characters");
    expect((await identity.tokenRevocationCheckState({ authData: auth })).enforced).toBe(true);
  });

  it("r4b: a pause emails every operator (the one who paused included) and tells the owners", async () => {
    const { auth, email } = await rosteredOperator(true);
    const mail = vi.spyOn(notifications, "sendTransactionalEmail");
    const intents = vi.spyOn(notifications, "emitIntents");
    try {
      const out = await support.operatorPauseTokenRevocationCheck(
        { idempotencyKey: crypto.randomUUID(), reason: "INC-drill: the owners and Ops are told" },
        { authData: auth },
      );
      expect(out.alreadyPaused).toBe(false);
      const to = mail.mock.calls.map(([req]) => (req as { to: string }).to);
      expect(to).toContain(email);
      // The owners' notice is sent after identity's commit, not awaited by the operator.
      await vi.waitFor(
        () => {
          const keys = intents.mock.calls.flatMap(([req]) =>
            ((req as { intents?: { dedupeKey?: string }[] }).intents ?? []).map((i) => i.dedupeKey),
          );
          expect(keys).toContain(`token-revocation-check-paused:${out.pause.id}`);
        },
        { timeout: 10_000 },
      );
    } finally {
      mail.mockRestore();
      intents.mockRestore();
      await support.operatorResumeTokenRevocationCheck(
        { idempotencyKey: crypto.randomUUID(), reason: "drill over, the check is back on" },
        { authData: auth },
      );
    }
  });
});

/** A rostered operator (`platform_config`) with an active Ops session; a fresh factor or a stale one. */
async function rosteredOperator(fresh: boolean) {
  const email = `ops-${crypto.randomUUID()}@example.test`;
  const u = await identity.createUser({
    email,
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
  // A whole OperatorSessionInfo, as the authHandler builds it: Encore parses AuthData on every call, and
  // a partial one (`{ state }` alone, hidden from tsc by a cast) is refused before the endpoint runs
  // ("unable to parse request: invalid auth data").
  const auth: AuthData = {
    ...operatorAuth(u.userId, fresh),
    operatorSession: {
      state: "active",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      idleMinutes: 30,
    },
  };
  return { auth, userId: u.userId, email };
}
