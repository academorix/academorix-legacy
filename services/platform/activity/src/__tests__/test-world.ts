import { newPublicId } from "@academorix/db";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * A small academy for activity tests: an owner and an admin (real users, members, real iam
 * grants — so they are mentionable) and a coach (no workspace: can't read Activity).
 */

export interface ActivityWorld {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  admin: AuthData;
  coach: AuthData;
}

async function member(tenantId: string, name: string): Promise<string> {
  const u = await identity.createUser({
    email: `${testSlug("act")}@example.test`,
    name,
    password: null,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Test",
  });
  await identity.addMembership({
    userId: u.userId,
    tenantId,
    personas: ["staff"],
    requireVerified: false,
  });
  return u.userId;
}

export async function activityWorld(prefix = "act"): Promise<ActivityWorld> {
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
  const [ownerId, adminId] = await Promise.all([
    member(t.tenantId, "Reem Owner"),
    member(t.tenantId, "Ali Admin"),
  ]);
  const at = (userID: string, name: string, role: string) =>
    authAs({ tenantID: t.tenantId, userID, name, grants: [grant(role, t.rootPath)] });
  const owner = at(ownerId, "Reem Owner", "owner");
  for (const userId of [ownerId, adminId])
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role: "admin", scopeId: t.rootScopeId },
      { authData: owner },
    );
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner,
    admin: at(adminId, "Ali Admin", "admin"),
    coach: at(newPublicId("user"), "Coach Carter", "coach"),
  };
}
