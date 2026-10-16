import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { onScopeChanged } from "./api";

/*
 * iam ← tenancy.scope-changed (moved): grants keep their denormalised scope path in step with the
 * tree, and the holders' grants cache is invalidated. The handler is called directly (`encore
 * test` doesn't deliver Pub/Sub) with the message tenancy publishes after a move.
 */

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const node = (type: string, parentId: string, name: string) =>
    tenancy.saveScopeNode({ idempotencyKey: idem(), type, parentId, name }, { authData: owner });
  const north = await node("branch", t.rootScopeId, "North");
  const south = await node("branch", t.rootScopeId, "South");
  const u10 = await node("team", north.id, "U10");
  const u12 = await node("team", south.id, "U12");
  return { ...t, owner, north, south, u10, u12 };
}

async function member(tenantId: string): Promise<string> {
  const userId = newPublicId("user");
  await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
  return userId;
}

describe("iam ← tenancy.scope-changed", () => {
  it("rewrites every grant under the moved node, leaves other grants alone, and refreshes the holders' cache", async () => {
    const A = await academy("iamsm");
    const [coachUser, deskUser, southUser] = [
      await member(A.tenantId),
      await member(A.tenantId),
      await member(A.tenantId),
    ];
    const give = (subjectUserId: string, role: string, scopeId: string) =>
      iam.createGrant(
        { idempotencyKey: idem(), subjectUserId, role, scopeId },
        { authData: A.owner },
      );
    await give(coachUser, "coach", A.u10.id); // under the moving branch
    await give(deskUser, "front_desk", A.north.id); // on the moving branch itself
    await give(southUser, "coach", A.u12.id); // elsewhere
    const pathOf = async (userID: string) =>
      (await iam.resolve({ userID, tenantID: A.tenantId })).grants.map((g) => g.scopePath);
    expect(await pathOf(coachUser)).toEqual([A.u10.path]);

    const newPath = `${A.rootPath}.east`;
    const moved = {
      version: 1 as const,
      tenantId: A.tenantId,
      scopeId: A.north.id,
      kind: "moved" as const,
      type: "branch",
      path: newPath,
      oldPath: A.north.path,
      occurredAt: new Date().toISOString(),
    };
    // Not a move, or no old path: nothing changes.
    await onScopeChanged({ ...moved, kind: "renamed" });
    await onScopeChanged({ ...moved, oldPath: null });
    expect(await pathOf(coachUser)).toEqual([A.u10.path]);

    await onScopeChanged(moved);
    await onScopeChanged(moved); // redelivery: the old path no longer matches anything
    expect(await pathOf(coachUser)).toEqual([`${newPath}${A.u10.path.slice(A.north.path.length)}`]);
    expect(await pathOf(deskUser)).toEqual([newPath]);
    expect(await pathOf(southUser)).toEqual([A.u12.path]);
  });

  it("never touches another academy's grants, even on an identical path", async () => {
    const A = await academy("iamsa");
    const B = await academy("iamsb");
    const userB = await member(B.tenantId);
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userB, role: "coach", scopeId: B.u10.id },
      { authData: B.owner },
    );
    await onScopeChanged({
      version: 1,
      tenantId: A.tenantId,
      scopeId: A.north.id,
      kind: "moved",
      type: "branch",
      path: `${A.rootPath}.east`,
      oldPath: A.north.path,
      occurredAt: new Date().toISOString(),
    });
    expect(
      (await iam.resolve({ userID: userB, tenantID: B.tenantId })).grants.map((g) => g.scopePath),
    ).toEqual([B.u10.path]);
  });
});
