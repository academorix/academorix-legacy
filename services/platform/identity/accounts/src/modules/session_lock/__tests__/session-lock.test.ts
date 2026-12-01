import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, support } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../../identity/services/auth.service";
import { getAuth } from "../../identity/services/better-auth.service";
import { db } from "../../../infra/database";
import { forgetOperatorSession } from "../../operator/services/operator-session.service";
import { forgetSessionLock, memberSessionLocked } from "../services/session-lock.service";
import { refusedWhileLocked } from "../functions/session-lock-rule.function";

/*
 * The member session lock (CTO 27 Nov 2026) through the real authHandler and the guard every
 * service mounts: a locked session is refused every endpoint but the `lock-open` ones with the
 * stable code `session_locked`; it may still read the session, its factors and the lock, sign
 * out and list its sessions; Better Auth's account-changing routes refuse it too; a second
 * factor proved on the SAME session afterwards unlocks it (no new session); and Ops's lock locks
 * the member session as well.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

async function signedIn(label: string, name: string) {
  const email = `${testSlug(label)}@example.test`;
  const user = await identity.createUser({
    email,
    name,
    password,
    givenName: name.split(" ")[0] ?? name,
    familyName: name.split(" ")[1] ?? "Test",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const uuid = fromPublicId("user", user.userId);
  const row = await db.queryRow<{ id: string }>`SELECT id FROM session WHERE token = ${token}`;
  if (!row) throw new Error("the sign-in made no session row");
  return { userId: user.userId, uuid, token, sessionId: row.id };
}

/** The stable code an Encore call was refused with (from the error's details). */
async function refusal(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const details: unknown =
      e !== null && typeof e === "object" ? Reflect.get(e, "details") : undefined;
    return stableCodeIn(details) ?? "refused-without-code";
  }
}

describe("member session lock (authHandler + principal guard)", () => {
  let m: Awaited<ReturnType<typeof signedIn>>;
  const auth = (token = m.token) => resolveAuth({ authorization: `Bearer ${token}` });
  const bearer = () => new Headers({ authorization: `Bearer ${m.token}` });

  beforeAll(async () => {
    m = await signedIn("seslock", "Lena Lock");
  });

  afterEach(async () => {
    await forgetSessionLock(m.sessionId);
    await forgetOperatorSession(m.sessionId);
  });

  it("an unlocked session carries no lock and reads its state", async () => {
    const a = await auth();
    expect(a.sessionLocked ?? false).toBe(false);
    const s = await identity.mySessionLock({ authData: a });
    expect(s.locked).toBe(false);
    expect(s.idleLockMinutes).toBe(15);
  });

  it("locking: every other endpoint answers session_locked, the session stays signed in", async () => {
    expect(
      await identity.lockMySession(
        { idempotencyKey: idem(), reason: "manual" },
        { authData: await auth() },
      ),
    ).toEqual({ locked: true });
    const a = await auth();
    expect(a.sessionLocked).toBe(true);
    expect(a.sessionID).toBe(m.sessionId);
    expect(a.userID).toBe(m.userId);
    // Data: refused, typed.
    expect(await refusal(identity.mySignInHistory({}, { authData: a }))).toBe("session_locked");
    expect(
      await refusal(
        identity.saveMyProfile({ idempotencyKey: idem(), preferredName: "X" }, { authData: a }),
      ),
    ).toBe("session_locked");
  });

  it("a locked session may read the session, its factors and the lock, and lock again", async () => {
    await identity.lockMySession({ idempotencyKey: idem() }, { authData: await auth() });
    const a = await auth();
    expect(a.sessionLocked).toBe(true);
    expect((await identity.me({ authData: a })).user.id).toBe(m.userId);
    expect(await refusal(identity.mySecurity({ authData: a }))).toBeNull();
    expect((await identity.mySessionLock({ authData: a })).locked).toBe(true);
    expect(await refusal(support.supportSession({ authData: a }))).toBeNull();
    expect(await identity.lockMySession({ idempotencyKey: idem() }, { authData: a })).toEqual({
      locked: true,
    });
  });

  it("Better Auth: listing sessions and signing out stay open; changing the account does not", async () => {
    await identity.lockMySession({ idempotencyKey: idem() }, { authData: await auth() });
    const sessions = await getAuth().api.listSessions({ headers: bearer() });
    expect(sessions.some((s) => s.id === m.sessionId)).toBe(true);
    expect(refusedWhileLocked("/sign-out")).toBe(false);
    expect(refusedWhileLocked("/list-sessions")).toBe(false);
    expect(refusedWhileLocked("/revoke-session")).toBe(false);
    expect(refusedWhileLocked("/two-factor/verify-totp")).toBe(false);
    await expect(
      getAuth().api.changePassword({
        headers: bearer(),
        body: { currentPassword: password, newPassword: `${password}x1!` },
      }),
    ).rejects.toThrow();
    await expect(
      getAuth().api.generatePasskeyRegistrationOptions({ headers: bearer() }),
    ).rejects.toThrow();
    // Linked-provider data is not read while locked either (session-lock-rule.ts).
    await expect(getAuth().api.listUserAccounts({ headers: bearer() })).rejects.toThrow(/locked/);
  });

  it("a second factor proved on the same session afterwards unlocks it; no new session", async () => {
    await identity.lockMySession({ idempotencyKey: idem() }, { authData: await auth() });
    expect((await auth()).sessionLocked).toBe(true);
    // POST /identity/me/step-up (and the passkey step-up) stamp the SAME row; written directly here.
    await db.exec`UPDATE session SET "secondFactorAt" = now() + interval '1 second' WHERE id = ${m.sessionId}`;
    const a = await auth();
    expect(a.sessionLocked ?? false).toBe(false);
    expect(a.sessionID).toBe(m.sessionId);
    expect(await refusal(identity.mySignInHistory({}, { authData: a }))).toBeNull();
    const rows = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM session WHERE "userId" = ${m.uuid}`;
    expect(rows?.n).toBe(1);
  });

  it("a new lock lands after the last proof, so the unlock a moment ago does not satisfy it", async () => {
    await db.exec`UPDATE session SET "secondFactorAt" = now() + interval '30 seconds' WHERE id = ${m.sessionId}`;
    const a = await auth();
    await identity.lockMySession({ idempotencyKey: idem() }, { authData: a });
    expect(
      await memberSessionLocked({ sessionId: m.sessionId, secondFactorAt: a.secondFactorAt }),
    ).toBe(true);
    await db.exec`UPDATE session SET "secondFactorAt" = NULL WHERE id = ${m.sessionId}`;
  });

  it("Ops's lock locks the member session too", async () => {
    await identity.lockOperatorAuthority(
      { idempotencyKey: idem(), reason: "idle" },
      { authData: await auth() },
    );
    const a = await auth();
    expect(a.sessionLocked).toBe(true);
    expect(await refusal(identity.mySignInHistory({}, { authData: a }))).toBe("session_locked");
  });

  it("the passkey step-up needs a passkey on the account and is open while locked", async () => {
    await identity.lockMySession({ idempotencyKey: idem() }, { authData: await auth() });
    expect(await refusal(identity.passkeyStepUpOptions({ authData: await auth() }))).toBe(
      "identity_step_up_no_passkey",
    );
  });
});
