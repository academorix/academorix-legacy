import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { ERROR_CODES, defaultSignInPolicy, errorCodeOf } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import {
  hasFreshSecondFactor,
  hasFreshStrongSecondFactor,
  requireEnrolledSecondFactor,
  requireFreshStrongSecondFactor,
  SECOND_FACTOR_ENROLMENT_REQUIRED,
  STEP_UP_AUTHENTICATOR_REQUIRED,
} from "#lib/step-up";
import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../../identity/services/auth.service";
import { activatePendingBackupCodes } from "../../identity/actions/backup-codes";
import { getAuth } from "../../identity/services/better-auth.service";
import { stepUpCodes } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { judgeRealmSession } from "../../identity/services/realm-policy.service";
import {
  STEP_UP_NO_FACTOR,
  devStepUpCode,
  emailCodeBarred,
  emailStepUpGate,
  maskEmail,
} from "../actions/step-up.action";
import { sessionRotationGate } from "../../identity/actions/session-rotation";

// ACA-2769: these tests run with session rotation on (`identity.sessionRotation`), whatever the
// environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});

/*
 * Step-up (row 7.10): a signed-in member proves a second factor again and the session's
 * secondFactorAt is stamped; AuthData carries it so platform/service-kit/step-up.ts can call it fresh.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** The stable code of a refusal (`details.fields[code]`), for the cases the coarse code can't tell apart. */
const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

describe("POST /identity/me/step-up", () => {
  let token = "";
  let userId = "";

  beforeAll(async () => {
    const email = `${testSlug("su")}@example.test`;
    const user = await identity.createUser({
      email,
      name: "Sami Owner",
      password,
      givenName: "Sami",
      familyName: "Owner",
    });
    userId = user.userId;
    token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  });

  const auth = () => resolveAuth({ authorization: `Bearer ${token}` });

  it("a password sign-in is not a fresh factor, and step-up needs one turned on", async () => {
    const a = await auth();
    expect(a.secondFactorAt ?? null).toBeNull();
    expect(hasFreshSecondFactor(a)).toBe(false);
    await expect(
      identity.stepUp({ idempotencyKey: idem(), code: "123456" }, { authData: a }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: STEP_UP_NO_FACTOR });
  });

  it("a backup code stamps the session once; a wrong or reused code is refused", async () => {
    const headers = new Headers({ authorization: `Bearer ${token}` });
    // A first factor needs a fresh confirm (ACA-2769 D1): the emailed code, stamped as the step-up
    // would, then taken away again so this test starts from a session that proved nothing.
    await db.exec`UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
      WHERE token = ${token}`;
    const { backupCodes } = (await getAuth().api.enableTwoFactor({
      headers,
      body: { password },
    })) as { backupCodes: string[] };
    await db.exec`UPDATE session SET "secondFactor" = NULL, "secondFactorAt" = NULL
      WHERE token = ${token}`;
    // Finish the enrolment as the console's verify step would (this session stays the same): the
    // authenticator turns on and the codes shown at its set-up stop being pending (ACA-2707).
    const uid = fromPublicId("user", userId);
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${uid}`;
    expect(await activatePendingBackupCodes(uid)).toBe(10);

    const a = await auth();
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: "000000" }, { authData: a })),
    ).toBe("permission_denied");
    expect(hasFreshSecondFactor(await auth())).toBe(false);
    // A refused code leaves the session on no second factor (the operator gate stays closed).
    expect((await auth()).secondFactor ?? null).toBeNull();

    const ok = await identity.stepUp(
      { idempotencyKey: idem(), code: backupCodes[0]! },
      { authData: a },
    );
    expect(Date.now() - Date.parse(ok.confirmedAt)).toBeLessThan(60_000);
    // ACA-2769: the step-up replaced the session's token; the one from before is refused.
    const before = token;
    token = ok.sessionToken ?? "";
    expect(token).not.toBe(before);
    await expect(resolveAuth({ authorization: `Bearer ${before}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const after = await auth();
    expect(after.secondFactorAt).toBe(ok.confirmedAt);
    expect(hasFreshSecondFactor(after)).toBe(true);
    // The session now counts as signed in with a backup code (upgraded in place).
    expect(after.secondFactor).toBe("backup_code");

    expect(
      await code(
        identity.stepUp({ idempotencyKey: idem(), code: backupCodes[0]! }, { authData: a }),
      ),
    ).toBe("permission_denied");
  });

  it("is refused inside an Impersonation Session", async () => {
    const a = await auth();
    const actingFor = {
      operatorUserID: "usr_op",
      operatorName: "Operator",
      grantID: "sag_x",
      grantScope: "account",
      sessionID: "ims_x",
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    };
    expect(
      await code(
        identity.stepUp(
          { idempotencyKey: idem(), code: "123456" },
          { authData: { ...a, actingFor } },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("the code emailed for a step-up", () => {
  let token = "";
  let userId = "";
  let email = "";
  // These cases pin the 16 Nov rule: the flag `identity.emailStepUpForEnrolled` (ACA-2901) off in
  // this process. The cases with it on are in the next block.
  const readFlag = emailStepUpGate.read;
  afterAll(() => {
    emailStepUpGate.read = readFlag;
  });

  beforeAll(async () => {
    emailStepUpGate.read = async () => false;
    email = `${testSlug("sc")}@example.test`;
    const user = await identity.createUser({
      email,
      name: "Sami Owner",
      password,
      givenName: "Sami",
      familyName: "Owner",
    });
    userId = user.userId;
    token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  });

  const auth = () => resolveAuth({ authorization: `Bearer ${token}` });

  it("sends a code to the member's own address, hidden in the answer", async () => {
    const a = await auth();
    const sent = await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    expect(sent).toEqual({
      sentTo: maskEmail(email),
      expiresInMinutes: 10,
      resendAfterSeconds: 30,
    });
    expect(sent.sentTo).not.toContain(email);
    expect(devStepUpCode(userId)).toMatch(/^\d{6}$/);
  });

  it("asking again at once sends nothing new", async () => {
    const a = await auth();
    const first = devStepUpCode(userId);
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    expect(devStepUpCode(userId)).toBe(first);
  });

  it("a wrong code is refused, the right one stamps the session once and works for a member with no factor", async () => {
    const a = await auth();
    const real = devStepUpCode(userId)!;
    const wrong = real === "000000" ? "000001" : "000000";
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: wrong }, { authData: a })),
    ).toBe("permission_denied");
    expect(hasFreshSecondFactor(await auth())).toBe(false);
    const ok = await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a });
    token = ok.sessionToken ?? token;
    const after = await auth();
    expect(after.secondFactorAt).toBe(ok.confirmedAt);
    expect(hasFreshSecondFactor(after)).toBe(true);
    expect(after.secondFactor).toBe("email_code");
    // single use
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a })),
    ).toBe("failed_precondition");
  });

  it("five wrong guesses burn the code", async () => {
    const mail = `${testSlug("sb")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Burn Test",
      password,
      givenName: "Burn",
      familyName: "Test",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    expect(await stepUpCodes.get({ user: u.userId })).toBeDefined();
    const real = devStepUpCode(u.userId)!;
    const wrong = real === "999999" ? "999998" : "999999";
    for (let i = 0; i < 5; i++)
      await code(identity.stepUp({ idempotencyKey: idem(), code: wrong }, { authData: a }));
    expect(await stepUpCodes.get({ user: u.userId })).toBeUndefined();
  });

  it("the code dies ten minutes after it was sent, whatever the guesses in between (ID1)", async () => {
    const mail = `${testSlug("si1")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Expiry Test",
      password,
      givenName: "Expiry",
      familyName: "Test",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const real = devStepUpCode(u.userId)!;
    const wrong = real === "999999" ? "999998" : "999999";
    // A wrong guess rewrites the entry: the time it was sent must not move.
    const sent = (await stepUpCodes.get({ user: u.userId }))!.sentAt;
    await code(identity.stepUp({ idempotencyKey: idem(), code: wrong }, { authData: a }));
    expect((await stepUpCodes.get({ user: u.userId }))!.sentAt).toBe(sent);
    // Ten minutes and a second after it was sent, the right code no longer works and is gone.
    const live = (await stepUpCodes.get({ user: u.userId }))!;
    await stepUpCodes.set(
      { user: u.userId },
      { ...live, sentAt: Date.now() - 10 * 60_000 - 1_000 },
    );
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a })),
    ).toBe("permission_denied");
    expect(await stepUpCodes.get({ user: u.userId })).toBeUndefined();
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tok}` }))).toBe(false);
  });

  it("a code keeps the lifetime it was sent with, whatever the setting says later (ACA-1104)", async () => {
    const mail = `${testSlug("si5")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Ttl Test",
      password,
      givenName: "Ttl",
      familyName: "Test",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    const sent = await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    // The setting's default is 10 minutes and the entry records the lifetime it was sent with.
    expect(sent.expiresInMinutes).toBe(10);
    const live = (await stepUpCodes.get({ user: u.userId }))!;
    expect(live.ttlMinutes).toBe(10);
    // A code sent under a 15-minute lifetime still works at 12 minutes ...
    const real = devStepUpCode(u.userId)!;
    await stepUpCodes.set(
      { user: u.userId },
      { ...live, ttlMinutes: 15, sentAt: Date.now() - 12 * 60_000 },
    );
    const r = await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a });
    expect(
      hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${r.sessionToken ?? tok}` })),
    ).toBe(true);
  });

  it("the code works only in the session that asked for it (ID3)", async () => {
    const mail = `${testSlug("si3")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Bound Test",
      password,
      givenName: "Bound",
      familyName: "Test",
    });
    const tokA = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const tokB = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const a = await resolveAuth({ authorization: `Bearer ${tokA}` });
    const b = await resolveAuth({ authorization: `Bearer ${tokB}` });
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const real = devStepUpCode(u.userId)!;
    // Another session of the same member neither confirms the code nor burns it.
    for (let i = 0; i < 2; i++)
      expect(
        await code(identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: b })),
      ).toBe("permission_denied");
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tokB}` }))).toBe(
      false,
    );
    expect((await stepUpCodes.get({ user: u.userId }))?.attempts).toBe(0);
    // Asking from the other session while the first code lives is refused: it cannot overwrite it
    // (follow-ups 28 and 31), and the first session's code still works.
    // The refusal carries its own registered code, so the console can say what to do (a code the
    // catalogue lacks would not compile, and a bare permission_denied would not match here).
    expect(await stable(identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: b }))).toBe(
      "identity_step_up_code_waiting_elsewhere",
    );
    expect(ERROR_CODES).toContain("identity_step_up_code_waiting_elsewhere");
    expect(devStepUpCode(u.userId)).toBe(real);
    // The stored hash carries the session: the same digits in the other session's name never match it.
    const r = await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a });
    expect(
      hasFreshSecondFactor(
        await resolveAuth({ authorization: `Bearer ${r.sessionToken ?? tokA}` }),
      ),
    ).toBe(true);
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tokB}` }))).toBe(
      false,
    );
  });

  it("is refused to a member who has only a passkey, at both ends (ID2)", async () => {
    const mail = `${testSlug("si2")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Passkey Test",
      password,
      givenName: "Passkey",
      familyName: "Test",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    // A code asked for before the passkey existed stays unusable afterwards.
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const real = devStepUpCode(u.userId)!;
    const id = fromPublicId("user", u.userId);
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-${id}`}, ${"test-public-key"}, ${id}, ${`cred-${id}`}, 0, 'singleDevice', false)`;
    expect(await code(identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a }))).toBe(
      "permission_denied",
    );
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a })),
    ).not.toBe("ok");
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tok}` }))).toBe(false);
  });

  it("is refused to a member who has an authenticator app: the emailed code never replaces the enrolled factor", async () => {
    const mail = `${testSlug("se")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Enrolled Test",
      password,
      givenName: "Enrolled",
      familyName: "Test",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    // A code asked for before the factor was turned on stays unusable afterwards.
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const real = devStepUpCode(u.userId)!;
    const uid = fromPublicId("user", u.userId);
    // A first factor needs a fresh confirm (ACA-2769 D1); stamped for the set-up only, then cleared.
    await db.exec`UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
      WHERE token = ${tok}`;
    await getAuth().api.enableTwoFactor({
      headers: new Headers({ authorization: `Bearer ${tok}` }),
      body: { password },
    });
    await db.exec`UPDATE session SET "secondFactor" = NULL, "secondFactorAt" = NULL
      WHERE token = ${tok}`;
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${uid}`;
    expect(await code(identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a }))).toBe(
      "permission_denied",
    );
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a })),
    ).toBe("permission_denied");
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tok}` }))).toBe(false);
  });

  // A member with no authenticator and no passkey, signed in on a session of their own.
  const lone = async (tag: string) => {
    const mail = `${testSlug(tag)}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Realm Test",
      password,
      givenName: "Realm",
      familyName: "Test",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    return { u, tok, a: await resolveAuth({ authorization: `Bearer ${tok}` }) };
  };

  it("is never sent while a realm's second factor is due, or to an authority principal", async () => {
    const { u, tok, a } = await lone("sr");
    for (const extra of [{ realmFactorDue: true }, { principal: "authority" as const }]) {
      await expect(
        identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: { ...a, ...extra } }),
      ).rejects.toMatchObject({
        code: "permission_denied",
        details: { fields: [{ field: "code", message: "step_up_authenticator_required" }] },
      });
    }
    // Nothing was issued or stamped.
    expect(await stepUpCodes.get({ user: u.userId })).toBeUndefined();
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tok}` }))).toBe(false);
    expect(emailCodeBarred({})).toBe(false);
    expect(emailCodeBarred({ realmFactorDue: true })).toBe(true);
    expect(emailCodeBarred({ principal: "authority" })).toBe(true);
    expect(emailCodeBarred({ principal: "member", realmFactorDue: false })).toBe(false);
  });

  it("a code issued earlier is not accepted while the realm's factor is due, and the realm's requirement stays due after a normal confirm", async () => {
    const { u, tok, a } = await lone("sd");
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const real = devStepUpCode(u.userId)!;
    for (const extra of [{ realmFactorDue: true }, { principal: "authority" as const }]) {
      await expect(
        identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: { ...a, ...extra } }),
      ).rejects.toMatchObject({
        code: "permission_denied",
        details: { fields: [{ field: "code", message: "step_up_authenticator_required" }] },
      });
    }
    expect(hasFreshSecondFactor(await resolveAuth({ authorization: `Bearer ${tok}` }))).toBe(false);
    // Outside a due realm the same code still confirms (the site editor's steps), but the row it
    // leaves is `email_code`, which a realm that requires a factor counts as none.
    const r = await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a });
    const after = await resolveAuth({ authorization: `Bearer ${r.sessionToken ?? tok}` });
    expect(after.secondFactor).toBe("email_code");
    const authority = defaultSignInPolicy("authority");
    expect(
      judgeRealmSession(authority, {
        createdAt: new Date().toISOString(),
        lastActiveAt: new Date().toISOString(),
        signInMethod: "passkey",
        secondFactor: after.secondFactor ?? null,
        secondFactorAt: after.secondFactorAt ?? null,
        providerMfa: false,
      }),
    ).toMatchObject({ ok: true, factorDue: true });
  });

  it("the emailed code replaces an older factor label instead of keeping it", async () => {
    // A session signed in with a passkey whose owner then deleted the last passkey: it counts as
    // not enrolled, is offered the emailed code, and must not pass the strong check on it alone.
    const { u, tok, a } = await lone("sk");
    const uid = fromPublicId("user", u.userId);
    await db.exec`UPDATE session SET "secondFactor" = 'passkey' WHERE token = ${tok}`;
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: devStepUpCode(u.userId)! },
      { authData: a },
    );
    const now = r.sessionToken ?? tok;
    const row = await db.queryRow<{ f: string | null }>`
      SELECT "secondFactor" AS f FROM session WHERE token = ${now} AND "userId" = ${uid}`;
    expect(row?.f).toBe("email_code");
    const after = await resolveAuth({ authorization: `Bearer ${now}` });
    expect(hasFreshSecondFactor(after)).toBe(true);
    expect(hasFreshStrongSecondFactor(after)).toBe(false);
  });

  it("is refused for an operator and inside a support session", async () => {
    const a = await auth();
    expect(
      await code(
        identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: { ...a, operator: true } }),
      ),
    ).toBe("permission_denied");
    const actingFor = {
      operatorUserID: "usr_op",
      operatorName: "Operator",
      grantID: "sag_x",
      grantScope: "account",
      sessionID: "ims_x",
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    };
    expect(
      await code(
        identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: { ...a, actingFor } }),
      ),
    ).toBe("permission_denied");
  });
});

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("sami@example.test")).toBe("s•••@example.test");
    expect(maskEmail("nope")).toBe("••••");
  });
});

describe("an emailed code is not an enrolled second factor", () => {
  const session = { method: "bearer", sessionRef: "sr1.x", actingFor: null } as const;
  const notEnrolled = async () => ({ enrolled: false });

  it("the money-moment rule still asks for an enrolled factor", async () => {
    await expect(
      requireEnrolledSecondFactor(
        { ...session, secondFactor: "email_code", secondFactorAt: new Date().toISOString() },
        notEnrolled,
      ),
    ).rejects.toMatchObject({ message: SECOND_FACTOR_ENROLMENT_REQUIRED });
    await expect(
      requireEnrolledSecondFactor(
        { ...session, secondFactor: "totp", secondFactorAt: new Date().toISOString() },
        notEnrolled,
      ),
    ).resolves.toBeUndefined();
  });

  it("but it is a fresh factor for a destructive action", () => {
    expect(
      hasFreshSecondFactor({ secondFactorAt: new Date().toISOString(), actingFor: null }),
    ).toBe(true);
  });

  it("but it does not confirm closing the academy (nor will an ownership transfer: it must call the strong check)", async () => {
    const stamp = { secondFactor: "email_code", secondFactorAt: new Date().toISOString() } as const;
    // A member with no authenticator and no passkey is told to turn one on.
    await expect(
      requireFreshStrongSecondFactor({ ...stamp, actingFor: null }, notEnrolled),
    ).rejects.toMatchObject({
      code: "permission_denied",
      message: STEP_UP_AUTHENTICATOR_REQUIRED,
      details: { fields: [{ field: "code", message: "step_up_authenticator_required" }] },
    });
    // A member who has one is asked to prove it again (the console's step-up prompt).
    await expect(
      requireFreshStrongSecondFactor({ ...stamp, actingFor: null }, async () => ({
        enrolled: true,
      })),
    ).rejects.toMatchObject({
      details: { fields: [{ field: "code", message: "step_up_required" }] },
    });
  });
});

describe("the emailed code for a member with a factor, flag identity.emailStepUpForEnrolled on (ACA-2901)", () => {
  const readFlag = emailStepUpGate.read;
  beforeAll(() => {
    emailStepUpGate.read = async () => true;
  });
  afterAll(() => {
    emailStepUpGate.read = readFlag;
  });

  /** A member who signed in with a password and then added a passkey (the staging lockout). */
  const passkeyMember = async (tag: string) => {
    const mail = `${testSlug(tag)}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Locked Owner",
      password,
      givenName: "Locked",
      familyName: "Owner",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const id = fromPublicId("user", u.userId);
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-${id}`}, ${"test-public-key"}, ${id}, ${`cred-${id}`}, 0, 'singleDevice', false)`;
    return { u, tok };
  };

  it("a passkey-only member gets the code and confirms with it; the proof is a mailbox proof", async () => {
    const { u, tok } = await passkeyMember("ef1");
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    const sent = await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    expect(sent.sentTo).toContain("•••@example.test");
    const real = devStepUpCode(u.userId) ?? "";
    expect(real).toMatch(/^\d{6}$/);
    await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a });
    const after = await resolveAuth({ authorization: `Bearer ${tok}` });
    expect(hasFreshSecondFactor(after)).toBe(true);
    // Stamped email_code: never a strong factor, so closing the academy still asks for the passkey.
    expect(after.secondFactor).toBe("email_code");
    expect(hasFreshStrongSecondFactor(after)).toBe(false);
  });

  it("a member with an authenticator app may use the code too; a wrong one is still refused", async () => {
    const mail = `${testSlug("ef2")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "App Owner",
      password,
      givenName: "App",
      familyName: "Owner",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const uid = fromPublicId("user", u.userId);
    await getAuth().api.enableTwoFactor({
      headers: new Headers({ authorization: `Bearer ${tok}` }),
      body: { password },
    });
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${uid}`;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
    const real = devStepUpCode(u.userId) ?? "";
    expect(real).toMatch(/^\d{6}$/);
    const wrong = real === "000000" ? "111111" : "000000";
    expect(
      await code(identity.stepUp({ idempotencyKey: idem(), code: wrong }, { authData: a })),
    ).toBe("permission_denied");
    await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: a });
    expect((await resolveAuth({ authorization: `Bearer ${tok}` })).secondFactor).toBe("email_code");
  });

  it("an operator and a realm's due factor stay refused with the flag on", async () => {
    const { tok } = await passkeyMember("ef3");
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    expect(
      await stable(
        identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: { ...a, operator: true } }),
      ),
    ).toBe("identity_step_up_code_not_for_operators");
    expect(
      await stable(
        identity.sendStepUpCode(
          { idempotencyKey: idem() },
          { authData: { ...a, realmFactorDue: true } },
        ),
      ),
    ).toBe("step_up_authenticator_required");
  });
});

describe("the lock screen's escape, flag identity.emailStepUpForEnrolled off (CTO ruling 30 Nov)", () => {
  // Production's state: the flag off. A passkey-only member unlocking their own LOCKED session may
  // still use the emailed code; the same member's step-up (an unlocked session) may not.
  const readFlag = emailStepUpGate.read;
  beforeAll(() => {
    emailStepUpGate.read = async () => false;
  });
  afterAll(() => {
    emailStepUpGate.read = readFlag;
  });

  it("ruling: a passkey-only member unlocks with the emailed code; the server accepts it", async () => {
    const mail = `${testSlug("esc")}@example.test`;
    const u = await identity.createUser({
      email: mail,
      name: "Locked Member",
      password,
      givenName: "Locked",
      familyName: "Member",
    });
    const tok = (await getAuth().api.signInEmail({ body: { email: mail, password } })).token;
    const id = fromPublicId("user", u.userId);
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-${id}`}, ${"test-public-key"}, ${id}, ${`cred-${id}`}, 0, 'singleDevice', false)`;
    const a = await resolveAuth({ authorization: `Bearer ${tok}` });
    // Not locked: a step-up for a sensitive action stays under the flag (off): refused.
    expect(await code(identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a }))).toBe(
      "permission_denied",
    );
    // Locked (the idle lock): the escape sends and accepts the code.
    const locked = { ...a, sessionLocked: true };
    const sent = await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: locked });
    expect(sent.sentTo).toContain("•••@example.test");
    const real = devStepUpCode(u.userId) ?? "";
    expect(real).toMatch(/^\d{6}$/);
    await identity.stepUp({ idempotencyKey: idem(), code: real }, { authData: locked });
    const after = await resolveAuth({ authorization: `Bearer ${tok}` });
    // A mailbox proof only: never a strong factor.
    expect(after.secondFactor).toBe("email_code");
    expect(hasFreshStrongSecondFactor(after)).toBe(false);
  });
});
