import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import { getOrm } from "./orm";
import type { AuthData } from "../lib/auth-data";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's attendance
 * registers and marks; RLS is fail-closed.
 */
describe("attendance isolation", () => {
  let tenantA: string;
  let tenantB: string;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let coachA: AuthData;
  let eventIdA: string;

  beforeAll(async () => {
    // Create tenant A
    const slugA = testSlug("a");
    const tA = await tenancy.provisionTenant({
      accountId: null,
      accountName: "A group",
      slug: slugA,
      name: "A academy",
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
    const slugB = testSlug("b");
    const tB = await tenancy.provisionTenant({
      accountId: null,
      accountName: "B group",
      slug: slugB,
      name: "B academy",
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

    // Create a team and session for tenant A
    const branchA = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: tA.rootScopeId, name: "Branch A" },
      { authData: ownerA }
    );

    const teamAId = newPublicId("team");
    const teamNodeA = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branchA.id, name: "Team A" },
      { authData: ownerA }
    );

    // Sync team to scheduling
    await scheduling.syncTeam({
      id: teamAId,
      scopeId: teamNodeA.id,
      scopePath: teamNodeA.path,
      branchScopeId: branchA.id,
      branchPath: branchA.path,
      branchName: branchA.name,
      seasonId: newPublicId("season"),
      seasonName: "2026/27",
      seasonStatus: "active",
      name: "Team A",
      capacity: 30,
      ageRange: { min: 8, max: 10 },
      sportKeys: ["football"],
      productIds: [],
    }, { authData: ownerA });

    coachA = authAs({
      tenantID: tenantA,
      grants: [grant("coach", teamNodeA.path)],
      name: "Coach A",
    });

    // Create a session for tenant A
    const sessionA = await scheduling.createSession({
      idempotencyKey: idem(),
      teamId: teamAId,
      start: new Date(Date.now() + 3600000).toISOString(),
      end: new Date(Date.now() + 7200000).toISOString(),
      facilityId: null,
      notes: null,
    }, { authData: coachA });

    eventIdA = sessionA.eventId;

    // Create an attendance register for tenant A
    const registerA = await attendance.createRegister({
      idempotencyKey: idem(),
      eventId: eventIdA,
      teamId: teamAId,
    }, { authData: coachA });
  });

  it("list: B's coaches see none of A's registers", async () => {
    const registersB = await attendance.registerSummaries({
      teamId: null,
      from: null,
      to: null,
    }, { authData: ownerB });

    expect(registersB.registers.map(r => r.eventId)).not.toContain(eventIdA);
    expect(registersB.registers).toHaveLength(0);
  });

  it("get: B reading A's register is not_found", async () => {
    await expect(
      attendance.attendance({ eventId: eventIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B marking attendance for A's session is not_found", async () => {
    const athleteIdA = newPublicId("athlete");
    await expect(
      attendance.markAthlete({
        idempotencyKey: idem(),
        eventId: eventIdA,
        athleteId: athleteIdA,
        status: "present",
        method: "manual",
        note: null,
        minutesLate: null,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("submit: B submitting A's register is not_found", async () => {
    await expect(
      attendance.lockAttendance({
        idempotencyKey: idem(),
        eventId: eventIdA,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's registers, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(tenantA, async () => {
      const registersA = await orm.em.findAll("RegisterRow", {});
      expect(registersA.length).toBeGreaterThan(0);
      expect(registersA.map(r => r.eventId)).toContain(eventIdA);
    });

    await withTenant(tenantB, async () => {
      const registersB = await orm.em.findAll("RegisterRow", {});
      expect(registersB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a register for tenant A's event", async () => {
    await withTenant(tenantB, async () => {
      const orm = await getOrm();
      const register = orm.em.create("RegisterRow", {
        eventId: eventIdA,
        scopeId: newPublicId("scope"),
        scopePath: "does/not/matter",
        tenantId: tenantA, // Wrong tenant
        teamId: newPublicId("team"),
        state: "open",
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
