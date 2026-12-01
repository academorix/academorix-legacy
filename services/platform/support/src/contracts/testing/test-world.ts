// Academorix file contract:
// Purpose: Shared test setup: operator accounts with capabilities, grants and tickets for the support tests and for other services' tests.
// Boundary: what test-world declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { OperatorRosterRow } from "../../database/entities/entities";
import { getOrm } from "../../database/orm";

/*
 * A small world for support tests: one academy with an owner, an admin and a coach (real users
 * with memberships, so identity can mint an Impersonation Session for them), and an operator on
 * the roster. AuthData is built the way the authHandler would build it.
 */

export interface SupportWorld {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  admin: AuthData;
  coach: AuthData;
  operator: AuthData;
}

async function member(tenantId: string, name: string): Promise<string> {
  const u = await identity.createUser({
    email: `${testSlug("sup")}@example.test`,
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

/**
 * `academyName`: the academy's name when a test needs it to sort first (the operator directory lists academies by name, at most
 * 500, and the full suite's shared database holds far more than that).
 */
export async function supportWorld(prefix = "sup", academyName?: string): Promise<SupportWorld> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: academyName ?? `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const [ownerId, adminId, coachId] = await Promise.all([
    member(t.tenantId, "Reem Owner"),
    member(t.tenantId, "Ali Admin"),
    member(t.tenantId, "Coach Carter"),
  ]);
  const op = await identity.createUser({
    email: `${testSlug("op")}@example.test`,
    name: "Sam Support",
    password: null,
    givenName: "Sam",
    familyName: "Support",
  });
  await withGlobal(await getOrm(), async (em) => {
    em.create(OperatorRosterRow, {
      userId: op.userId as never,
      name: "Sam Support",
      capabilities: ["support", "roster", "platform_config", "billing"],
      addedBy: null,
      addedAt: new Date(),
      enrolUntil: null,
    });
    await em.flush();
  });
  const at = (userID: string, name: string, role: string) =>
    authAs({ tenantID: t.tenantId, userID, name, grants: [grant(role, t.rootPath)] });
  const owner = at(ownerId, "Reem Owner", "owner");
  // A real iam grant for the owner's user, so an Impersonation Session of them (resolved by the
  // authHandler through iam) carries real permissions.
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: ownerId, role: "admin", scopeId: t.rootScopeId },
    { authData: owner },
  );
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner,
    admin: at(adminId, "Ali Admin", "admin"),
    coach: at(coachId, "Coach Carter", "coach"),
    operator: {
      ...authAs({ tenantID: null, userID: op.userId, name: "Sam Support" }),
      operator: true,
      // Criterion 5.3: the operator signed in with a second factor …
      secondFactor: "totp",
      // … just now, so the sensitive writes' step-up passes (platform/service-kit/operator-authority.ts).
      secondFactorAt: new Date().toISOString(),
    },
  };
}

/**
 * Another operator on the roster with exactly these capabilities, signed in with a second factor
 * proved just now (pass `{ fresh: false }` for a factor proved too long ago to count).
 */
export async function operatorWithCapabilities(
  capabilities: string[],
  opts: { fresh?: boolean; name?: string } = {},
): Promise<AuthData> {
  const name = opts.name ?? "Omar Operator";
  const u = await identity.createUser({
    email: `${testSlug("opc")}@example.test`,
    name,
    password: null,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Operator",
  });
  await withGlobal(await getOrm(), async (em) => {
    em.create(OperatorRosterRow, {
      userId: u.userId as never,
      name,
      capabilities,
      addedBy: null,
      addedAt: new Date(),
      enrolUntil: null,
    });
    await em.flush();
  });
  return {
    ...authAs({ tenantID: null, userID: u.userId, name }),
    operator: true,
    secondFactor: "totp",
    secondFactorAt: new Date(Date.now() - (opts.fresh === false ? 11 * 60_000 : 0)).toISOString(),
  };
}
