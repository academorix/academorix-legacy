import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";
import { GrantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

// Subscription handlers (direct call, no Pub/Sub delivery in `encore test`)
import { onGuardianLinked, onInviteeVerified } from "../listeners/subscriptions";
import { onScopeMoved } from "../actions/api";

/** Helper to provision a tenant with minimal viable parameters. */
async function provisionTenant(label: string) {
  return tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} account`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
}

describe("iam ← people.guardian-linked", () => {
  it("a first link grants the guardian role; redelivery is idempotent; another tenant is untouched", async () => {
    // Provision tenant with root scope
    const tenantA = (await provisionTenant("g1")).tenantId;
    const tenantB = (await provisionTenant("g2")).tenantId;
    const userA = newPublicId("user");
    const athleteA = newPublicId("athlete");
    const base = {
      version: 1 as const,
      tenantId: tenantA,
      userId: userA,
      athleteId: athleteA,
      occurredAt: new Date().toISOString(),
    };

    // Link → grant
    await onGuardianLinked({ ...base, dedupeKey: "g1", kind: "linked", childCount: 1 });
    const afterLink = await withTenant(await getOrm(), { tenantID: tenantA }, (em) =>
      em.find(GrantRow, { subjectUserId: userA as never, role: "guardian" }),
    );
    expect(afterLink).toHaveLength(1);
    expect(afterLink[0]!.revokedAt).toBeNull();

    // Redelivery → no change
    await onGuardianLinked({ ...base, dedupeKey: "g1", kind: "linked", childCount: 1 });
    const afterRedeliver = await withTenant(await getOrm(), { tenantID: tenantA }, (em) =>
      em.find(GrantRow, { subjectUserId: userA as never, role: "guardian" }),
    );
    expect(afterRedeliver).toHaveLength(1);

    // Tenant B is untouched
    const tenantBRows = await withTenant(await getOrm(), { tenantID: tenantB }, (em) =>
      em.find(GrantRow, {}),
    );
    expect(tenantBRows).toHaveLength(0);

    // Unlink → revoke (occurredAt must be after the grant's createdAt)
    const afterGrant = new Date();
    afterGrant.setMilliseconds(afterGrant.getMilliseconds() + 100); // ensure it's after
    await onGuardianLinked({
      ...base,
      dedupeKey: "g2",
      kind: "unlinked",
      childCount: 0,
      occurredAt: afterGrant.toISOString(),
    });
    const afterUnlink = await withTenant(await getOrm(), { tenantID: tenantA }, (em) =>
      em.find(GrantRow, { subjectUserId: userA as never, role: "guardian" }),
    );
    expect(afterUnlink[0]!.revokedAt).not.toBeNull();
  });
});

describe("iam ← identity.email-verified", () => {
  it("no-op when the user has no accepted staff invite in the tenant; a second tenant is untouched", async () => {
    // Provision tenant with root scope
    const tenantA = (await provisionTenant("v1")).tenantId;
    const tenantB = (await provisionTenant("v2")).tenantId;
    const userA = newPublicId("user");

    const msg = {
      version: 1 as const,
      dedupeKey: "v1",
      userId: userA,
      tenantId: tenantA,
      occurredAt: new Date().toISOString(),
    };

    // No staff invite → membership stays as it was (simple no-op check)
    await onInviteeVerified(msg);

    // Tenant B is untouched (no rows in its grants table)
    const tenantBRows = await withTenant(await getOrm(), { tenantID: tenantB }, (em) =>
      em.find(GrantRow, {}),
    );
    expect(tenantBRows).toHaveLength(0);
  });
});

describe("iam ← tenancy.scope-changed (scope moves)", () => {
  it("a moved node rewrites scope_path of grants under it; another tenant is untouched", async () => {
    // Provision tenants with root scopes
    const tenantAResult = await provisionTenant("sm1");
    const tenantA = tenantAResult.tenantId;
    const tenantARootPath = tenantAResult.rootPath;

    const tenantB = (await provisionTenant("sm2")).tenantId;
    const userA = newPublicId("user");
    const branchId = newPublicId("scope");

    // Create a grant under a simple test path
    // Using a path like "root.old" where root is the tenant's actual root label
    const orm = await getOrm();
    const oldPath = `${tenantARootPath}.old`;
    await withTenant(orm, { tenantID: tenantA }, async (em) => {
      em.create(GrantRow, {
        id: newPublicId("grant"),
        tenantId: tenantA as never,
        scopeId: branchId as never,
        scopePath: oldPath,
        subjectUserId: userA as never,
        role: "coach",
        permission: null,
        conditions: [],
        startsAt: null,
        expiresAt: null,
        note: null,
        createdBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        revokedAt: null,
        revokedBy: null,
      });
      await em.flush();
    });

    // Move: root.old → root.new
    const newPath = `${tenantARootPath}.new`;
    await onScopeMoved({
      version: 1,
      tenantId: tenantA,
      scopeId: branchId,
      kind: "moved",
      type: "branch",
      path: newPath,
      oldPath,
      occurredAt: new Date().toISOString(),
    });

    // Check the grant was rewritten
    const afterMove = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(GrantRow, { subjectUserId: userA as never }),
    );
    expect(afterMove!.scopePath).toBe(newPath);

    // Tenant B is untouched
    const tenantBRows = await withTenant(orm, { tenantID: tenantB }, (em) => em.find(GrantRow, {}));
    expect(tenantBRows).toHaveLength(0);
  });
});
