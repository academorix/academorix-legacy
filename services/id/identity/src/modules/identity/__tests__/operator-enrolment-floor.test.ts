import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import {
  operatorFactorPresent,
  operatorFactorSatisfied,
  operatorSessionBlock,
} from "../../../../../../platform/service-kit/support-access";
import { testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { consumeBackupCode, issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { forgetSupportCaches } from "../actions/impersonation.action";
import {
  forgetOperatorSession,
  operatorSessionPolicyForTest,
} from "../../operator/services/operator-session.service";

/*
 * ACA-2764, server rule: Ops opens only for an operator with TWO second factors (a passkey and the
 * authenticator app, or two passkeys) AND unused backup codes. Through the real authHandler: below
 * the floor the session keeps its factor stamp (so it can add the missing factor) but the operator
 * state reads `enrol` and every operator surface refuses (lib/support-access.ts). Reaching the floor
 * opens Ops on the very next request; dropping below it (a factor removed, the last code spent)
 * closes it again. Written for `encore test`; not run on the build box.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

async function signedInOperator(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Fay Floor",
    password,
    givenName: "Fay",
    familyName: "Floor",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const uuid = fromPublicId("user", user.userId);
  await support.ensurePreviewOperator({ userId: user.userId });
  // This sign-in proved a passkey (the gate's second step).
  await db.exec`UPDATE session SET "secondFactor" = 'passkey', "secondFactorAt" = now() WHERE token = ${token}`;
  return { userId: user.userId, uuid, token };
}

let passkeySeq = 0;
async function addPasskey(uuid: string) {
  passkeySeq += 1;
  const id = `pk-floor-${uuid}-${passkeySeq}`;
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${id}, ${"test-public-key"}, ${uuid}, ${`cred-${id}`}, 0, 'multiDevice', true)`;
  return id;
}

const totpOn = (uuid: string, on = true) =>
  db.exec`UPDATE "user" SET "twoFactorEnabled" = ${on} WHERE id = ${uuid}`;

describe("operator enrolment floor (authHandler)", () => {
  const fresh = async () => {
    forgetSupportCaches();
    await forgetOperatorSession();
  };
  const auth = async (token: string) => {
    await fresh();
    return resolveAuth({ authorization: `Bearer ${token}` });
  };

  beforeAll(() => operatorSessionPolicyForTest({ maxAgeHours: 12, idleMinutes: 30 }));
  afterAll(() => operatorSessionPolicyForTest(null));
  beforeEach(fresh);

  it("one passkey and ten codes: the factor counts, Ops stays shut until a second factor", async () => {
    const op = await signedInOperator("floor1");
    await addPasskey(op.uuid);
    await issueBackupCodes(op.uuid);
    const a = await auth(op.token);
    expect(a.operator).toBe(true);
    expect(operatorFactorPresent(a)).toBe(true);
    expect(a.operatorSession?.state).toBe("enrol");
    expect(operatorSessionBlock(a)).toBe("enrol");
    expect(operatorFactorSatisfied(a)).toBe(false);
    // The Ops app is told why (the gate asks for what is missing); every operator route refuses
    // on `operatorFactorSatisfied` / `operatorSessionBlock` (lib/support-access.test.ts).
    const s = await support.supportSession({ authData: a });
    expect(s).toMatchObject({ operator: true, operatorFactor: true });
    expect(s.operatorSession?.state).toBe("enrol");
  });

  it("an operator cannot finish enrolment with one factor and no codes", async () => {
    const op = await signedInOperator("floor2");
    await totpOn(op.uuid);
    const a = await auth(op.token);
    expect(a.operatorSession?.state).toBe("enrol");
    expect(operatorFactorSatisfied(a)).toBe(false);
  });

  it("two factors without an unused code stay shut", async () => {
    const op = await signedInOperator("floor3");
    await addPasskey(op.uuid);
    await totpOn(op.uuid);
    expect(operatorFactorSatisfied(await auth(op.token))).toBe(false);
    await addPasskey(op.uuid);
    await totpOn(op.uuid, false);
    expect(operatorFactorSatisfied(await auth(op.token))).toBe(false);
  });

  it("a passkey and the app plus codes open Ops; so do two passkeys plus codes", async () => {
    const both = await signedInOperator("floor4");
    await addPasskey(both.uuid);
    await totpOn(both.uuid);
    await issueBackupCodes(both.uuid);
    const a = await auth(both.token);
    expect(a.operatorSession?.state).toBe("active");
    expect(operatorFactorSatisfied(a)).toBe(true);

    const two = await signedInOperator("floor5");
    await addPasskey(two.uuid);
    await addPasskey(two.uuid);
    await issueBackupCodes(two.uuid);
    expect(operatorFactorSatisfied(await auth(two.token))).toBe(true);
  });

  it("dropping below the floor closes Ops again: a factor removed, or the last code spent", async () => {
    const op = await signedInOperator("floor6");
    const first = await addPasskey(op.uuid);
    await addPasskey(op.uuid);
    const codes = await issueBackupCodes(op.uuid);
    expect(operatorFactorSatisfied(await auth(op.token))).toBe(true);

    await db.exec`DELETE FROM "passkey" WHERE id = ${first}`;
    expect((await auth(op.token)).operatorSession?.state).toBe("enrol");
    await addPasskey(op.uuid);
    expect(operatorFactorSatisfied(await auth(op.token))).toBe(true);

    for (const c of codes) expect(await consumeBackupCode(op.uuid, c)).toBe(true);
    expect((await auth(op.token)).operatorSession?.state).toBe("enrol");
    await issueBackupCodes(op.uuid);
    expect(operatorFactorSatisfied(await auth(op.token))).toBe(true);
  });

  it("codes from an unfinished app set-up (pending) do not count", async () => {
    const op = await signedInOperator("floor7");
    await addPasskey(op.uuid);
    await addPasskey(op.uuid);
    await issueBackupCodes(op.uuid, { pending: true });
    expect((await auth(op.token)).operatorSession?.state).toBe("enrol");
  });

  it("idle and expired say so before enrolment: unlock or sign in first", async () => {
    const op = await signedInOperator("floor8");
    await addPasskey(op.uuid);
    await db.exec`UPDATE session SET "createdAt" = now() - interval '13 hours' WHERE token = ${op.token}`;
    expect((await auth(op.token)).operatorSession?.state).toBe("expired");
  });

  it("a member who is not on the roster is untouched by the floor", async () => {
    const email = `${testSlug("floormember")}@example.test`;
    await identity.createUser({
      email,
      name: "Mo Member",
      password,
      givenName: "Mo",
      familyName: "Member",
    });
    const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
    const a = await auth(token);
    expect(a.operator ?? false).toBe(false);
    expect(a.operatorSession ?? null).toBeNull();
  });
});
