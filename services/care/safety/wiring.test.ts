import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { AthleteRow, AthleteTeamRow, DirectoryRow, DslRow, StaffRow } from "./entities";
import { onEnrollmentChanged, onMedicalStatus } from "./internal";
import { getOrm } from "./orm";
import { onGrantChanged, onRosterChanged, onStaffChanged, onTeamChanged } from "./wiring";

describe("safety ← iam.grant-changed (the DSL rota)", () => {
  it("a dsl grant joins the rota once; a revoke with nothing left in iam drops it; other roles are ignored", async () => {
    const tenantId = newPublicId("tenant");
    const userId = newPublicId("user");
    const base = {
      version: 1 as const,
      tenantId,
      grantId: newPublicId("grant"),
      userId,
      permission: null,
      scopePath: "root",
      occurredAt: new Date().toISOString(),
    };
    const rota = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.find(DslRow, {}));
    await onGrantChanged({ ...base, dedupeKey: "g1", kind: "given", role: "coach" });
    expect(await rota()).toHaveLength(0);
    await onGrantChanged({ ...base, dedupeKey: "g2", kind: "given", role: "dsl" });
    await onGrantChanged({ ...base, dedupeKey: "g2", kind: "given", role: "dsl" });
    expect((await rota()).map((r) => r.userId)).toEqual([userId]);
    await onGrantChanged({ ...base, dedupeKey: "g3", kind: "revoked", role: "dsl" });
    expect(await rota()).toHaveLength(0);
  });
});

describe("safety ← tenancy (staff, team) / scheduling (roster) / people (enrollment) / medical (status)", () => {
  const world = () => {
    const tenantId = newPublicId("tenant");
    return {
      tenantId,
      base: { version: 1 as const, tenantId, occurredAt: new Date().toISOString() },
      inTenant: async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
        withTenant(await getOrm(), { tenantID: tenantId }, fn),
    };
  };

  it("staff-changed upserts the staff row + directory entry; leaving clears their teams", async () => {
    const { base, inTenant } = world();
    const staffId = newPublicId("staff");
    const userId = newPublicId("user");
    const teamId = newPublicId("team");
    const msg = (kind: "saved" | "left", over: { name?: string; office?: boolean } = {}) => ({
      ...base,
      dedupeKey: `staff:${staffId}:${kind}`,
      kind,
      revision: 1,
      staff: {
        staffId,
        userId,
        name: over.name ?? "Coach Sam",
        title: "Coach",
        email: null,
        office: over.office ?? false,
        teamIds: [teamId],
        status: kind === "saved" ? "active" : "left",
      },
    });
    await onStaffChanged(msg("saved"));
    await onStaffChanged(msg("saved")); // redelivery
    await onStaffChanged(msg("saved", { name: "Coach Samir", office: true }));
    const staff = await inTenant((em) => em.find(StaffRow, {}));
    expect(staff).toHaveLength(1);
    expect(staff[0]).toMatchObject({ name: "Coach Samir", title: "Coach", teamIds: [teamId] });
    expect(await inTenant((em) => em.find(DirectoryRow, {}))).toMatchObject([
      { userId, name: "Coach Samir", kind: "staff", office: true },
    ]);
    await onStaffChanged({ ...msg("left"), version: 2 as 1 }); // unknown version: ignored
    expect((await inTenant((em) => em.find(StaffRow, {})))[0]!.teamIds).toEqual([teamId]);
    await onStaffChanged(msg("left"));
    expect((await inTenant((em) => em.find(StaffRow, {})))[0]!.teamIds).toEqual([]);
  });

  it("roster-changed makes a roster-only athlete known with a team row, and removes the row on leave", async () => {
    const { base, inTenant } = world();
    const teamId = newPublicId("team");
    const athleteId = newPublicId("athlete");
    const roster = (over: { joined?: boolean; teamName?: string }) => ({
      ...base,
      dedupeKey: `roster:${teamId}:${athleteId}:${over.joined ? "joined" : "left"}`,
      teamId,
      teamName: over.teamName ?? "U10 Boys",
      teamPath: "acad.north.u10",
      joined: over.joined
        ? [{ athleteId, firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" }]
        : [],
      left: over.joined ? [] : [athleteId],
    });
    await onRosterChanged(roster({ joined: true }));
    await onRosterChanged(roster({ joined: true })); // redelivery
    expect(await inTenant((em) => em.find(AthleteRow, {}))).toMatchObject([
      { id: athleteId, firstName: "Hamad", scopePath: "acad.north.u10" },
    ]);
    expect(await inTenant((em) => em.find(AthleteTeamRow, {}))).toMatchObject([
      { athleteId, teamId, teamName: "U10 Boys", teamPath: "acad.north.u10" },
    ]);
    await onRosterChanged(roster({ joined: false }));
    expect(await inTenant((em) => em.find(AthleteTeamRow, {}))).toEqual([]);
    // the athlete stays known (desk pickup still finds them)
    expect(await inTenant((em) => em.count(AthleteRow, {}))).toBe(1);
  });

  it("team-changed renames the team on its athletes' rows; enrollment started / ended adds / removes them", async () => {
    const { base, inTenant } = world();
    const teamId = newPublicId("team");
    const athleteId = newPublicId("athlete");
    await onRosterChanged({
      ...base,
      dedupeKey: "r1",
      teamId,
      teamName: "U10 Boys",
      teamPath: "acad.north.u10",
      joined: [{ athleteId, firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" }],
      left: [],
    });
    await onTeamChanged({
      ...base,
      dedupeKey: `team:${teamId}:2`,
      kind: "updated",
      revision: 2,
      team: { teamId, name: "U10 Elite", scopePath: "acad.south.u10" } as never,
    });
    expect(await inTenant((em) => em.find(AthleteTeamRow, {}))).toMatchObject([
      { teamName: "U10 Elite", teamPath: "acad.south.u10" },
    ]);
    // another team's athletes keep their names
    const otherTeam = newPublicId("team");
    await onTeamChanged({
      ...base,
      dedupeKey: `team:${otherTeam}:1`,
      kind: "updated",
      revision: 1,
      team: { teamId: otherTeam, name: "Other", scopePath: "x" } as never,
    });
    expect((await inTenant((em) => em.find(AthleteTeamRow, {})))[0]!.teamName).toBe("U10 Elite");

    const second = newPublicId("team");
    const enrol = (kind: "started" | "ended", athlete: string, team: string) => ({
      ...base,
      dedupeKey: `enr:${kind}:${athlete}:${team}`,
      scopePath: "acad.north.u12",
      kind,
      enrollmentId: newPublicId("enrollment"),
      athleteId: athlete,
      teamId: team,
      seasonId: newPublicId("season"),
      sportKey: "football",
      on: "2026-09-01",
      endReason: null,
      transferId: null,
    });
    await onEnrollmentChanged(enrol("started", athleteId, second));
    await onEnrollmentChanged(enrol("started", athleteId, second)); // redelivery
    const teams = await inTenant((em) =>
      em.find(AthleteTeamRow, { athleteId: athleteId as never }),
    );
    expect(teams.map((t) => t.teamId).sort()).toEqual([teamId, second].sort());
    await onEnrollmentChanged(enrol("ended", athleteId, second));
    expect(
      (await inTenant((em) => em.find(AthleteTeamRow, { athleteId: athleteId as never }))).map(
        (t) => t.teamId,
      ),
    ).toEqual([teamId]);

    // an athlete safety has never heard of is ignored, not created
    await onEnrollmentChanged(enrol("started", newPublicId("athlete"), second));
    expect(await inTenant((em) => em.count(AthleteRow, {}))).toBe(1);
  });

  it("medical status-changed carries only the alert flag onto the athlete", async () => {
    const { base, inTenant } = world();
    const athleteId = newPublicId("athlete");
    await onRosterChanged({
      ...base,
      dedupeKey: "r1",
      teamId: newPublicId("team"),
      teamName: "U10",
      teamPath: "acad.u10",
      joined: [{ athleteId, firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" }],
      left: [],
    });
    const status = (hasAlert: boolean, id = athleteId) => ({
      ...base,
      dedupeKey: `med:${hasAlert}`,
      athleteId: id,
      status: "available",
      statusNote: null,
      clearance: "valid",
      clearanceExpiresOn: "2027-01-01",
      hasAlert,
      cause: "card" as const,
    });
    await onMedicalStatus(status(true));
    expect(
      (await inTenant((em) => em.findOneOrFail(AthleteRow, { id: athleteId as never })))
        .medicalAlert,
    ).toBe(true);
    await onMedicalStatus(status(false));
    expect(
      (await inTenant((em) => em.findOneOrFail(AthleteRow, { id: athleteId as never })))
        .medicalAlert,
    ).toBe(false);
    // an unknown athlete is a no-op
    await expect(onMedicalStatus(status(true, newPublicId("athlete")))).resolves.toBeUndefined();
  });
});
