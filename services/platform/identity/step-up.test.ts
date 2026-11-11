import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { hasFreshSecondFactor } from "../../lib/step-up";
import { idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { STEP_UP_NO_FACTOR } from "./step-up";

/*
 * Step-up (row 7.10): a signed-in member proves a second factor again and the session's
 * secondFactorAt is stamped; AuthData carries it so lib/step-up.ts can call it fresh.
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
    const { backupCodes } = (await getAuth().api.enableTwoFactor({
      headers,
      body: { password },
    })) as { backupCodes: string[] };
    // Finish the enrolment as the console's verify step would (this session stays the same).
    const uid = fromPublicId("user", userId);
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${uid}`;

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
