import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { person_registry } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { getOrm } from "./orm";
import { newPublicId } from "@academorix/db";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's person records;
 * RLS is fail-closed. The person registry holds references to persons across services.
 */
describe("person-registry isolation", () => {
  let tenantA: string;
  let tenantB: string;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let personIdA: string;

  beforeAll(async () => {
    // Create tenant A
    const slugA = testSlug("pra");
    const tA = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Registry A group",
      slug: slugA,
      name: "Registry A academy",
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
    const slugB = testSlug("prb");
    const tB = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Registry B group",
      slug: slugB,
      name: "Registry B academy",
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

    // Register a person for tenant A
    const personA = await person_registry.registerPerson({
      idempotencyKey: idem(),
      userId: newPublicId("user"),
      firstName: "Person",
      lastName: "A",
      email: "person.a@example.com",
      phone: "+971501234567",
      dateOfBirth: "1990-01-01",
      role: "staff",
    }, { authData: ownerA });

    personIdA = personA.id;
  });

  it("list: B's staff see none of A's persons", async () => {
    const personsB = await person_registry.listPersons({
      role: null,
      search: null,
    }, { authData: ownerB });

    expect(personsB.persons.map(p => p.id)).not.toContain(personIdA);
    expect(personsB.persons).toHaveLength(0);
  });

  it("get: B reading A's person is not_found", async () => {
    await expect(
      person_registry.getPerson({ id: personIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("search: B searching for A's person gets zero results", async () => {
    const resultsB = await person_registry.searchPersons({
      query: "Person A",
      limit: 10,
    }, { authData: ownerB });

    expect(resultsB.results.map(r => r.id)).not.toContain(personIdA);
    expect(resultsB.results).toHaveLength(0);
  });

  it("update: B updating A's person is not_found", async () => {
    await expect(
      person_registry.updatePerson({
        idempotencyKey: idem(),
        id: personIdA,
        firstName: "Hacked",
        lastName: "Person",
        email: null,
        phone: null,
        dateOfBirth: null,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("merge: B merging A's person is not_found", async () => {
    await expect(
      person_registry.mergePersons({
        idempotencyKey: idem(),
        sourceId: personIdA,
        targetId: newPublicId("person"),
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's persons, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(tenantA, async () => {
      const personsA = await orm.em.findAll("PersonRow", {});
      expect(personsA.length).toBeGreaterThan(0);
      expect(personsA.map(p => p.id)).toContain(personIdA);
    });

    await withTenant(tenantB, async () => {
      const personsB = await orm.em.findAll("PersonRow", {});
      expect(personsB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a person for tenant A", async () => {
    await withTenant(tenantB, async () => {
      const orm = await getOrm();
      const person = orm.em.create("PersonRow", {
        id: personIdA,
        tenantId: tenantA, // Wrong tenant
        userId: newPublicId("user"),
        firstName: "Stolen",
        lastName: "Person",
        email: "stolen@example.com",
        role: "staff",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
