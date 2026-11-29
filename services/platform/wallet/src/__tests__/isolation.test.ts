import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy, wallet } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { hashToken, newPassToken } from "../modules/wallet/functions/domain";
import { WalletPassRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation (service checklist): academy B gets not_found / zero rows for academy A's
 * passes on list / revoke / resolve; RLS is fail-closed; a pass is only issued for the caller's
 * own athlete record or child.
 */
async function memberIn(prefix: string): Promise<AuthData> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const u = await identity.createUser({
    email: `${testSlug("wal")}@example.test`,
    name: "Robin Parent",
    password: null,
    givenName: "Robin",
    familyName: "Parent",
  });
  return authAs({
    tenantID: t.tenantId,
    userID: u.userId,
    name: "Robin Parent",
    grants: [grant("guardian", t.rootPath)],
  });
}

describe("wallet isolation", () => {
  let A: AuthData;
  let B: AuthData;
  let passA: string;
  const tokenA = newPassToken();

  beforeAll(async () => {
    A = await memberIn("wala");
    B = await memberIn("walb");
    passA = newPublicId("walletPass");
    // Seed directly: issuing needs a guardian link in people, which this test does not exercise.
    await withTenant(await getOrm(), A, async (em) => {
      em.create(WalletPassRow, {
        id: passA as never,
        tenantId: A.tenantID as never,
        kind: "membership",
        subjectId: newPublicId("athlete") as never,
        holderUserId: A.userID as never,
        tokenHash: hashToken(tokenA),
        status: "active",
        rootPath: A.grantedPaths[0]!.split(".")[0]!,
        createdAt: new Date(),
        revokedAt: null,
        revokedBy: null,
      });
      await em.flush();
    });
  });

  it("issuing for an athlete who is not me or my child is not_found", async () => {
    await expect(
      wallet.issuePass(
        { idempotencyKey: idem(), athleteId: newPublicId("athlete"), locale: "en" },
        { authData: A },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("list: A sees the pass, B none", async () => {
    expect((await wallet.listPasses({ authData: A })).items.map((p) => p.id)).toContain(passA);
    expect((await wallet.listPasses({ authData: B })).items).toHaveLength(0);
  });

  it("resolve: A's token resolves for A, is not_found for B", async () => {
    expect((await wallet.resolvePass({ token: tokenA }, { authData: A })).passId).toBe(passA);
    await expect(wallet.resolvePass({ token: tokenA }, { authData: B })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("revoke: B is not_found; A revokes; the token stops resolving; a second revoke is a no-op", async () => {
    await expect(
      wallet.revokePass({ id: passA, idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(
      (await wallet.revokePass({ id: passA, idempotencyKey: idem() }, { authData: A })).status,
    ).toBe("revoked");
    await expect(wallet.resolvePass({ token: tokenA }, { authData: A })).rejects.toMatchObject({
      code: "not_found",
    });
    expect(
      (await wallet.revokePass({ id: passA, idempotencyKey: idem() }, { authData: A })).status,
    ).toBe("revoked");
  });

  it("direct query: withTenant(A) sees the pass, withTenant(B) none", async () => {
    const orm = await getOrm();
    expect(await withTenant(orm, A, (em) => em.count(WalletPassRow, {}))).toBeGreaterThan(0);
    expect(await withTenant(orm, B, (em) => em.count(WalletPassRow, {}))).toBe(0);
  });

  it("refusals carry a stable code beside the message", async () => {
    await expect(wallet.resolvePass({ token: tokenA }, { authData: B })).rejects.toMatchObject({
      code: "not_found",
      details: { fields: [{ field: "code", message: "wallet_pass_not_found" }] },
    });
    await expect(
      wallet.revokePass({ id: "not-an-id", idempotencyKey: idem() }, { authData: A }),
    ).rejects.toMatchObject({
      code: "invalid_argument",
      details: { fields: [{ field: "code", message: "wallet_pass_id_invalid" }] },
    });
  });
});
