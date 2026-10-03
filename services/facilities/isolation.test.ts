import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { facilities } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { getOrm } from "./orm";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's facilities;
 * RLS is fail-closed.
 */
describe("facilities isolation", () => {
  let tenantA: string;
  let tenantB: string;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let facilityIdA: string;

  beforeAll(async () => {
    // Create tenant A
    const slugA = testSlug("fa");
    const tA = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Facility A group",
      slug: slugA,
      name: "Facility A academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    tenantA = tA.tenantId;
    ownerA = authAs({
      tenantID: tenantA,
      grants: [grant("owner", tA.rootPath)],
      name: "Owner A",
    });

    // Create tenant B
    const slugB = testSlug("fb");
    const tB = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Facility B group",
      slug: slugB,
      name: "Facility B academy",
      businessType: "academy",
      brandColor: "#654321",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    tenantB = tB.tenantId;
    ownerB = authAs({
      tenantID: tenantB,
      grants: [grant("owner", tB.rootPath)],
      name: "Owner B",
    });

    // Create a facility for tenant A
    const facilityA = await facilities.createFacility({
      idempotencyKey: idem(),
      name: "Field A",
      type: "outdoor",
      capacity: 50,
      amenities: ["parking", "lights"],
      location: {
        address: "123 Main St",
        city: "Dubai",
        country: "AE",
      },
      notes: null,
    }, { authData: ownerA });

    facilityIdA = facilityA.id;
  });

  it("list: B's staff see none of A's facilities", async () => {
    const facilitiesB = await facilities.listFacilities({}, { authData: ownerB });
    expect(facilitiesB.facilities.map(f => f.id)).not.toContain(facilityIdA);
    expect(facilitiesB.facilities).toHaveLength(0);
  });

  it("get: B reading A's facility is not_found", async () => {
    await expect(
      facilities.getFacility({ id: facilityIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B modifying A's facility is not_found", async () => {
    await expect(
      facilities.updateFacility({
        idempotencyKey: idem(),
        id: facilityIdA,
        name: "Hacked",
        type: "indoor",
        capacity: 100,
        amenities: [],
        location: null,
        notes: null,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete: B deleting A's facility is not_found", async () => {
    await expect(
      facilities.deleteFacility({
        idempotencyKey: idem(),
        id: facilityIdA,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's facilities, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(tenantA, async () => {
      const facilitiesA = await orm.em.findAll("FacilityRow", {});
      expect(facilitiesA.length).toBeGreaterThan(0);
      expect(facilitiesA.map(f => f.id)).toContain(facilityIdA);
    });

    await withTenant(tenantB, async () => {
      const facilitiesB = await orm.em.findAll("FacilityRow", {});
      expect(facilitiesB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a facility for tenant A", async () => {
    await withTenant(tenantB, async () => {
      const orm = await getOrm();
      const facility = orm.em.create("FacilityRow", {
        id: facilityIdA,
        tenantId: tenantA, // Wrong tenant
        scopeId: newPublicId("scope"),
        scopePath: "does/not/matter",
        name: "Stolen Facility",
        type: "indoor",
        capacity: 100,
        amenities: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
