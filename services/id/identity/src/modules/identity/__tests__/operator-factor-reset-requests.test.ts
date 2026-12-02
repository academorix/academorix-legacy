import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { testSlug } from "../../../../../../platform/service-kit/testing";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";

/*
 * ACA-2707 wave 0, identity's half of "Reset second step" on the roster: two operators, neither the
 * target; the approval clears the target's factors in its own transaction; every step and every
 * refusal is a security event in the Ops realm; a request nobody decides lapses visibly. The Support
 * Service's Ops endpoints in front of these are tested in support/operator-factor-reset.test.ts.
 * Written for `encore test`; not run on the build box.
 */

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | null }> {
  try {
    await p;
    return { code: "ok", stable: null };
  } catch (e) {
    const code = fieldOf(e, "code");
    return {
      code: typeof code === "string" ? code : String(e),
      stable: errorCodeOf(fieldOf(e, "details")) ?? null,
    };
  }
}

async function operator(label: string, capabilities: string[], name: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name,
    password: null,
    givenName: name.split(" ")[0] ?? "Op",
    familyName: name.split(" ")[1] ?? "Erator",
  });
  await support.devAddOperator({ userId: u.userId, capabilities });
  return { userId: u.userId, uuid: fromPublicId("user", u.userId), name };
}

/** The target's factors: a passkey, ten backup codes and a live session. */
async function withFactors(uuid: string) {
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${uuid}`}, ${"test-public-key"}, ${uuid}, ${`cred-${uuid}`}, 0, 'multiDevice', true)`;
  await issueBackupCodes(uuid);
  const ctx = await getAuth().$context;
  await ctx.internalAdapter.createSession(uuid);
}

const fresh = {
  secondFactor: "passkey",
  secondFactorAt: new Date().toISOString(),
  actingFor: false,
};
const freshNow = () => ({ ...fresh, secondFactorAt: new Date().toISOString() });
const staleFacts = () => ({
  ...fresh,
  secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString(),
});

const REASON = "Lost phone, checked on a video call";

const ask = (
  asker: { userId: string },
  target: { userId: string },
  facts: ReturnType<typeof freshNow> = freshNow(),
) =>
  identity.askOperatorFactorReset({
    targetId: target.userId,
    askerId: asker.userId,
    reason: REASON,
    ...facts,
  });

const decide = (
  id: string,
  decider: { userId: string },
  decision: "approve" | "decline" | "cancel",
  facts: ReturnType<typeof freshNow> = freshNow(),
) =>
  identity.decideOperatorFactorReset({
    requestId: id,
    decision,
    deciderId: decider.userId,
    ...facts,
  });

const count = async (table: "passkey" | "backup_codes" | "session", uuid: string) => {
  const row =
    table === "passkey"
      ? await db.queryRow<{
          n: number;
        }>`SELECT count(*)::int AS n FROM passkey WHERE "userId" = ${uuid}`
      : table === "backup_codes"
        ? await db.queryRow<{
            n: number;
          }>`SELECT count(*)::int AS n FROM backup_codes WHERE user_id = ${uuid}`
        : await db.queryRow<{
            n: number;
          }>`SELECT count(*)::int AS n FROM session WHERE "userId" = ${uuid}`;
  return row?.n ?? 0;
};

const eventsFor = async (request: string) =>
  db.queryAll<{
    action: string;
    actor_id: string | null;
    realm_kind: string | null;
    details: unknown;
  }>`
    SELECT action, actor_id, realm_kind, details FROM security_events
    WHERE details->>'request' = ${request} ORDER BY at`;

describe("Reset second step: two operators (identity)", () => {
  let asker: Awaited<ReturnType<typeof operator>>;
  let second: Awaited<ReturnType<typeof operator>>;
  let supportOnly: Awaited<ReturnType<typeof operator>>;

  beforeAll(async () => {
    asker = await operator("frask", ["roster"], "Rob Roster");
    second = await operator("frsec", ["platform_config"], "Pia Platform");
    supportOnly = await operator("frsup", ["support"], "Sid Support");
  });

  it("asking clears nothing; asking again returns the pending request; recorded", async () => {
    const target = await operator("frt1", ["support"], "Tia Target");
    await withFactors(target.uuid);
    const first = await ask(asker, target);
    expect(first).toMatchObject({
      created: true,
      request: {
        status: "pending",
        targetId: target.userId,
        targetName: "Tia Target",
        requestedById: asker.userId,
        reason: REASON,
      },
    });
    expect(await count("passkey", target.uuid)).toBe(1);
    const again = await ask(asker, target);
    expect(again).toMatchObject({ created: false, request: { id: first.request.id } });
    const events = await eventsFor(first.request.id);
    expect(events.map((e) => e.action)).toEqual(["operator_factor_reset.requested"]);
    expect(events[0]?.realm_kind).toBe("ops");
  });

  it("asking is refused (and recorded) without roster, without a fresh factor, or for oneself", async () => {
    const target = await operator("frt2", ["support"], "Ted Target");
    expect((await refusal(ask(supportOnly, target))).code).toBe("not_found");
    expect((await refusal(ask(asker, target, staleFacts()))).stable).toBe(
      "identity_factor_reset_stale_factor",
    );
    expect((await refusal(ask(asker, asker))).stable).toBe(
      "support_you_cannot_reset_your_own_second",
    );
    const refused = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE action = 'operator_factor_reset.refused' AND actor_id IN (${asker.userId}, ${supportOnly.userId})
        AND details->>'decision' = 'ask'`;
    expect(refused.map((e) => fieldOf(e.details, "reason"))).toEqual(
      expect.arrayContaining(["not_allowed", "stale_factor", "self"]),
    );
  });

  it("a single approver is refused: the asker can't approve or decline their own request", async () => {
    const target = await operator("frt3", ["support"], "Uma Target");
    const { request } = await ask(asker, target);
    for (const decision of ["approve", "decline"] as const)
      expect((await refusal(decide(request.id, asker, decision))).stable).toBe(
        "identity_factor_reset_single_approver",
      );
    const events = await eventsFor(request.id);
    expect(
      events
        .filter((e) => e.action === "operator_factor_reset.refused")
        .map((e) => fieldOf(e.details, "reason")),
    ).toEqual(["single_approver", "single_approver"]);
  });

  it("self-approval is refused: the target never decides the reset of their own factors", async () => {
    const target = await operator("frt4", ["roster", "platform_config"], "Val Target");
    const { request } = await ask(asker, target);
    expect((await refusal(decide(request.id, target, "approve"))).stable).toBe(
      "identity_factor_reset_self",
    );
  });

  it("refuses a second operator without roster or platform_config, or without a fresh factor", async () => {
    const target = await operator("frt5", ["support"], "Wyn Target");
    const { request } = await ask(asker, target);
    expect((await refusal(decide(request.id, supportOnly, "approve"))).code).toBe("not_found");
    expect((await refusal(decide(request.id, second, "approve", staleFacts()))).stable).toBe(
      "identity_factor_reset_stale_factor",
    );
    expect(
      (await refusal(decide(request.id, second, "approve", { ...freshNow(), actingFor: true })))
        .stable,
    ).toBe("identity_factor_reset_stale_factor");
  });

  it("a second operator's approval clears every factor and session of the target in one step, recorded with counts", async () => {
    const target = await operator("frt6", ["support"], "Xia Target");
    await withFactors(target.uuid);
    const { request } = await ask(asker, target);
    const r = await decide(request.id, second, "approve");
    expect(r.request).toMatchObject({ status: "approved", decidedById: second.userId });
    expect(r.reset).toMatchObject({ passkeysRemoved: 1, backupCodesRemoved: 10 });
    expect(r.reset?.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect(await count("passkey", target.uuid)).toBe(0);
    expect(await count("backup_codes", target.uuid)).toBe(0);
    expect(await count("session", target.uuid)).toBe(0);
    const approved = (await eventsFor(request.id)).find(
      (e) => e.action === "operator_factor_reset.approved",
    );
    expect(approved?.actor_id).toBe(second.userId);
    expect(fieldOf(approved?.details, "passkeys")).toBe(1);
    expect(fieldOf(approved?.details, "backupCodes")).toBe(10);
    // Decided once: a later decision by anyone is refused.
    expect((await refusal(decide(request.id, second, "decline"))).stable).toBe(
      "identity_factor_reset_not_pending",
    );
  });

  it("two approvals at once: exactly one clears the factors", async () => {
    const target = await operator("frt7", ["support"], "Yan Target");
    await withFactors(target.uuid);
    const other = await operator("frsec2", ["roster"], "Quin Roster");
    const { request } = await ask(asker, target);
    const both = await Promise.all([
      refusal(decide(request.id, second, "approve")),
      refusal(decide(request.id, other, "approve")),
    ]);
    expect(both.map((b) => b.code).sort()).toEqual(["failed_precondition", "ok"]);
    const approved = (await eventsFor(request.id)).filter(
      (e) => e.action === "operator_factor_reset.approved",
    );
    expect(approved).toHaveLength(1);
  });

  it("a decline and a withdrawal close a request without clearing anything", async () => {
    const target = await operator("frt8", ["support"], "Zed Target");
    await withFactors(target.uuid);
    const declined = await ask(asker, target);
    expect((await decide(declined.request.id, second, "decline")).request.status).toBe("declined");
    expect(await count("passkey", target.uuid)).toBe(1);

    const withdrawn = await ask(asker, target);
    expect(withdrawn.created).toBe(true);
    // Only the asker withdraws.
    expect((await refusal(decide(withdrawn.request.id, second, "cancel"))).code).toBe("not_found");
    expect((await decide(withdrawn.request.id, asker, "cancel", staleFacts())).request.status).toBe(
      "cancelled",
    );
    expect((await refusal(decide(withdrawn.request.id, second, "approve"))).stable).toBe(
      "identity_factor_reset_not_pending",
    );
    expect(await count("passkey", target.uuid)).toBe(1);
    expect((await eventsFor(declined.request.id)).map((e) => e.action)).toContain(
      "operator_factor_reset.declined",
    );
    expect((await eventsFor(withdrawn.request.id)).map((e) => e.action)).toContain(
      "operator_factor_reset.cancelled",
    );
  });

  it("a request nobody decides lapses after 24 hours, visibly and recorded, and can't be approved", async () => {
    const target = await operator("frt9", ["support"], "Ana Target");
    await withFactors(target.uuid);
    const { request } = await ask(asker, target);
    const window = Date.parse(request.expiresAt) - Date.parse(request.createdAt) - 24 * 3_600_000;
    expect(Math.abs(window)).toBeLessThan(60_000);
    await db.exec`UPDATE operator_factor_reset_requests SET expires_at = now() - interval '1 minute'
                  WHERE id = ${request.id}::uuid`;
    const { requests } = await identity.listOperatorFactorResets();
    expect(requests.find((r) => r.id === request.id)?.status).toBe("lapsed");
    expect((await refusal(decide(request.id, second, "approve"))).stable).toBe(
      "identity_factor_reset_not_pending",
    );
    expect(await count("passkey", target.uuid)).toBe(1);
    expect((await eventsFor(request.id)).map((e) => e.action)).toContain(
      "operator_factor_reset.lapsed",
    );
    // A new ask after the lapse is a new request.
    const again = await ask(asker, target);
    expect(again.created).toBe(true);
    expect(again.request.id).not.toBe(request.id);
  });
});
