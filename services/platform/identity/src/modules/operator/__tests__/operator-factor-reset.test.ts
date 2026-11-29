import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";
import { db } from "../../../infra/database";

/*
 * Backlog D9, identity's half: the internal reset clears the target's authenticator and passkeys,
 * switches two-step off and ends their sessions; another user's factors are untouched.
 */

async function userWithFactors(label: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: "Lina Lost",
    password: null,
    givenName: "Lina",
    familyName: "Lost",
  });
  const id = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${id}`;
  await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
    VALUES (${`tf-${id}`}, ${"sentinel-totp-0a1b2c-never-printed"}, ${"sentinel-codes-0a1b2c-never-printed"}, ${id}, true)`;
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${id}`}, ${"sentinel-key-0a1b2c-never-printed"}, ${id}, ${`cred-${id}`}, 0, 'singleDevice', false)`;
  return { userId: u.userId, id };
}

const count = async (table: "twoFactor" | "passkey", id: string) =>
  (table === "twoFactor"
    ? (
        await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM "twoFactor" WHERE "userId" = ${id}`
      )?.n
    : (
        await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM "passkey" WHERE "userId" = ${id}`
      )?.n) ?? 0;

describe("identity: operator second-factor reset", () => {
  it("clears the target's factors only", async () => {
    const target = await userWithFactors("reset-target");
    const other = await userWithFactors("reset-other");
    const r = await identity.resetOperatorFactor({ userId: target.userId });
    expect(r).toMatchObject({ totpRemoved: true, passkeysRemoved: 1 });
    expect(await count("twoFactor", target.id)).toBe(0);
    expect(await count("passkey", target.id)).toBe(0);
    const row = await db.queryRow<{ on: boolean | null }>`
      SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${target.id}`;
    expect(row?.on).toBe(false);
    expect(await count("twoFactor", other.id)).toBe(1);
    expect(await count("passkey", other.id)).toBe(1);
    // A second reset is a no-op.
    expect(await identity.resetOperatorFactor({ userId: target.userId })).toMatchObject({
      totpRemoved: false,
      passkeysRemoved: 0,
    });
  });

  it("ends the target's sessions and leaves another user's", async () => {
    const target = await userWithFactors("reset-sess-target");
    const other = await userWithFactors("reset-sess-other");
    for (const [u, tag] of [
      [target.id, "a"],
      [target.id, "b"],
      [other.id, "c"],
    ] as const)
      await db.exec`INSERT INTO "session" (id, "expiresAt", token, "updatedAt", "userId")
        VALUES (${`s-${tag}-${u}`}, now() + interval '1 day', ${`sentinel-session-${tag}-${u}-never-printed`}, now(), ${u})`;
    const sessions = async (id: string) =>
      (
        await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${id}`
      )?.n ?? 0;
    expect(await sessions(target.id)).toBe(2);
    const r = await identity.resetOperatorFactor({ userId: target.userId });
    expect(r.sessionsEnded).toBe(2);
    expect(await sessions(target.id)).toBe(0);
    expect(await sessions(other.id)).toBe(1);
  });

  it("an unknown user is not found", async () => {
    await expect(
      identity.resetOperatorFactor({ userId: "usr_00000000000000000000000000" }),
    ).rejects.toBeDefined();
  });
});
