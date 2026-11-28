import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { RECOVERY_WAIT_MS } from "./operator-recovery-rule";

/*
 * ACA-2707: operator recovery end to end (identity/operator-recovery.ts with the Support Service's
 * Ops endpoints, support/operator-recovery.ts). Written for `encore test`; not run on the build box.
 *
 * The requester has a passkey they can no longer use and signs in with the email link (a session
 * with no second factor). Approvers are other operators.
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

async function call(name: string, headers: Headers): Promise<Response> {
  const route: unknown = Reflect.get(getAuth().api, name);
  if (typeof route !== "function") throw new Error(`no route ${name}`);
  try {
    const r: unknown = await route({ headers, query: {}, asResponse: true });
    if (!(r instanceof Response)) throw new Error("not a Response");
    return r;
  } catch (e) {
    const status = fieldOf(e, "statusCode");
    if (typeof status !== "number") throw e;
    return new Response(JSON.stringify(fieldOf(e, "body") ?? {}), { status });
  }
}

async function operatorAccount(label: string, capabilities: string[], name = "Rae Recover") {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name,
    password: null,
    givenName: name.split(" ")[0] ?? "Rae",
    familyName: name.split(" ")[1] ?? "Recover",
  });
  await support.devAddOperator({ userId: u.userId, capabilities });
  return { userId: u.userId, uuid: fromPublicId("user", u.userId), name };
}

async function addPasskey(uuid: string) {
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${uuid}`}, ${"test-public-key"}, ${uuid}, ${`cred-${uuid}`}, 0, 'multiDevice', true)`;
}

/** An email-link session: no second factor. */
async function linkSession(uuid: string) {
  const ctx = await getAuth().$context;
  const s = await ctx.internalAdapter.createSession(uuid);
  if (!s) throw new Error("no session");
  const authData = await resolveAuth({ authorization: `Bearer ${s.token}` });
  return { token: s.token, headers: new Headers({ authorization: `Bearer ${s.token}` }), authData };
}

/** An operator whose session proved a passkey `minutesAgo` minutes ago. */
function operatorAuth(o: { userId: string; name: string }, minutesAgo = 0): AuthData {
  return {
    ...authAs({ tenantID: null, userID: o.userId, name: o.name }),
    operator: true,
    secondFactor: "passkey",
    secondFactorAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  };
}

const decide = (id: string, decision: "approve" | "decline", as: AuthData) =>
  support.decideOperatorRecovery(
    { id, decision, idempotencyKey: idem(), reason: "Verified by a video call with them" },
    { authData: as },
  );

/** Let the waiting period pass for one request (the database clock; no sleeping). */
const endWait = (id: string) =>
  db.exec`UPDATE operator_recovery_requests SET wait_until = now() - interval '1 minute'
          WHERE id = ${id}::uuid`;

describe("operator recovery", () => {
  let requester: Awaited<ReturnType<typeof operatorAccount>>;
  let approver: Awaited<ReturnType<typeof operatorAccount>>;
  let supportOnly: Awaited<ReturnType<typeof operatorAccount>>;

  beforeAll(async () => {
    requester = await operatorAccount("recreq", ["support"], "Rae Requester");
    await addPasskey(requester.uuid);
    approver = await operatorAccount("recapp", ["platform_config"], "Ada Approver");
    supportOnly = await operatorAccount("recsup", ["support"], "Sol Support");
  });

  it("asking makes one pending request with the 24-hour wait; asking again returns it", async () => {
    const s = await linkSession(requester.uuid);
    const first = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    expect(first.status).toBe("pending");
    const wait = Date.parse(first.waitUntil) - Date.parse(first.createdAt);
    expect(Math.abs(wait - RECOVERY_WAIT_MS)).toBeLessThan(60_000);
    const again = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    expect(again.id).toBe(first.id);
    const mine = await identity.myOperatorRecovery({ authData: s.authData });
    expect(mine).toMatchObject({
      request: { id: first.id, status: "pending" },
      canEnrolNow: false,
    });
    expect(mine.waitHours).toBe(24);
    // Recorded (ids only).
    const events = await identity.mySecurityEvents({}, { authData: s.authData });
    expect(events.events.map((e) => e.action)).toContain("operator_recovery.requested");
    // Asking restored nothing: the session still has no second factor.
    const after = await resolveAuth({ authorization: `Bearer ${s.token}` });
    expect(after.secondFactor ?? null).toBeNull();
  });

  it("only an operator may ask (anyone else: not_found)", async () => {
    const u = await identity.createUser({
      email: `${testSlug("recmem")}@example.test`,
      name: "Mo Member",
      password: null,
      givenName: "Mo",
      familyName: "Member",
    });
    const s = await linkSession(fromPublicId("user", u.userId));
    expect(
      (
        await refusal(
          identity.requestOperatorRecovery({ idempotencyKey: idem() }, { authData: s.authData }),
        )
      ).code,
    ).toBe("not_found");
  });

  it("refuses an approval before the waiting period, and records the refusal", async () => {
    const { request } = await identity.myOperatorRecovery({
      authData: (await linkSession(requester.uuid)).authData,
    });
    const id = request?.id ?? "";
    const r = await refusal(decide(id, "approve", operatorAuth(approver)));
    expect(r).toEqual({
      code: "failed_precondition",
      stable: "identity_operator_recovery_waiting",
    });
    const events = await identity.mySecurityEvents({}, { authData: operatorAuth(approver) });
    expect(events.events.map((e) => e.action)).toContain("operator_recovery.refused");
  });

  it("refuses an operator without platform_config", async () => {
    const { request } = await identity.myOperatorRecovery({
      authData: (await linkSession(requester.uuid)).authData,
    });
    const id = request?.id ?? "";
    await endWait(id);
    expect((await refusal(decide(id, "approve", operatorAuth(supportOnly)))).code).toBe(
      "not_found",
    );
    // Identity checks the roster itself, whatever a caller passes.
    const direct = await refusal(
      identity.decideOperatorRecovery({
        requestId: id,
        decision: "approve",
        approverId: supportOnly.userId,
        approverSecondFactor: "passkey",
        approverSecondFactorAt: new Date().toISOString(),
        approverActingFor: false,
      }),
    );
    expect(direct.code).toBe("not_found");
  });

  it("refuses an approver whose own second factor is not fresh", async () => {
    const { request } = await identity.myOperatorRecovery({
      authData: (await linkSession(requester.uuid)).authData,
    });
    const id = request?.id ?? "";
    const stale = await refusal(decide(id, "approve", operatorAuth(approver, 11)));
    expect(stale).toEqual({ code: "permission_denied", stable: "operator_step_up_required" });
    const direct = await refusal(
      identity.decideOperatorRecovery({
        requestId: id,
        decision: "approve",
        approverId: approver.userId,
        approverSecondFactor: "passkey",
        approverSecondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString(),
        approverActingFor: false,
      }),
    );
    expect(direct).toEqual({
      code: "permission_denied",
      stable: "identity_operator_recovery_stale_factor",
    });
  });

  it("refuses self-approval, even by an operator holding platform_config", async () => {
    const selfish = await operatorAccount("recself", ["platform_config"], "Sid Self");
    await addPasskey(selfish.uuid);
    const s = await linkSession(selfish.uuid);
    const req = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    await endWait(req.id);
    const r = await refusal(decide(req.id, "approve", operatorAuth(selfish)));
    expect(r).toEqual({ code: "permission_denied", stable: "identity_operator_recovery_self" });
    const listed = await support.operatorRecoveryRequests({ authData: operatorAuth(selfish) });
    expect(listed.requests.find((x) => x.id === req.id)).toMatchObject({
      canApprove: false,
      canDecline: false,
    });
  });

  it("an approval lets only the NEXT sign-in enrol a factor, and grants no operator authority", async () => {
    const before = await linkSession(requester.uuid);
    const { request } = await identity.myOperatorRecovery({ authData: before.authData });
    const id = request?.id ?? "";
    const listed = await support.operatorRecoveryRequests({ authData: operatorAuth(approver) });
    expect(listed.requests.find((x) => x.id === id)).toMatchObject({
      status: "pending",
      requesterName: "Rae Requester",
      canApprove: true,
    });
    expect(await decide(id, "approve", operatorAuth(approver))).toEqual({ status: "approved" });
    const approvals = await identity.mySecurityEvents({}, { authData: operatorAuth(approver) });
    expect(approvals.events.map((e) => e.action)).toContain("operator_recovery.approved");

    // The session from before the approval may not enrol; a new sign-in may.
    expect((await identity.myOperatorRecovery({ authData: before.authData })).canEnrolNow).toBe(
      false,
    );
    const refused = await call("generatePasskeyRegistrationOptions", before.headers);
    expect(refused.status).toBe(403);
    const next = await linkSession(requester.uuid);
    expect((await identity.myOperatorRecovery({ authData: next.authData })).canEnrolNow).toBe(true);
    const allowed = await call("generatePasskeyRegistrationOptions", next.headers);
    expect(allowed.status).toBe(200);

    // No operator authority from the approval itself: no factor on the session, Ops stays closed.
    const a = await resolveAuth({ authorization: `Bearer ${next.token}` });
    expect(a.secondFactor ?? null).toBeNull();
    expect((await support.supportSession({ authData: a })).operatorFactor).toBe(false);
    // Nor any account change beyond enrolment (signing others out needs a proved factor).
    const revoke = await call("revokeOtherSessions", next.headers);
    expect(revoke.status).toBe(403);

    // A second decision on the same request is refused.
    expect((await refusal(decide(id, "decline", operatorAuth(approver)))).stable).toBe(
      "identity_operator_recovery_not_pending",
    );
  });

  it("a decline is recorded and the requester can ask again", async () => {
    const other = await operatorAccount("recdecl", ["support"], "Dee Declined");
    await addPasskey(other.uuid);
    const s = await linkSession(other.uuid);
    const req = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    // A decline may come before the wait ends.
    expect(await decide(req.id, "decline", operatorAuth(approver))).toEqual({ status: "declined" });
    const events = await identity.mySecurityEvents({}, { authData: operatorAuth(approver) });
    expect(events.events.map((e) => e.action)).toContain("operator_recovery.declined");
    const again = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    expect(again.id).not.toBe(req.id);
    expect(again.status).toBe("pending");
  });

  it("an unused approval lapses visibly (recorded), never silently", async () => {
    const late = await operatorAccount("reclate", ["support"], "Lou Late");
    await addPasskey(late.uuid);
    const s = await linkSession(late.uuid);
    const req = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    await endWait(req.id);
    await decide(req.id, "approve", operatorAuth(approver));
    await db.exec`UPDATE operator_recovery_requests SET usable_until = now() - interval '1 minute'
                  WHERE id = ${req.id}::uuid`;
    const mine = await identity.myOperatorRecovery({ authData: s.authData });
    expect(mine.request?.status).toBe("lapsed");
    expect(mine.canEnrolNow).toBe(false);
    const events = await db.queryAll<{ action: string }>`
      SELECT action FROM security_events WHERE details->>'request' = ${req.id}`;
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining([
        "operator_recovery.requested",
        "operator_recovery.approved",
        "operator_recovery.lapsed",
      ]),
    );
  });
});
