import { createHmac } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { RECOVERY_USABLE_MS, RECOVERY_WAIT_MS } from "./operator-recovery-rule";
import {
  noteTotpTurningOn,
  settleFactorOn,
  spendApprovedRecoveries,
  usableRecoveryFor,
} from "./operator-recovery-store";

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

/** A Better Auth route with a body, called as a browser would: the answer as a Response. */
async function callWith(name: string, body: unknown, headers: Headers): Promise<Response> {
  const route: unknown = Reflect.get(getAuth().api, name);
  if (typeof route !== "function") throw new Error(`no route ${name}`);
  try {
    const r: unknown = await route({ body, headers, asResponse: true });
    if (!(r instanceof Response)) throw new Error("not a Response");
    return r;
  } catch (e) {
    const status = fieldOf(e, "statusCode");
    if (typeof status !== "number") throw e;
    return new Response(JSON.stringify(fieldOf(e, "body") ?? {}), { status });
  }
}

const stringsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** The six-digit code an authenticator shows now for a totpURI's base32 secret (RFC 6238). */
function totpNow(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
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

  /** A requester with an approved recovery past its wait, and a sign-in made after the approval. */
  async function approvedRequester(label: string, name: string) {
    const who = await operatorAccount(label, ["support"], name);
    await addPasskey(who.uuid);
    const asking = await linkSession(who.uuid);
    const req = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: asking.authData },
    );
    await endWait(req.id);
    expect(await decide(req.id, "approve", operatorAuth(approver))).toEqual({ status: "approved" });
    return { who, req, next: await linkSession(who.uuid) };
  }

  const statusOf = async (id: string) =>
    (
      await db.queryRow<{ status: string }>`
        SELECT status FROM operator_recovery_requests WHERE id = ${id}::uuid`
    )?.status;

  it("an authenticator set up through recovery: no usable code before its first code, and the approval is spent by it (ACA-2707 D1, D2)", async () => {
    const { who, req, next } = await approvedRequester("rectotp", "Tia Totp");
    const enable = await callWith("enableTwoFactor", {}, next.headers);
    expect(enable.status).toBe(200);
    const enabled: unknown = await enable.json();
    const codes = stringsOf(fieldOf(enabled, "backupCodes"));
    expect(codes).toHaveLength(10);

    // D1: the codes shown at the set-up open nothing while the app is not on.
    const early = await refusal(
      identity.stepUp(
        { idempotencyKey: idem(), code: codes[0] ?? "" },
        { authData: next.authData },
      ),
    );
    expect(early.code).not.toBe("ok");
    const still = await resolveAuth({ authorization: `Bearer ${next.token}` });
    expect(still.secondFactor ?? null).toBeNull();
    expect((await support.supportSession({ authData: still })).operatorFactor).toBe(false);
    // A set-up alone does not spend the approval (its first code still needs it).
    expect(await statusOf(req.id)).toBe("approved");

    // The app's first code turns it on. Better Auth replaces the session; the approval is spent
    // anyway (D2: by the account, not the replaced session), and recorded.
    const secret = new URL(String(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
    const verify = await callWith("verifyTOTP", { code: totpNow(secret) }, next.headers);
    expect(verify.status).toBe(200);
    expect(await statusOf(req.id)).toBe("used");
    const used = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE action = 'operator_recovery.used' AND details->>'request' = ${req.id}`;
    expect(used.map((e) => fieldOf(e.details, "factor"))).toEqual(["totp"]);

    // Someone holding only the inbox signs in later: nothing more can be enrolled.
    const later = await linkSession(who.uuid);
    expect(await usableRecoveryFor(who.uuid, new Date())).toBeNull();
    expect((await identity.myOperatorRecovery({ authData: later.authData })).canEnrolNow).toBe(
      false,
    );
    expect((await call("generatePasskeyRegistrationOptions", later.headers)).status).toBe(403);
    expect((await callWith("enableTwoFactor", {}, later.headers)).status).toBe(403);

    // The codes from the set-up are the account's codes now, and count as a real factor.
    await identity.stepUp(
      { idempotencyKey: idem(), code: codes[1] ?? "" },
      { authData: later.authData },
    );
    expect((await resolveAuth({ authorization: `Bearer ${later.token}` })).secondFactor).toBe(
      "backup_code",
    );
  });

  it("spending is keyed by the account, once, and leaves a lapsed approval to read as lapsed", async () => {
    const { who, req } = await approvedRequester("recspend", "Sam Spend");
    expect(await spendApprovedRecoveries(who.uuid, "passkey")).toEqual([req.id]);
    expect(await statusOf(req.id)).toBe("used");
    expect(await spendApprovedRecoveries(who.uuid, "passkey")).toEqual([]);
    const events = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE action = 'operator_recovery.used' AND details->>'request' = ${req.id}`;
    expect(events.map((e) => fieldOf(e.details, "factor"))).toEqual(["passkey"]);

    const old = await approvedRequester("recspendold", "Ola Old");
    await db.exec`UPDATE operator_recovery_requests SET usable_until = now() - interval '1 minute'
                  WHERE id = ${old.req.id}::uuid`;
    expect(await spendApprovedRecoveries(old.who.uuid, "totp")).toEqual([]);
    expect(
      (await identity.myOperatorRecovery({ authData: old.next.authData })).request?.status,
    ).toBe("lapsed");
  });

  // --- ACA-2707 D4 -------------------------------------------------------------------------------

  /** Turn the account's authenticator on directly (as an enrolled operator's would be). */
  async function totpOn(uuid: string) {
    await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
      VALUES (${`tf-${uuid}`}, ${"not-a-real-secret"}, ${""}, ${uuid}, true)`;
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
  }

  const setUpOf = async (uuid: string) =>
    db.queryRow<{ verified: boolean | null }>`
      SELECT verified FROM "twoFactor" WHERE "userId" = ${uuid}`;

  const pendingCodes = async (uuid: string) =>
    (
      await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM backup_codes WHERE user_id = ${uuid} AND pending`
    )?.n ?? 0;

  const eventsOf = async (action: string, actor: string) =>
    db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events WHERE action = ${action} AND actor_id = ${actor}`;

  it("D4: an approval is usable for 24 hours from the approval, not 7 days", async () => {
    const { req } = await approvedRequester("rec24h", "Hal Hours");
    const row = await db.queryRow<{ decided_at: Date; usable_until: Date }>`
      SELECT decided_at, usable_until FROM operator_recovery_requests WHERE id = ${req.id}::uuid`;
    const window = (row?.usable_until.getTime() ?? 0) - (row?.decided_at.getTime() ?? 0);
    expect(Math.abs(window - 24 * 3_600_000)).toBeLessThan(60_000);
    expect(RECOVERY_USABLE_MS).toBe(24 * 3_600_000);
  });

  it("D4: get-totp-uri is refused (403) for an approved-recovery session on an account whose authenticator is on", async () => {
    const who = await operatorAccount("rectotpon", ["support"], "Uri Existing");
    await totpOn(who.uuid);
    const asking = await linkSession(who.uuid);
    const req = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: asking.authData },
    );
    await endWait(req.id);
    expect(await decide(req.id, "approve", operatorAuth(approver))).toEqual({ status: "approved" });
    const next = await linkSession(who.uuid);
    expect((await identity.myOperatorRecovery({ authData: next.authData })).canEnrolNow).toBe(true);

    // The existing secret is never read back through a recovery.
    const uri = await callWith("getTOTPURI", {}, next.headers);
    expect(uri.status).toBe(403);
    expect(JSON.stringify(await uri.json())).not.toContain("otpauth");
    // Nor re-keyed: Better Auth refuses a new set-up while an authenticator is on.
    expect((await callWith("enableTwoFactor", {}, next.headers)).status).toBe(400);
    // The backup codes, turning two-step off and the account stay closed too.
    expect((await callWith("generateBackupCodes", {}, next.headers)).status).toBe(403);
    expect((await callWith("disableTwoFactor", {}, next.headers)).status).toBe(403);
    expect((await call("revokeOtherSessions", next.headers)).status).toBe(403);
    // What a recovery does open: a passkey registration.
    expect((await call("generatePasskeyRegistrationOptions", next.headers)).status).toBe(200);
    // Nothing above spent the approval.
    expect(await statusOf(req.id)).toBe("approved");
  });

  it("D4: a set-up whose pending codes are gone, turned on through recovery, issues codes, spends the approval and records it", async () => {
    const { who, req, next } = await approvedRequester("recstale", "Sue Stale");
    const enable = await callWith("enableTwoFactor", {}, next.headers);
    expect(enable.status).toBe(200);
    const enabled: unknown = await enable.json();
    const secret = new URL(String(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
    // An older set-up: its pending codes are gone (made before pending codes existed, or lost).
    await db.exec`DELETE FROM backup_codes WHERE user_id = ${who.uuid} AND pending`;
    expect(await pendingCodes(who.uuid)).toBe(0);

    const verify = await callWith("verifyTOTP", { code: totpNow(secret) }, next.headers);
    expect(verify.status).toBe(200);
    // Keyed on "this request turned two-step on", not on pending rows: new codes in the answer.
    const codes = stringsOf(fieldOf(await verify.json(), "backupCodes"));
    expect(codes).toHaveLength(10);
    expect(await statusOf(req.id)).toBe("used");
    const used = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE action = 'operator_recovery.used' AND details->>'request' = ${req.id}`;
    expect(used.map((e) => fieldOf(e.details, "factor"))).toEqual(["totp"]);
    const issued = await eventsOf("backup_codes.issued", who.userId);
    expect(issued.map((e) => fieldOf(e.details, "via"))).toEqual(["recovery"]);

    // The codes in that answer are the account's codes.
    const later = await linkSession(who.uuid);
    await identity.stepUp(
      { idempotencyKey: idem(), code: codes[0] ?? "" },
      { authData: later.authData },
    );
    expect((await resolveAuth({ authorization: `Bearer ${later.token}` })).secondFactor).toBe(
      "backup_code",
    );
  });

  it("D4: the next sign-in after an approval drops a set-up left unconfirmed, so it can't be turned on without codes", async () => {
    const { who, req, next } = await approvedRequester("recdrop", "Dot Dropped");
    const enable = await callWith("enableTwoFactor", {}, next.headers);
    expect(enable.status).toBe(200);
    const secret =
      new URL(String(fieldOf(await enable.json(), "totpURI"))).searchParams.get("secret") ?? "";
    expect((await setUpOf(who.uuid))?.verified).toBe(false);
    expect(await pendingCodes(who.uuid)).toBe(10);

    // A new recovery session starts: the unconfirmed set-up and its pending codes are gone.
    const again = await linkSession(who.uuid);
    expect(await setUpOf(who.uuid)).toBeNull();
    expect(await pendingCodes(who.uuid)).toBe(0);
    // Its first code turns nothing on; the approval stays usable for a fresh set-up.
    const verify = await callWith("verifyTOTP", { code: totpNow(secret) }, again.headers);
    expect(verify.status).toBe(400);
    const on = await db.queryRow<{ on: boolean | null }>`
      SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${who.uuid}`;
    expect(on?.on ?? false).toBe(false);
    expect(await statusOf(req.id)).toBe("approved");
  });

  it("D4: an invited operator's new session drops a stale set-up too", async () => {
    // devAddOperator puts them on the roster, invited (no factor yet, inside the window).
    const invited = await operatorAccount("recinvstale", ["support"], "Ivy Invited");
    const first = await linkSession(invited.uuid);
    const enable = await callWith("enableTwoFactor", {}, first.headers);
    expect(enable.status).toBe(200);
    const secret =
      new URL(String(fieldOf(await enable.json(), "totpURI"))).searchParams.get("secret") ?? "";
    await linkSession(invited.uuid);
    expect(await setUpOf(invited.uuid)).toBeNull();
    expect(await pendingCodes(invited.uuid)).toBe(0);
    expect((await callWith("verifyTOTP", { code: totpNow(secret) }, first.headers)).status).toBe(
      400,
    );
  });

  it("D4: two requests turning a passkey on at once spend the approval exactly once, codes once", async () => {
    const { who, req } = await approvedRequester("recrace", "Ray Race");
    const both = await Promise.all([
      settleFactorOn(who.uuid, "passkey"),
      settleFactorOn(who.uuid, "passkey"),
    ]);
    expect(both.map((r) => r?.recovered.length ?? 0).sort()).toEqual([0, 1]);
    expect(both.filter((r) => r?.codes).map((r) => r?.codes?.length)).toEqual([10]);
    expect(await statusOf(req.id)).toBe("used");
    const used = await db.queryAll<{ id: string }>`
      SELECT id FROM security_events
      WHERE action = 'operator_recovery.used' AND details->>'request' = ${req.id}`;
    expect(used).toHaveLength(1);
    expect(await eventsOf("backup_codes.issued", who.userId)).toHaveLength(1);
  });

  it("D4: two first codes at once settle once (the turning-on note is claimed by one)", async () => {
    const { who, req, next } = await approvedRequester("recrace2", "Ria Race");
    expect((await callWith("enableTwoFactor", {}, next.headers)).status).toBe(200);
    // Both requests found two-step off before the route ...
    await noteTotpTurningOn(who.uuid);
    await noteTotpTurningOn(who.uuid);
    // ... and the route turned it on (what Better Auth does with a right first code).
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${who.uuid}`;
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${who.uuid}`;
    const both = await Promise.all([
      settleFactorOn(who.uuid, "totp"),
      settleFactorOn(who.uuid, "totp"),
    ]);
    const settled = both.filter((r) => r !== null);
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ recovered: [req.id], activated: 10, codes: null });
    expect(await statusOf(req.id)).toBe("used");
    // A later code for the authenticator (now on) settles nothing.
    expect(await settleFactorOn(who.uuid, "totp")).toBeNull();
  });
});
