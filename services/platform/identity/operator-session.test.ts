import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { operatorFactorPresent, operatorFactorSatisfied } from "../../lib/support-access";
import { idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { forgetSupportCaches } from "./impersonation";
import {
  forgetOperatorSession,
  operatorSessionInfo,
  operatorSessionPolicy,
  operatorSessionPolicyForTest,
} from "./operator-session";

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
    expect(idle.sessionID).toBe(op.sessionId);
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
    // Inside the 60 s window the cached answer still stands …
    expect(operatorFactorSatisfied(await auth())).toBe(true);
    // … and once it lapses (dropped here) the stamp no longer counts.
    await fresh();
    const a = await auth();
    expect(a.operator).toBe(true);
    expect(a.secondFactor ?? null).toBeNull();
    expect(a.secondFactorAt ?? null).toBeNull();
    expect(operatorFactorSatisfied(a)).toBe(false);
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${op.uuid}`;
    await fresh();
    expect(operatorFactorSatisfied(await auth())).toBe(true);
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
