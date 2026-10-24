import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { getAuth } from "./better-auth";
import { db } from "./db";

/*
 * The demo accounts' credential (identity/demo-accounts.ts): only demo-world addresses, an email
 * + password account with a verified address, the password reset on every run, nothing mailed.
 * Tests hold no secret: `DemoAccountPassword` is unset here, so the secret path leaves the
 * account as it is. The password used below is generated per run, never a literal.
 */

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const MAYA = {
  email: "maya@elite.academy",
  name: "Maya Khoury",
  givenName: "Maya",
  familyName: "Khoury",
};

const signIn = async (email: string, password: string) =>
  code(getAuth().api.signInEmail({ body: { email, password } }));

describe("ensureDemoAccount", () => {
  it("refuses any address outside the demo world", async () => {
    expect(
      await code(
        identity.ensureDemoAccount({
          email: "someone@example.com",
          name: "Some One",
          givenName: "Some",
          familyName: "One",
          password: null,
          useDemoPasswordSecret: true,
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("creates a verified email + password account and resets the password on every run", async () => {
    const first = `demo-${randomUUID()}`;
    const r = await identity.ensureDemoAccount({
      ...MAYA,
      password: first,
      useDemoPasswordSecret: false,
    });
    expect(r.passwordSet).toBe(true);
    const row = await db.queryRow<{ emailVerified: boolean; personId: string | null }>`
      SELECT "emailVerified", "personId" FROM "user" WHERE email = ${MAYA.email}`;
    expect(row).toMatchObject({ emailVerified: true });
    expect(row?.personId).toBeTruthy();
    expect(await signIn(MAYA.email, first)).toBe("ok");

    const second = `demo-${randomUUID()}`;
    const again = await identity.ensureDemoAccount({
      ...MAYA,
      password: second,
      useDemoPasswordSecret: false,
    });
    expect(again).toMatchObject({
      userId: r.userId,
      personId: r.personId,
      created: false,
      passwordUnchanged: false,
    });
    expect(await signIn(MAYA.email, second)).toBe("ok");
    expect(await signIn(MAYA.email, first)).not.toBe("ok");

    // The same password again (a review refresh): the credential is kept as it is.
    const hashBefore = await db.queryRow<{ password: string }>`
      SELECT a.password FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE u.email = ${MAYA.email} AND a."providerId" = 'credential'`;
    const same = await identity.ensureDemoAccount({
      ...MAYA,
      password: second,
      useDemoPasswordSecret: false,
    });
    expect(same).toMatchObject({ passwordSet: true, passwordUnchanged: true });
    const hashAfter = await db.queryRow<{ password: string }>`
      SELECT a.password FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE u.email = ${MAYA.email} AND a."providerId" = 'credential'`;
    expect(hashAfter?.password).toBe(hashBefore?.password);
    expect(await signIn(MAYA.email, second)).toBe("ok");
  });

  it("with the secret unset, keeps the account and sets no password", async () => {
    const r = await identity.ensureDemoAccount({
      ...MAYA,
      password: null,
      useDemoPasswordSecret: true,
    });
    expect(r).toMatchObject({ created: false, passwordSet: false });
  });

  it("rejects a too-short password", async () => {
    expect(
      await code(
        identity.ensureDemoAccount({ ...MAYA, password: "short", useDemoPasswordSecret: false }),
      ),
    ).toBe("invalid_argument");
  });
});
