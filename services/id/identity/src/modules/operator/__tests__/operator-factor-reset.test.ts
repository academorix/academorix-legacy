import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { db } from "../../../infra/database";
import { issueBackupCodes } from "../../identity/actions/backup-codes";
import {
  resetOperatorFactorIn,
  type OperatorFactorResetResult,
} from "../actions/operator-factor-reset.action";

/*
 * Backlog D9 / ACA-2707 wave 0, identity's core of a reset: inside the approving transaction it
 * clears the target's authenticator, passkeys, backup codes and code lockout, switches two-step off
 * and ends their sessions; another user's factors are untouched. Written for `encore test`.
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
  await issueBackupCodes(id);
  await db.exec`INSERT INTO factor_lockouts (user_id, failed_count, locked_until)
    VALUES (${id}, 3, NULL)`;
  return { userId: u.userId, id };
}

async function reset(userUuid: string): Promise<OperatorFactorResetResult> {
  const tx = await db.begin();
  try {
    const r = await resetOperatorFactorIn(tx, userUuid);
    await tx.commit();
    return r;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

const countIn = async (
  table: "twoFactor" | "passkey" | "backup_codes" | "factor_lockouts",
  id: string,
): Promise<number> => {
  const row =
    table === "twoFactor"
      ? await db.queryRow<{ n: number }>`
          SELECT count(*)::int AS n FROM "twoFactor" WHERE "userId" = ${id}`
      : table === "passkey"
        ? await db.queryRow<{ n: number }>`
            SELECT count(*)::int AS n FROM "passkey" WHERE "userId" = ${id}`
        : table === "backup_codes"
          ? await db.queryRow<{ n: number }>`
              SELECT count(*)::int AS n FROM backup_codes WHERE user_id = ${id}`
          : await db.queryRow<{ n: number }>`
              SELECT count(*)::int AS n FROM factor_lockouts WHERE user_id = ${id}`;
  return row?.n ?? 0;
};

describe("identity: clearing an operator's second factors", () => {
  it("clears the target's factors, backup codes and lockout only", async () => {
    const target = await userWithFactors("reset-target");
    const other = await userWithFactors("reset-other");
    const r = await reset(target.id);
    expect(r).toMatchObject({ totpRemoved: true, passkeysRemoved: 1, backupCodesRemoved: 10 });
    for (const table of ["twoFactor", "passkey", "backup_codes", "factor_lockouts"] as const) {
      expect(await countIn(table, target.id), table).toBe(0);
      expect(await countIn(table, other.id), table).toBeGreaterThan(0);
    }
    const row = await db.queryRow<{ on: boolean | null }>`
      SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${target.id}`;
    expect(row?.on).toBe(false);
    // A second reset clears nothing more.
    expect(await reset(target.id)).toMatchObject({
      totpRemoved: false,
      passkeysRemoved: 0,
      backupCodesRemoved: 0,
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
    const r = await reset(target.id);
    expect(r.sessionsEnded).toBe(2);
    expect(await sessions(target.id)).toBe(0);
    expect(await sessions(other.id)).toBe(1);
  });

  it("rolls back with the transaction: nothing is cleared when the approval is not committed", async () => {
    const target = await userWithFactors("reset-rollback");
    const tx = await db.begin();
    await resetOperatorFactorIn(tx, target.id);
    await tx.rollback();
    expect(await countIn("passkey", target.id)).toBe(1);
    expect(await countIn("backup_codes", target.id)).toBe(10);
  });
});
