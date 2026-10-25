import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { PASSWORD_ALREADY_SET } from "./security";
import {
  TWO_FACTOR_OFF_POLICY,
  TWO_FACTOR_OFF_STEP_UP,
  twoFactorOffRefusal,
} from "./two-factor-off-guard";

/*
 * CON-015 / CON-030: an account without a password (Better Auth dropped the unverified one when a
 * magic link proved the address) sets one while signed in. CON-023: turning two-step off needs a
 * fresh second factor, and isn't allowed while the academy requires it and it is the only factor.
 */

// Throwaway credentials minted per run — never a fixed value in a file.
const fresh = () => `${randomBytes(18).toString("base64url")}-Qx`;

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const x = e as { code?: string; body?: { code?: string } };
    return x.body?.code ?? x.code ?? String(e);
  }
};

describe("POST /identity/me/password/set", () => {
  const email = `${testSlug("pwset")}@example.test`;
  let token = "";
  let userId = "";

  beforeAll(async () => {
    const first = fresh();
    userId = (
      await identity.createUser({
        email,
        name: "Noor Owner",
        password: first,
        givenName: "Noor",
        familyName: "Owner",
      })
    ).userId;
    token = (await getAuth().api.signInEmail({ body: { email, password: first } })).token;
    // As Better Auth's pre-hijack protection leaves it: signed in, no password.
    await db.exec`DELETE FROM account
      WHERE "userId" = ${fromPublicId("user", userId)} AND "providerId" = 'credential'`;
  });

  it("sets a first password once; the next call says change it instead", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const chosen = fresh();
    expect(await identity.setMyPassword({ newPassword: chosen }, { authData: a })).toEqual({
      ok: true,
    });
    const signedIn = await getAuth().api.signInEmail({ body: { email, password: chosen } });
    expect(signedIn.token).toBeTruthy();
    await expect(
      identity.setMyPassword({ newPassword: fresh() }, { authData: a }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: PASSWORD_ALREADY_SET });
  });
});

describe("two-step off (CON-023)", () => {
  const now = Date.parse("2026-10-25T10:00:00Z");
  const recent = new Date(now - 60_000).toISOString();

  it("needs a fresh factor, and the academy's rule when two-step is the only factor", () => {
    expect(
      twoFactorOffRefusal({ secondFactorAt: recent, policyRequires: false, passkeys: 0, now }),
    ).toBeNull();
    expect(
      twoFactorOffRefusal({ secondFactorAt: null, policyRequires: false, passkeys: 0, now }),
    ).toBe(TWO_FACTOR_OFF_STEP_UP);
    expect(
      twoFactorOffRefusal({ secondFactorAt: recent, policyRequires: true, passkeys: 0, now }),
    ).toBe(TWO_FACTOR_OFF_POLICY);
    // A passkey keeps the member compliant, so two-step may go.
    expect(
      twoFactorOffRefusal({ secondFactorAt: recent, policyRequires: true, passkeys: 1, now }),
    ).toBeNull();
  });

  it("a password alone is refused; after a step-up code it turns off", async () => {
    const email = `${testSlug("tfoff")}@example.test`;
    const password = fresh();
    const { userId } = await identity.createUser({
      email,
      name: "Rami Owner",
      password,
      givenName: "Rami",
      familyName: "Owner",
    });
    const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    const { backupCodes } = (await getAuth().api.enableTwoFactor({
      headers,
      body: { password },
    })) as { backupCodes: string[] };
    const uid = fromPublicId("user", userId);
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${uid}`;

    expect(await codeOf(getAuth().api.disableTwoFactor({ headers, body: { password } }))).toBe(
      TWO_FACTOR_OFF_STEP_UP,
    );
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    await identity.stepUp({ idempotencyKey: idem(), code: backupCodes[0]! }, { authData: a });
    expect(await codeOf(getAuth().api.disableTwoFactor({ headers, body: { password } }))).toBe(
      "ok",
    );
  });
});
