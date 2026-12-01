import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { ERASE_AFTER_DAYS, eraseDeletedAccounts } from "./account-erase-job";
import { resolveAuth } from "./auth";
import { db } from "./db";

/*
 * ACA-2769 hotfix: an academy API key acts as its creator, so it dies with the creator's
 * account. Once the creator asks to delete their account the key is refused (unauthenticated),
 * it stays refused after the erase job anonymises the account, and another member's key in the
 * same academy keeps working.
 */

const FULL = { athletes: "full", users_access: "full", settings: "full" } as const;

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

/** A non-owner admin of the academy, as the endpoints see them. */
async function adminOf(
  t: { tenantId: string; rootPath: string; rootScopeId: string },
  owner: ReturnType<typeof authAs>,
  label: string,
) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: `Key ${label}`,
    password: null,
    givenName: "Key",
    familyName: label,
  });
  await identity.addMembership({ userId: u.userId, tenantId: t.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: u.userId, role: "admin", scopeId: t.rootScopeId },
    { authData: owner },
  );
  return {
    userId: u.userId,
    auth: authAs({ tenantID: t.tenantId, userID: u.userId, grants: [grant("admin", t.rootPath)] }),
  };
}

const keyAuth = (secret: string) => resolveAuth({ authorization: `Bearer ${secret}` });

describe("identity: API keys of a deleted or erased creator (ACA-2769)", () => {
  let tenantId: string;
  let creator: Awaited<ReturnType<typeof adminOf>>;
  let other: Awaited<ReturnType<typeof adminOf>>;
  let creatorKey: string;
  let otherKey: string;

  beforeAll(async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Deleted creator group",
      slug: testSlug("kdel"),
      name: "Deleted creator academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    tenantId = t.tenantId;
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    creator = await adminOf(t, owner, "kdc");
    other = await adminOf(t, owner, "kdo");
    creatorKey = (
      await identity.createApiKey(
        { idempotencyKey: idem(), name: "Creator sync", permissions: FULL },
        { authData: creator.auth },
      )
    ).secret;
    otherKey = (
      await identity.createApiKey(
        { idempotencyKey: idem(), name: "Other sync", permissions: FULL },
        { authData: other.auth },
      )
    ).secret;
  });

  it("a normal key resolves to its live creator in its academy", async () => {
    await expect(keyAuth(creatorKey)).resolves.toMatchObject({
      method: "api_key",
      userID: creator.userId,
      tenantID: tenantId,
      displayName: "Key kdc",
    });
    await expect(keyAuth(otherKey)).resolves.toMatchObject({
      method: "api_key",
      userID: other.userId,
      tenantID: tenantId,
    });
  });

  it("refuses the key once its creator requests deletion; another member's key is unaffected", async () => {
    await identity.requestDeletion({ idempotencyKey: idem() }, { authData: creator.auth });
    await expect(keyAuth(creatorKey)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(keyAuth(otherKey)).resolves.toMatchObject({
      method: "api_key",
      userID: other.userId,
      tenantID: tenantId,
    });
  });

  it("still refuses it after the erase job anonymises the account", async () => {
    const uuid = fromPublicId("user", creator.userId);
    // Past the grace period, so the daily job erases it now.
    await db.exec`
      UPDATE "user" SET "deletion_requested_at" = ${daysAgo(ERASE_AFTER_DAYS + 1)} WHERE id = ${uuid}`;
    await eraseDeletedAccounts();
    const row = await db.queryRow<{ erased_at: Date | null }>`
      SELECT "erased_at" FROM "user" WHERE id = ${uuid}`;
    expect(row?.erased_at).not.toBeNull();
    await expect(keyAuth(creatorKey)).rejects.toMatchObject({ code: "unauthenticated" });

    // The erased marker refuses on its own, even if the request stamp were ever cleared.
    await db.exec`UPDATE "user" SET "deletion_requested_at" = NULL WHERE id = ${uuid}`;
    await expect(keyAuth(creatorKey)).rejects.toMatchObject({ code: "unauthenticated" });

    await expect(keyAuth(otherKey)).resolves.toMatchObject({
      method: "api_key",
      userID: other.userId,
      tenantID: tenantId,
    });
  });
});
