import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { AccountMemberRow } from "../../../database/entities/entities";
import { storedCity, storedPin } from "../actions/org-map";
import { getOrm } from "../../../database/orm";
import { tenantById } from "../services/tree.service";

/*
 * The organization map (R1-107, CTO brief 26 Nov): academies in the caller's organization reach
 * with their branches' stored pins; no geocoding; a branch without a pin is listed with a null
 * location; a member whose reach covers one academy never sees another; somebody outside the
 * organization gets nothing; a second organization's academies never appear.
 */

const DUBAI = { lat: 25.2048493, lng: 55.2707828 };

async function academy(label: string, accountId: string | null) {
  const t = await tenancy.provisionTenant({
    accountId,
    accountName: `Map ${label} group`,
    slug: testSlug(label),
    name: `Map ${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    country: "AE",
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

async function branch(
  a: Awaited<ReturnType<typeof academy>>,
  name: string,
  profile: Record<string, unknown>,
) {
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: a.rootScopeId, name },
    { authData: a.owner },
  );
  await withTenant(await getOrm(), a.owner, (em) =>
    em.execute(
      `INSERT INTO structure_nodes (tenant_id, scope_id, kind, profile, updated_at)
       VALUES (?::uuid, ?::uuid, 'branch', ?::jsonb, now())
       ON CONFLICT (tenant_id, scope_id) DO UPDATE SET profile = EXCLUDED.profile`,
      [fromPublicId("tenant", a.tenantId), fromPublicId("scope", node.id), JSON.stringify(profile)],
    ),
  );
  return node;
}

async function addMember(
  tenantId: string,
  userId: string,
  role: "owner" | "admin" | "viewer",
  academyIds: string[] | null,
) {
  await withGlobal(await getOrm(), async (em) => {
    const academyRow = await tenantById(em, tenantId);
    em.create(AccountMemberRow, {
      accountId: academyRow.accountId,
      userId,
      role,
      academyIds,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await em.flush();
  });
}

/** AuthData for a person acting in one academy (their grant there does not widen the reach). */
const actingIn = (tenantID: string, rootPath: string, userID: string) =>
  authAs({ tenantID, userID, grants: [grant("owner", rootPath)] });

describe("GET /account/map", () => {
  let first: Awaited<ReturnType<typeof academy>>;
  let second: Awaited<ReturnType<typeof academy>>;
  let other: Awaited<ReturnType<typeof academy>>;
  let pinned: { id: string };
  let unpinned: { id: string };
  let otherBranch: { id: string };
  const ownerId = newPublicId("user");
  const viewerId = newPublicId("user");
  const outsiderId = newPublicId("user");
  const otherOwnerId = newPublicId("user");

  beforeAll(async () => {
    first = await academy("mapa", null);
    second = await academy("mapb", first.accountId);
    other = await academy("mapz", null);
    pinned = await branch(first, "Downtown", { city: " Dubai ", location: DUBAI });
    unpinned = await branch(second, "Corniche", { city: "Abu Dhabi" });
    otherBranch = await branch(other, "Elsewhere", { city: "Riyadh", location: DUBAI });
    await addMember(first.tenantId, ownerId, "owner", null);
    await addMember(first.tenantId, viewerId, "viewer", [second.tenantId]);
    await addMember(other.tenantId, otherOwnerId, "owner", null);
  });

  it("an owner sees every academy of the organization with its stored pins", async () => {
    const map = await tenancy.organizationMap({
      authData: actingIn(first.tenantId, first.rootPath, ownerId),
    });
    expect(map.organization.id).toBe(first.accountId);
    expect(map.academies.map((a) => a.tenantId).sort()).toEqual(
      [first.tenantId, second.tenantId].sort(),
    );
    const a = map.academies.find((x) => x.tenantId === first.tenantId);
    expect(a).toMatchObject({ name: "Map mapa academy", dataRegion: "uae" });
    expect(a?.branches).toEqual([
      { scopeId: pinned.id, name: "Downtown", city: "Dubai", location: DUBAI },
    ]);
  });

  it("a branch without a stored pin is listed with a null location, never geocoded", async () => {
    const map = await tenancy.organizationMap({
      authData: actingIn(first.tenantId, first.rootPath, ownerId),
    });
    const b = map.academies.find((x) => x.tenantId === second.tenantId);
    expect(b?.branches).toEqual([
      { scopeId: unpinned.id, name: "Corniche", city: "Abu Dhabi", location: null },
    ]);
  });

  it("a member whose reach covers academy B does not see academy A", async () => {
    for (const where of [second, first]) {
      const map = await tenancy.organizationMap({
        authData: actingIn(where.tenantId, where.rootPath, viewerId),
      });
      expect(map.academies.map((a) => a.tenantId)).toEqual([second.tenantId]);
      const text = JSON.stringify(map);
      expect(text).not.toContain(first.tenantId);
      expect(text).not.toContain(pinned.id);
      expect(text).not.toContain("Downtown");
    }
  });

  it("an academy owner who is not a member of the organization is refused", async () => {
    await expect(
      tenancy.organizationMap({ authData: actingIn(first.tenantId, first.rootPath, outsiderId) }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("another organization's academies and branches never appear", async () => {
    const mine = await tenancy.organizationMap({
      authData: actingIn(first.tenantId, first.rootPath, ownerId),
    });
    const text = JSON.stringify(mine);
    expect(text).not.toContain(other.tenantId);
    expect(text).not.toContain(otherBranch.id);
    const theirs = await tenancy.organizationMap({
      authData: actingIn(other.tenantId, other.rootPath, otherOwnerId),
    });
    expect(theirs.academies.map((a) => a.tenantId)).toEqual([other.tenantId]);
    expect(JSON.stringify(theirs)).not.toContain(first.tenantId);
  });

  it("an owner of one organization acting in another organization's academy is refused", async () => {
    await expect(
      tenancy.organizationMap({ authData: actingIn(other.tenantId, other.rootPath, ownerId) }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("stored pin and city", () => {
  it("keeps a real coordinate and drops anything else", () => {
    expect(storedPin(DUBAI)).toEqual(DUBAI);
    for (const bad of [
      null,
      undefined,
      "25.2,55.3",
      { lat: "25", lng: 55 },
      { lat: 91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: Number.NaN, lng: 0 },
      { lat: 0 },
    ])
      expect(storedPin(bad)).toBeNull();
  });

  it("trims the city and reads anything else as none", () => {
    expect(storedCity("  Dubai ")).toBe("Dubai");
    expect(storedCity(42)).toBe("");
    expect(storedCity(undefined)).toBe("");
  });
});
