import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, support } from "~encore/clients";

import { operatorFactorPresent, operatorFactorSatisfied } from "#lib/support-access";
import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../../identity/services/auth.service";
import { issueBackupCodes } from "../../identity/actions/backup-codes";
import { getAuth } from "../../identity/services/better-auth.service";
import { operatorSessionMarks } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { forgetSupportCaches } from "../../identity/actions/impersonation.action";
import {
  forgetOperatorSession,
  lockOperatorSession,
  operatorSessionInfo,
  operatorSessionPolicy,
  operatorSessionPolicyForTest,
} from "../services/operator-session.service";

/*
 * The operator session policy through the real authHandler: a roster member's session loses
 * operator authority at the idle timeout (and gets it back with a fresh factor), loses it for
 * good at the operator maximum age, and loses it within the cache window once the account has
 * no second factor — while the same session keeps working for the account's member use. A
 * member who is not on the roster, an API key and an Impersonation Session carry no policy.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

async function signedIn(label: string, name: string) {
  const email = `${testSlug(label)}@example.test`;
  const user = await identity.createUser({
    email,
    name,
    password,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Test",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const uuid = fromPublicId("user", user.userId);
  const row = await db.queryRow<{ id: string }>`SELECT id FROM session WHERE token = ${token}`;
  return { userId: user.userId, uuid, token, sessionId: row!.id };
}

describe("operator session policy (authHandler)", () => {
  let op: Awaited<ReturnType<typeof signedIn>>;
  let member: Awaited<ReturnType<typeof signedIn>>;
  const auth = (token = op.token) => resolveAuth({ authorization: `Bearer ${token}` });
  const fresh = async () => {
    forgetSupportCaches();
    await forgetOperatorSession();
  };
  /** Move the session's creation and factor times back, and forget its activity mark. */
  const age = async (o: { createdMin?: number; factorMin?: number | null }) => {
    if (o.createdMin !== undefined)
      await db.exec`UPDATE session SET "createdAt" = now() - make_interval(mins => ${o.createdMin}) WHERE id = ${op.sessionId}`;
    if (o.factorMin === null)
      await db.exec`UPDATE session SET "secondFactorAt" = NULL WHERE id = ${op.sessionId}`;
    else if (o.factorMin !== undefined)
      await db.exec`UPDATE session SET "secondFactorAt" = now() - make_interval(mins => ${o.factorMin}) WHERE id = ${op.sessionId}`;
    await forgetOperatorSession(op.sessionId);
  };

  beforeAll(async () => {
    op = await signedIn("opsess", "Sam Support");
    member = await signedIn("opmem", "Mona Member");
    await support.ensurePreviewOperator({ userId: op.userId });
    // The account has two-step on, and this sign-in used it.
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${op.uuid}`;
    // ACA-2764: and a passkey plus backup codes, so its enrolment is finished (the floor has its
    // own suite, operator-enrolment-floor.test.ts) and only the session policy is under test here.
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-sess-${op.uuid}`}, ${"test-public-key"}, ${op.uuid}, ${`cred-sess-${op.uuid}`}, 0, 'multiDevice', true)`;
    await issueBackupCodes(op.uuid);
    await db.exec`UPDATE session SET "secondFactor" = 'totp', "secondFactorAt" = now() WHERE id = ${op.sessionId}`;
    operatorSessionPolicyForTest({ maxAgeHours: 12, idleMinutes: 30 });
    await fresh();
  });

  afterAll(() => operatorSessionPolicyForTest(null));

  it("a fresh operator session is active and says when it ends", async () => {
    const a = await auth();
    expect(a.operator).toBe(true);
    expect(a.operatorSession).toMatchObject({ state: "active", idleMinutes: 30 });
    const left = Date.parse(a.operatorSession!.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(11.9 * 3_600_000);
    expect(left).toBeLessThanOrEqual(12 * 3_600_000);
    expect(operatorFactorSatisfied(a)).toBe(true);
  });

  it("a member who is not on the roster carries no policy, however old the session", async () => {
    await db.exec`UPDATE session SET "createdAt" = now() - interval '20 days' WHERE id = ${member.sessionId}`;
    const a = await auth(member.token);
    expect(a.operator ?? false).toBe(false);
    expect(a.operatorSession ?? null).toBeNull();
    expect(a.userID).toBe(member.userId);
  });

  it("idle: past the timeout operator authority is withheld, the session still works, a fresh factor unlocks", async () => {
    await age({ createdMin: 120, factorMin: 45 });
    const idle = await auth();
    expect(idle.operatorSession?.state).toBe("idle");
    expect(operatorFactorPresent(idle)).toBe(true);
    expect(operatorFactorSatisfied(idle)).toBe(false);
    // Still the same signed-in account: member use is unaffected.
    expect(idle.userID).toBe(op.userId);
    expect(idle.sessionRef).toBe(op.sessionId);
    // A locked session's requests do not count as activity.
    expect((await auth()).operatorSession?.state).toBe("idle");
    // POST /identity/me/step-up stamps secondFactorAt; here the stamp is written directly.
    await db.exec`UPDATE session SET "secondFactorAt" = now() WHERE id = ${op.sessionId}`;
    const back = await auth();
    expect(back.operatorSession?.state).toBe("active");
    expect(operatorFactorSatisfied(back)).toBe(true);
  });

  it("activity keeps an unlocked session alive past the timeout since its last factor", async () => {
    await age({ createdMin: 120, factorMin: 20 });
    expect((await auth()).operatorSession?.state).toBe("active"); // marks the use
    await db.exec`UPDATE session SET "secondFactorAt" = now() - interval '50 minutes' WHERE id = ${op.sessionId}`;
    expect((await auth()).operatorSession?.state).toBe("active");
  });

  it("the Ops app's lock holds until a factor is proved after it", async () => {
    await age({ createdMin: 10, factorMin: 5 });
    const a = await auth();
    expect(a.operatorSession?.state).toBe("active");
    expect(
      await identity.lockOperatorAuthority({ idempotencyKey: idem() }, { authData: a }),
    ).toEqual({ locked: true });
    expect((await auth()).operatorSession?.state).toBe("idle");
    await db.exec`UPDATE session SET "secondFactorAt" = now() + interval '1 second' WHERE id = ${op.sessionId}`;
    expect((await auth()).operatorSession?.state).toBe("active");
  });

  it("maximum age: past it the session has no operator authority and a fresh factor does not help", async () => {
    await age({ createdMin: 12 * 60 + 1, factorMin: 0 });
    const a = await auth();
    expect(a.operatorSession?.state).toBe("expired");
    expect(operatorFactorSatisfied(a)).toBe(false);
    expect(a.userID).toBe(op.userId); // the member session itself is still valid
    await age({ createdMin: 60, factorMin: 0 });
    expect((await auth()).operatorSession?.state).toBe("active");
  });

  it("the configured policy applies (a shorter idle timeout and maximum age)", async () => {
    operatorSessionPolicyForTest({ maxAgeHours: 1, idleMinutes: 5 });
    await age({ createdMin: 30, factorMin: 6 });
    expect((await auth()).operatorSession).toMatchObject({ state: "idle", idleMinutes: 5 });
    await age({ createdMin: 61, factorMin: 0 });
    expect((await auth()).operatorSession?.state).toBe("expired");
    operatorSessionPolicyForTest({ maxAgeHours: 12, idleMinutes: 30 });
    await age({ createdMin: 60, factorMin: 0 });
  });

  it("reads the policy from the platform settings, defaulting to 12 hours and 30 minutes", async () => {
    operatorSessionPolicyForTest(null);
    expect(await operatorSessionPolicy()).toEqual({ maxAgeHours: 12, idleMinutes: 30 });
    operatorSessionPolicyForTest({ maxAgeHours: 12, idleMinutes: 30 });
  });

  it("losing the second factor ends operator authority within the cache window", async () => {
    await age({ createdMin: 10, factorMin: 0 });
    expect(operatorFactorSatisfied(await auth())).toBe(true);
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = false WHERE id = ${op.uuid}`;
    await db.exec`DELETE FROM "passkey" WHERE id = ${`pk-sess-${op.uuid}`}`;
    // Inside the 60 s window the cached answer still stands …
    expect(operatorFactorSatisfied(await auth())).toBe(true);
    // … and once it lapses (dropped here) the stamp no longer counts.
    await fresh();
    const a = await auth();
    expect(a.operator).toBe(true);
    expect(a.secondFactor ?? null).toBeNull();
    expect(a.secondFactorAt ?? null).toBeNull();
    expect(operatorFactorSatisfied(a)).toBe(false);
    // ACA-2764: one factor back is not enough (the enrolment floor): the stamp counts again, the
    // operator state reads `enrol`.
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${op.uuid}`;
    await fresh();
    const one = await auth();
    expect(one.secondFactor).toBe("totp");
    expect(one.operatorSession?.state).toBe("enrol");
    expect(operatorFactorSatisfied(one)).toBe(false);
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-sess-${op.uuid}`}, ${"test-public-key"}, ${op.uuid}, ${`cred-sess-${op.uuid}`}, 0, 'multiDevice', true)`;
    await fresh();
    expect(operatorFactorSatisfied(await auth())).toBe(true);
  });

  it("an unlocking factor never erases a lock; the activity write cannot clobber one", async () => {
    await forgetOperatorSession(op.sessionId);
    const t0 = Date.now();
    const session = (factorAt: number) => ({
      sessionId: op.sessionId,
      createdAt: new Date(t0 - 10 * 60_000),
      secondFactorAt: new Date(factorAt),
    });
    expect((await operatorSessionInfo(session(t0 - 5 * 60_000), t0)).state).toBe("active");
    await lockOperatorSession(op.sessionId, t0 + 1_000);
    expect((await operatorSessionInfo(session(t0 - 5 * 60_000), t0 + 2_000)).state).toBe("idle");
    // A factor after the lock unlocks (and, 20 s on, the activity mark is rewritten) …
    expect((await operatorSessionInfo(session(t0 + 3_000), t0 + 20_000)).state).toBe("active");
    // … without writing the lock away: the session that proved only the older factor stays locked.
    expect((await operatorSessionInfo(session(t0 - 5 * 60_000), t0 + 21_000)).state).toBe("idle");
    // A lock set after the activity mark is the newest word.
    await lockOperatorSession(op.sessionId, t0 + 22_000);
    expect((await operatorSessionInfo(session(t0 + 3_000), t0 + 23_000)).state).toBe("idle");
    await forgetOperatorSession(op.sessionId);
  });

  it("a cache that cannot be read locks the operator session (fail closed)", async () => {
    await forgetOperatorSession(op.sessionId);
    const now = Date.now();
    const input = {
      sessionId: op.sessionId,
      createdAt: new Date(now - 10 * 60_000),
      secondFactorAt: new Date(now - 1_000),
    };
    expect((await operatorSessionInfo(input, now)).state).toBe("active");
    const get = vi.spyOn(operatorSessionMarks, "get").mockRejectedValue(new Error("cache down"));
    try {
      const info = await operatorSessionInfo(input, now);
      expect(info.state).toBe("idle");
      expect(info.idleMinutes).toBe(30);
    } finally {
      get.mockRestore();
    }
    // The cache answers again: the same facts are active.
    expect((await operatorSessionInfo(input, now)).state).toBe("active");
    await forgetOperatorSession(op.sessionId);
  });

  it("a session with no id or no row has no operator authority", async () => {
    expect(
      (await operatorSessionInfo({ sessionId: null, createdAt: null, secondFactorAt: null })).state,
    ).toBe("expired");
    expect(
      (
        await operatorSessionInfo({
          sessionId: "no-such-session",
          createdAt: null,
          secondFactorAt: null,
        })
      ).state,
    ).toBe("expired");
  });
});
