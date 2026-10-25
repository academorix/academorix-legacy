import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../live/events";

/* Ported from packages/academorix/api/src/fixtures/access.test.ts, against the real iam handlers. */

/** A real member of the academy (createGrant refuses anyone else). */
async function member(tenantId: string): Promise<string> {
  const userId = newPublicId("user");
  await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
  return userId;
}

async function provision(label: string, businessType = "academy") {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType,
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

describe("access grants", () => {
  let A: Awaited<ReturnType<typeof provision>>;

  beforeAll(async () => {
    A = await provision("grants");
  });

  it("give → change → revoke round-trips; revoked grants only show with includeRevoked", async () => {
    const given = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: await member(A.tenantId),
        role: "front_desk",
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    expect(given).toMatchObject({ role: "front_desk", status: "active", scopePath: A.rootPath });

    const changed = await iam.updateGrant(
      { idempotencyKey: idem(), id: given.id, note: "Reception" },
      { authData: A.owner },
    );
    expect(changed.note).toBe("Reception");

    const revoked = await iam.revokeGrant({ id: given.id }, { authData: A.owner });
    expect(revoked.status).toBe("revoked");

    const live = await iam.listGrants({}, { authData: A.owner });
    expect(live.items.some((g) => g.id === given.id)).toBe(false);
    expect(live.items.every((g) => g.status !== "revoked")).toBe(true);
    const all = await iam.listGrants({ includeRevoked: true }, { authData: A.owner });
    expect(all.items.some((g) => g.id === given.id)).toBe(true);
  });

  it("give, change and revoke each tell open consoles (record-changed `grant`, CXF-005)", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    try {
      const given = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: await member(A.tenantId),
          role: "front_desk",
          scopeId: A.rootScopeId,
        },
        { authData: A.owner },
      );
      await iam.updateGrant(
        { idempotencyKey: idem(), id: given.id, note: "Desk" },
        { authData: A.owner },
      );
      await iam.revokeGrant({ id: given.id }, { authData: A.owner });
      const sent = spy.mock.calls
        .map((c) => c[0] as RecordChangedV1)
        .filter((m) => m.resource === "grant" && m.id === given.id);
      expect(sent.map((m) => m.op)).toEqual(["create", "update", "delete"]);
      expect(sent.every((m) => m.tenantId === A.tenantId && m.scopePath === A.rootPath)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("is idempotent and refuses a grant with both or neither of role / permission", async () => {
    const subjectUserId = await member(A.tenantId);
    const k = idem();
    const req = { idempotencyKey: k, subjectUserId, role: "front_desk", scopeId: A.rootScopeId };
    const a = await iam.createGrant(req, { authData: A.owner });
    const b = await iam.createGrant(req, { authData: A.owner });
    expect(b.id).toBe(a.id);

    await expect(
      iam.createGrant(
        { idempotencyKey: idem(), subjectUserId, scopeId: A.rootScopeId },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId,
          role: "front_desk",
          permission: "people.view",
          scopeId: A.rootScopeId,
        },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("only gives the business type's roles: a gym has no head coach (row 2.49)", async () => {
    const G = await provision("grantsgym", "gym");
    const give = async (role: string) =>
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: await member(G.tenantId),
          role,
          scopeId: G.rootScopeId,
        },
        { authData: G.owner },
      );
    await expect(give("head_coach")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(give("medical")).rejects.toMatchObject({ code: "invalid_argument" });
    expect(await give("front_desk")).toMatchObject({ role: "front_desk", status: "active" });
    // A role no business type lists is never type-gated.
    expect(await give("viewer")).toMatchObject({ role: "viewer" });
  });

  it("refuses a grant for someone who is not a member of the academy", async () => {
    const B = await provision("grantsb");
    const elsewhere = await member(B.tenantId);
    for (const subjectUserId of [newPublicId("user"), elsewhere])
      await expect(
        iam.createGrant(
          { idempotencyKey: idem(), subjectUserId, role: "front_desk", scopeId: A.rootScopeId },
          { authData: A.owner },
        ),
      ).rejects.toMatchObject({ code: "not_found", message: "user not found" });
  });
});
