import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it, vi } from "vitest";
import { competitions as competition } from "~encore/clients";

import { idem } from "#lib/testing";
import * as events from "../../../infra/topics";
import { draftFor, past, world } from "../../../__tests__/test-world";
import {
  CompAthleteRow,
  CompGuardianRow,
  CompSquadRow,
  CompTeamRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  onAthleteRegistered,
  onEnrollmentChanged,
  onGuardianLinked,
  onScopeChanged,
  onTeamChanged,
} from "../listeners/subscriptions.listener";

describe("competition ← people/tenancy events", () => {
  it("onAthleteRegistered creates athlete, guardians and squad", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const guardian1 = newPublicId("user");
    const guardian2 = newPublicId("user");
    const enrollmentId = newPublicId("enrollment");
    const teamId = newPublicId("team");

    await onAthleteRegistered({
      version: 1,
      dedupeKey: "a1",
      tenantId,
      athleteId,
      athlete: { firstName: "Layla", lastName: "H" },
      guardians: [{ userId: guardian1 }, { userId: guardian2 }],
      enrollment: { enrollmentId, teamId },
    });

    const orm = await getOrm();
    const athlete = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompAthleteRow, { id: athleteId as never }),
    );
    const guardians = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(CompGuardianRow, { athleteId: athleteId as never }),
    );
    const squad = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompSquadRow, { enrollmentId: enrollmentId as never }),
    );

    expect(athlete).toMatchObject({ firstName: "Layla", lastName: "H" });
    expect(guardians).toHaveLength(2);
    expect(guardians.map((g) => g.userId)).toEqual(expect.arrayContaining([guardian1, guardian2]));
    expect(squad).toMatchObject({ athleteId, teamId, active: true });

    // Other tenant not touched
    const otherTenant = newPublicId("tenant");
    const count = await withTenant(orm, { tenantID: otherTenant }, (em) =>
      em.count(CompAthleteRow, {}),
    );
    expect(count).toBe(0);
  });

  it("onEnrollmentChanged toggles active", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const enrollmentId = newPublicId("enrollment");
    const teamId = newPublicId("team");
    const orm = await getOrm();

    // Started
    await onEnrollmentChanged({
      version: 1,
      dedupeKey: "e1",
      tenantId,
      enrollmentId,
      athleteId,
      teamId,
      kind: "started",
    });

    const squad1 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompSquadRow, { enrollmentId: enrollmentId as never }),
    );
    expect(squad1).toMatchObject({ active: true });

    // Ended
    await onEnrollmentChanged({
      version: 1,
      dedupeKey: "e2",
      tenantId,
      enrollmentId,
      athleteId,
      teamId,
      kind: "ended",
    });

    const squad2 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompSquadRow, { enrollmentId: enrollmentId as never }),
    );
    expect(squad2).toMatchObject({ active: false });

    // Redelivery is a no-op
    await onEnrollmentChanged({
      version: 1,
      dedupeKey: "e3",
      tenantId,
      enrollmentId,
      athleteId,
      teamId,
      kind: "started",
    });

    const count = await withTenant(orm, { tenantID: tenantId }, (em) => em.count(CompSquadRow, {}));
    expect(count).toBe(1);

    // Other tenant not touched
    const tenantB = newPublicId("tenant");
    const countB = await withTenant(orm, { tenantID: tenantB }, (em) => em.count(CompSquadRow, {}));
    expect(countB).toBe(0);
  });

  it("onGuardianLinked adds and removes links", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const userId = newPublicId("user");
    const orm = await getOrm();

    // Linked
    await onGuardianLinked({
      version: 1,
      dedupeKey: "g1",
      tenantId,
      athleteId,
      userId,
      kind: "linked",
    });

    const guardian1 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompGuardianRow, { userId: userId as never, athleteId: athleteId as never }),
    );
    expect(guardian1).not.toBeNull();

    // Unlinked
    await onGuardianLinked({
      version: 1,
      dedupeKey: "g2",
      tenantId,
      athleteId,
      userId,
      kind: "unlinked",
    });

    const guardian2 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompGuardianRow, { userId: userId as never, athleteId: athleteId as never }),
    );
    expect(guardian2).toBeNull();

    // Other tenant not touched
    const tenantA = newPublicId("tenant");
    await onGuardianLinked({
      version: 1,
      dedupeKey: "g3",
      tenantId: tenantA,
      athleteId,
      userId,
      kind: "linked",
    });

    const tenantB = newPublicId("tenant");
    const countB = await withTenant(orm, { tenantID: tenantB }, (em) =>
      em.count(CompGuardianRow, {}),
    );
    expect(countB).toBe(0);
  });

  it("onTeamChanged upserts teams", async () => {
    const tenantId = newPublicId("tenant");
    const teamId = newPublicId("team");
    const scopeId = newPublicId("scope");
    const orm = await getOrm();

    // Create
    await onTeamChanged({
      version: 1,
      dedupeKey: "team:v1",
      tenantId,
      kind: "created",
      revision: 1,
      team: {
        teamId,
        scopeId,
        scopePath: "root.team1",
        branch: null,
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      occurredAt: new Date().toISOString(),
    });

    const team1 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompTeamRow, { id: teamId as never }, { filters: { scope: false } }),
    );
    expect(team1).toMatchObject({ name: "U10 Boys", scopePath: "root.team1" });

    // Update
    await onTeamChanged({
      version: 1,
      dedupeKey: "team:v2",
      tenantId,
      kind: "updated",
      revision: 2,
      team: {
        teamId,
        scopeId,
        scopePath: "root.team1",
        branch: null,
        name: "U10 Boys Updated",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      occurredAt: new Date().toISOString(),
    });

    const team2 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompTeamRow, { id: teamId as never }, { filters: { scope: false } }),
    );
    expect(team2).toMatchObject({ name: "U10 Boys Updated" });
    const count = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.count(CompTeamRow, {}, { filters: { scope: false } }),
    );
    expect(count).toBe(1);

    // Other tenant not touched
    const tenantB = newPublicId("tenant");
    const countB = await withTenant(orm, { tenantID: tenantB }, (em) =>
      em.count(CompTeamRow, {}, { filters: { scope: false } }),
    );
    expect(countB).toBe(0);
  });

  it("onScopeChanged moves team paths", async () => {
    const tenantId = newPublicId("tenant");
    const teamId1 = newPublicId("team");
    const teamId2 = newPublicId("team");
    const scopeId1 = newPublicId("scope");
    const scopeId2 = newPublicId("scope");
    const orm = await getOrm();

    // Create teams under old path
    await onTeamChanged({
      version: 1,
      dedupeKey: "t1",
      tenantId,
      kind: "created",
      revision: 1,
      team: {
        teamId: teamId1,
        scopeId: scopeId1,
        scopePath: "old_branch.team1",
        branch: null,
        name: "Team 1",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      occurredAt: new Date().toISOString(),
    });

    await onTeamChanged({
      version: 1,
      dedupeKey: "t2",
      tenantId,
      kind: "created",
      revision: 1,
      team: {
        teamId: teamId2,
        scopeId: scopeId2,
        scopePath: "old_branch.team2",
        branch: null,
        name: "Team 2",
        sportKey: "football",
        ageGroup: "U12",
        level: "development",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      occurredAt: new Date().toISOString(),
    });

    // Move
    await onScopeChanged({
      version: 1,
      tenantId,
      kind: "moved",
      path: "new_branch",
      oldPath: "old_branch",
    });

    const teams = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(CompTeamRow, {}, { filters: { scope: false } }),
    );
    expect(teams).toHaveLength(2);
    expect(teams.map((t) => t.scopePath).sort()).toEqual(["new_branch.team1", "new_branch.team2"]);

    // Non-moved ignored
    const teamId3 = newPublicId("team");
    const scopeId3 = newPublicId("scope");

    await onTeamChanged({
      version: 1,
      dedupeKey: "t3",
      tenantId,
      kind: "created",
      revision: 1,
      team: {
        teamId: teamId3,
        scopeId: scopeId3,
        scopePath: "branch.team",
        branch: null,
        name: "Team 3",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      occurredAt: new Date().toISOString(),
    });

    await onScopeChanged({
      version: 1,
      tenantId,
      kind: "renamed",
      path: "new_branch",
      oldPath: null,
    });

    const team3 = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(CompTeamRow, { id: teamId3 as never }, { filters: { scope: false } }),
    );
    expect(team3?.scopePath).toBe("branch.team");

    // Other tenant not touched
    const tenantA = newPublicId("tenant");
    const teamId4 = newPublicId("team");
    const scopeId4 = newPublicId("scope");

    await onTeamChanged({
      version: 1,
      dedupeKey: "t4",
      tenantId: tenantA,
      kind: "created",
      revision: 1,
      team: {
        teamId: teamId4,
        scopeId: scopeId4,
        scopePath: "old_branch.team",
        branch: null,
        name: "Team 4",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      occurredAt: new Date().toISOString(),
    });

    await onScopeChanged({
      version: 1,
      tenantId: newPublicId("tenant"),
      kind: "moved",
      path: "new_branch",
      oldPath: "old_branch",
    });

    const teamA = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(CompTeamRow, { id: teamId4 as never }, { filters: { scope: false } }),
    );
    expect(teamA?.scopePath).toBe("old_branch.team");
  });
});

describe("competition → scheduling: fixture-changed cancelled", () => {
  it("cancelling our fixture publishes kind cancelled (scheduling drops the match event)", async () => {
    const w = await world("cxl");
    const d = await competition.createCompetition(
      draftFor(w, { name: "Cancel wiring", firstFixtureAt: past(-3), doubleRoundRobin: false }),
      { authData: w.owner },
    );
    const ours = d.rounds.flatMap((r) => r.fixtures).find((f) => f.team)!;
    const spy = vi.spyOn(events.fixtureChanged, "publish").mockResolvedValue("msg");
    await competition.cancelFixture(
      { idempotencyKey: idem(), fixtureId: ours.id },
      { authData: w.owner },
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        kind: "cancelled",
        status: "cancelled",
        fixtureId: ours.id,
        competitionId: d.competition.id,
        teamId: w.u10.id,
        tenantId: w.tenantId,
      }),
    );
    // Retrying with a new key is a no-op: nothing is published twice.
    spy.mockClear();
    await competition.cancelFixture(
      { idempotencyKey: idem(), fixtureId: ours.id },
      { authData: w.owner },
    );
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
