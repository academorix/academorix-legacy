import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";
import type { StaffTransferCompletedV1 } from "../../../../../tenancy/src/infra/topics";
import { GrantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onStaffTransferCompleted, planTransferGrants } from "../services/staff-transfer-grants";

/*
 * ACA-448 (row 2.13 / G.1): a completed staff transfer moves the staff member's coach grants from
 * the branch they left to the new one, revokes their coach grants inside the old branch, leaves
 * everything else alone, and a redelivery (or a grant given after the move) changes nothing.
 */

describe("planTransferGrants", () => {
  const g = (id: string, scopeId: string, role: string) => ({ id, scopeId, role }) as never;

  it("revokes every old grant and re-gives only the roles held on the branch node itself", () => {
    const plan = planTransferGrants(
      [g("g1", "scp_north", "head_coach"), g("g2", "scp_u10", "coach")],
      "scp_north",
      [],
    );
    expect(plan.revoke).toEqual(["g1", "g2"]);
    expect(plan.give).toEqual(["head_coach"]);
  });

  it("never gives a role the staff member already holds on the new branch", () => {
    expect(
      planTransferGrants([g("g1", "scp_north", "coach")], "scp_north", ["coach"]).give,
    ).toEqual([]);
  });
});

describe("iam ← tenancy.staff-transfer-completed", () => {
  async function world(tag: string) {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: `${tag} group`,
      slug: testSlug(tag),
      name: `${tag} academy`,
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const node = (path: string) => ({
      scopeId: newPublicId("scope"),
      path: `${t.rootPath}.${path}`,
    });
    return {
      t,
      north: node("north"),
      u10: node("north.u10"),
      south: node("south"),
      east: node("east"),
    };
  }

  async function seed(
    tenantId: string,
    userId: string,
    scope: { scopeId: string; path: string },
    role: string,
  ) {
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const now = new Date();
      em.create(GrantRow, {
        id: newPublicId("grant"),
        tenantId: tenantId as never,
        scopeId: scope.scopeId as never,
        scopePath: scope.path,
        subjectUserId: userId as never,
        role,
        permission: null,
        conditions: [],
        startsAt: null,
        expiresAt: null,
        note: null,
        createdBy: null,
        createdAt: now,
        updatedAt: now,
        revokedAt: null,
        revokedBy: null,
      });
      await em.flush();
    });
  }

  const message = (
    w: Awaited<ReturnType<typeof world>>,
    userId: string,
    completedAt: string,
  ): StaffTransferCompletedV1 => {
    const transferId = newPublicId("staffTransfer");
    return {
      version: 1,
      dedupeKey: `staff-transfer:${transferId}`,
      tenantId: w.t.tenantId,
      transferId,
      staffId: newPublicId("staff"),
      userId,
      fromBranch: w.north,
      toBranch: w.south,
      role: "head_coach",
      effectiveOn: new Date().toISOString().slice(0, 10),
      completedAt,
      occurredAt: new Date().toISOString(),
    };
  };

  const grantsOf = async (tenantId: string, userId: string) =>
    (await iam.resolve({ userID: userId, tenantID: tenantId })).grants
      .map((x) => `${x.role}@${x.scopePath}`)
      .sort();

  it("moves the branch coach grant to the new branch, revokes the old branch's team grant, keeps other branches", async () => {
    const w = await world("stgrants");
    const user = newPublicId("user");
    await seed(w.t.tenantId, user, w.north, "head_coach");
    await seed(w.t.tenantId, user, w.u10, "coach");
    await seed(w.t.tenantId, user, w.east, "coach");
    await seed(w.t.tenantId, user, w.north, "front_desk"); // not a coach role: left alone

    const msg = message(w, user, new Date(Date.now() + 1_000).toISOString());
    await onStaffTransferCompleted(msg);
    await onStaffTransferCompleted(msg); // redelivery: nothing left to do

    expect(await grantsOf(w.t.tenantId, user)).toEqual(
      [`coach@${w.east.path}`, `front_desk@${w.north.path}`, `head_coach@${w.south.path}`].sort(),
    );
  });

  it("never touches a grant given after the transfer completed, nor a staff member without a login", async () => {
    const w = await world("stgrantl");
    const user = newPublicId("user");
    await seed(w.t.tenantId, user, w.north, "coach");
    // Completed a minute before the grant above was given (e.g. a late redelivery).
    await onStaffTransferCompleted(message(w, user, new Date(Date.now() - 60_000).toISOString()));
    expect(await grantsOf(w.t.tenantId, user)).toEqual([`coach@${w.north.path}`]);

    await onStaffTransferCompleted({ ...message(w, user, new Date().toISOString()), userId: null });
    expect(await grantsOf(w.t.tenantId, user)).toEqual([`coach@${w.north.path}`]);
  });
});
