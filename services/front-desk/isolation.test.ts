import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { frontdesk, people } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { getOrm } from "./orm";
import { buildWorld, draft, type TestWorld } from "../people/testing";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's front desk
 * operations (check-ins, day passes, visitor logs); RLS is fail-closed.
 */
describe("front-desk isolation", () => {
  let worldA: TestWorld;
  let worldB: TestWorld;
  let frontDeskA: AuthData;
  let frontDeskB: AuthData;
  let checkInIdA: string;
  let dayPassIdA: string;

  beforeAll(async () => {
    // Create world A
    worldA = await buildWorld("fda");
    frontDeskA = worldA.frontDesk;

    // Create world B
    worldB = await buildWorld("fdb");
    frontDeskB = worldB.frontDesk;

    // Create an athlete in world A
    const athleteResultA = await people.createAthlete(
      draft(worldA.teams.u10.id) as never,
      { authData: frontDeskA }
    );

    // Create a check-in for world A
    const checkInA = await frontdesk.createCheckIn({
      idempotencyKey: idem(),
      athleteId: athleteResultA.athlete.id,
      facilityId: null,
      method: "manual",
      notes: null,
    }, { authData: frontDeskA });

    checkInIdA = checkInA.id;

    // Create a day pass for world A
    const dayPassA = await frontdesk.createDayPass({
      idempotencyKey: idem(),
      visitorName: "Visitor A",
      visitorPhone: "+971501234567",
      purpose: "Trial class",
      guardianId: null,
      notes: null,
    }, { authData: frontDeskA });

    dayPassIdA = dayPassA.id;
  });

  it("list: B's front desk see none of A's check-ins", async () => {
    const checkInsB = await frontdesk.listCheckIns({
      athleteId: null,
      from: null,
      to: null,
    }, { authData: frontDeskB });

    expect(checkInsB.checkIns.map(c => c.id)).not.toContain(checkInIdA);
    expect(checkInsB.checkIns).toHaveLength(0);
  });

  it("get: B reading A's check-in is not_found", async () => {
    await expect(
      frontdesk.getCheckIn({ id: checkInIdA }, { authData: frontDeskB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("list: B's front desk see none of A's day passes", async () => {
    const dayPassesB = await frontdesk.listDayPasses({
      from: null,
      to: null,
      active: null,
    }, { authData: frontDeskB });

    expect(dayPassesB.dayPasses.map(d => d.id)).not.toContain(dayPassIdA);
    expect(dayPassesB.dayPasses).toHaveLength(0);
  });

  it("get: B reading A's day pass is not_found", async () => {
    await expect(
      frontdesk.getDayPass({ id: dayPassIdA }, { authData: frontDeskB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B voiding A's day pass is not_found", async () => {
    await expect(
      frontdesk.voidDayPass({
        idempotencyKey: idem(),
        id: dayPassIdA,
        reason: "Unauthorized",
      }, { authData: frontDeskB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("checkout: B checking out A's visitor is not_found", async () => {
    await expect(
      frontdesk.checkOut({
        idempotencyKey: idem(),
        id: dayPassIdA,
      }, { authData: frontDeskB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's check-ins, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(worldA.tenantId, async () => {
      const checkInsA = await orm.em.findAll("CheckInRow", {});
      expect(checkInsA.length).toBeGreaterThan(0);
      expect(checkInsA.map(c => c.id)).toContain(checkInIdA);
    });

    await withTenant(worldB.tenantId, async () => {
      const checkInsB = await orm.em.findAll("CheckInRow", {});
      expect(checkInsB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a check-in for tenant A's athlete", async () => {
    await withTenant(worldB.tenantId, async () => {
      const orm = await getOrm();
      const checkIn = orm.em.create("CheckInRow", {
        id: checkInIdA,
        tenantId: worldA.tenantId, // Wrong tenant
        scopeId: worldA.teams.u10.scopeId,
        scopePath: worldA.teams.u10.scopePath,
        athleteId: newPublicId("athlete"),
        method: "manual",
        checkedInAt: new Date(),
        checkedInBy: frontDeskB.userID,
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
