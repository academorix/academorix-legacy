import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import {
  DevAthleteRow,
  DevEnrollmentRow,
  DevGuardianRow,
  DevMarkRow,
  DevTeamRow,
} from "./entities";
import { getOrm } from "./orm";
import {
  onAthleteRegistered,
  onAthleteUpdated,
  onAttendanceSubmitted,
  onEnrollmentChanged,
  onGuardianLinked,
  onScopeChanged,
  onSeasonChanged,
  onTeamChanged,
} from "./subscriptions";

describe("development ← people.athlete-updated", () => {
  it("keeps gender, photo consent and the athlete's own login (awards' sharing rule reads them)", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const selfUserId = newPublicId("user");
    const msg = {
      version: 1 as const,
      dedupeKey: "u1",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Layla",
      lastName: "H",
      dateOfBirth: "2014-02-02",
      gender: "female",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    await onAthleteUpdated(msg);
    await onAthleteUpdated({ ...msg, dedupeKey: "u2", photoConsent: true, selfUserId });
    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DevAthleteRow, { id: athleteId as never }),
    );
    expect(row).toMatchObject({
      gender: "female",
      photoConsent: true,
      selfUserId,
      firstName: "Layla",
    });
  });
});

describe("development ← people / attendance / tenancy (read models)", () => {
  const world = () => {
    const tenantId = newPublicId("tenant");
    return {
      tenantId,
      base: { version: 1 as const, tenantId, occurredAt: new Date().toISOString() },
      inTenant: async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
        withTenant(await getOrm(), { tenantID: tenantId }, fn),
    };
  };
  const snapshot = (teamId: string, over: Record<string, unknown> = {}) => ({
    teamId,
    scopeId: newPublicId("scope"),
    scopePath: "acad.north.u10",
    branch: null,
    name: "U10 Boys",
    sportKey: "football",
    ageGroup: "U10",
    level: "Development",
    capacity: 20,
    status: "active",
    season: {
      id: "ssn_1",
      name: "2026/27",
      status: "active",
      startsOn: "2026-09-01",
      endsOn: "2027-06-30",
    },
    ageRule: null,
    registrationWindow: null,
    plan: null,
    coaches: [
      { staffId: "stf_1", userId: "usr_coach", name: "Coach", title: "Coach", role: "coach" },
      { staffId: "stf_2", userId: null, name: "No login", title: "Assistant", role: "assistant" },
    ],
    ...over,
  });

  it("team-changed upserts the team (coaches with a login only) and season-changed renames its season", async () => {
    const { base, inTenant } = world();
    const teamId = newPublicId("team");
    const seasonId = newPublicId("season");
    const season = (name: string) => ({
      id: seasonId,
      name,
      status: "active",
      startsOn: "2026-09-01",
      endsOn: "2027-06-30",
    });
    const changed = (name: string) => ({
      ...base,
      dedupeKey: `team:${teamId}:${name}`,
      kind: "updated" as const,
      revision: 1,
      team: snapshot(teamId, { name, season: season("2026/27") }) as never,
    });
    await onTeamChanged(changed("U10 Boys"));
    await onTeamChanged(changed("U10 Boys")); // redelivery
    await onTeamChanged(changed("U10 Girls"));
    const rows = await inTenant((em) => em.find(DevTeamRow, {}, { filters: { scope: false } }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "U10 Girls",
      sportKey: "football",
      seasonId: seasonId,
      seasonName: "2026/27",
      seasonEndsOn: "2027-06-30",
      coachUserIds: ["usr_coach"],
    });

    await onSeasonChanged({
      ...base,
      dedupeKey: "season-1",
      season: { ...season("2027/28"), startsOn: "2027-09-01", endsOn: "2028-06-30" },
      teamIds: [teamId],
    });
    expect(
      await inTenant((em) =>
        em.findOneOrFail(DevTeamRow, { id: teamId as never }, { filters: { scope: false } }),
      ),
    ).toMatchObject({
      seasonName: "2027/28",
      seasonStartsOn: "2027-09-01",
      seasonEndsOn: "2028-06-30",
    });

    // an unknown version is ignored
    await onTeamChanged({ ...changed("ignored"), version: 2 as 1 });
    expect(
      (await inTenant((em) => em.find(DevTeamRow, {}, { filters: { scope: false } })))[0]!.name,
    ).toBe("U10 Girls");
  });

  it("athlete-registered builds athlete, guardians and placement; enrollment and guardian events follow", async () => {
    const { base, inTenant } = world();
    const teamId = newPublicId("team");
    await onTeamChanged({
      ...base,
      dedupeKey: "t1",
      kind: "created",
      revision: 1,
      team: snapshot(teamId) as never,
    });
    const athleteId = newPublicId("athlete");
    const guardian = newPublicId("user");
    const enrollmentId = newPublicId("enrollment");
    const registered = {
      ...base,
      dedupeKey: "reg-1",
      scopeId: newPublicId("scope"),
      scopePath: "acad.north.u10",
      athleteId,
      athlete: { firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" },
      guardians: [{ userId: guardian, isPrimary: true }],
      enrollment: {
        enrollmentId,
        teamId,
        seasonId: "ssn_1",
        sportKey: "football",
        startedOn: "2026-09-02",
      },
      membership: null,
      source: "create" as const,
      sourceId: null,
      actorUserId: null,
    };
    await onAthleteRegistered(registered);
    await onAthleteRegistered(registered); // redelivery
    expect(await inTenant((em) => em.find(DevAthleteRow, {}))).toMatchObject([
      { id: athleteId, firstName: "Hamad" },
    ]);
    expect(await inTenant((em) => em.find(DevGuardianRow, {}))).toMatchObject([
      { userId: guardian, athleteId },
    ]);
    expect(
      await inTenant((em) => em.find(DevEnrollmentRow, {}, { filters: { scope: false } })),
    ).toMatchObject([{ id: enrollmentId, teamId, startedOn: "2026-09-02", endedOn: null }]);

    const enrol = (kind: "started" | "ended", on: string) => ({
      ...base,
      dedupeKey: `enr:${kind}`,
      scopePath: "acad.north.u10",
      kind,
      enrollmentId,
      athleteId,
      teamId,
      seasonId: "ssn_1",
      sportKey: "football",
      on,
      endReason: null,
      transferId: null,
    });
    await onEnrollmentChanged(enrol("ended", "2027-01-15"));
    expect(
      (
        await inTenant((em) =>
          em.findOneOrFail(
            DevEnrollmentRow,
            { id: enrollmentId as never },
            { filters: { scope: false } },
          ),
        )
      ).endedOn,
    ).toBe("2027-01-15");

    const second = newPublicId("user");
    const link = (kind: "linked" | "unlinked", userId: string) => ({
      ...base,
      dedupeKey: `g:${kind}:${userId}`,
      athleteId,
      userId,
      kind,
      childCount: kind === "linked" ? 1 : 0,
    });
    await onGuardianLinked(link("linked", second));
    await onGuardianLinked(link("linked", second));
    expect(await inTenant((em) => em.count(DevGuardianRow, {}))).toBe(2);
    await onGuardianLinked(link("unlinked", guardian));
    expect(await inTenant((em) => em.find(DevGuardianRow, {}))).toMatchObject([{ userId: second }]);
  });

  it("a submitted register marks the active roster present except the absent ones, and a resubmit corrects it", async () => {
    const { base, inTenant } = world();
    const teamId = newPublicId("team");
    await onTeamChanged({
      ...base,
      dedupeKey: "t1",
      kind: "created",
      revision: 1,
      team: snapshot(teamId) as never,
    });
    const [a, b, c] = [newPublicId("athlete"), newPublicId("athlete"), newPublicId("athlete")];
    for (const id of [a, b, c])
      await onEnrollmentChanged({
        ...base,
        dedupeKey: `enr:${id}`,
        scopePath: "acad.north.u10",
        kind: "started",
        enrollmentId: newPublicId("enrollment"),
        athleteId: id,
        teamId,
        seasonId: "ssn_1",
        sportKey: "football",
        on: "2026-09-01",
        endReason: null,
        transferId: null,
      });
    const eventId = newPublicId("event");
    const register = (absent: string[]) => ({
      ...base,
      dedupeKey: `att:${absent.join(",")}`,
      eventId,
      teamId,
      scopePath: "acad.north.u10",
      state: "submitted" as const,
      counts: { present: 3 - absent.length, late: 0, absent: absent.length, excused: 0 },
      absentAthleteIds: absent,
    });
    await onAttendanceSubmitted(register([b]));
    const marks = async () =>
      Object.fromEntries(
        (await inTenant((em) => em.find(DevMarkRow, { eventId: eventId as never }))).map((m) => [
          m.athleteId,
          m.attended,
        ]),
      );
    expect(await marks()).toEqual({ [a]: true, [b]: false, [c]: true });
    await onAttendanceSubmitted(register([])); // a correction
    expect(await marks()).toEqual({ [a]: true, [b]: true, [c]: true });
  });

  it("a moved scope rewrites the team and enrollment paths under it, nothing else", async () => {
    const { base, inTenant } = world();
    const moved = newPublicId("team");
    const stays = newPublicId("team");
    await onTeamChanged({
      ...base,
      dedupeKey: "t1",
      kind: "created",
      revision: 1,
      team: snapshot(moved, { scopePath: "acad.north.u10" }) as never,
    });
    await onTeamChanged({
      ...base,
      dedupeKey: "t2",
      kind: "created",
      revision: 1,
      team: snapshot(stays, { scopePath: "acad.south.u12" }) as never,
    });
    const scope = (over: Record<string, unknown>) => ({
      ...base,
      scopeId: newPublicId("scope"),
      kind: "moved" as const,
      type: "branch",
      path: "acad.east",
      oldPath: "acad.north",
      ...over,
    });
    await onScopeChanged(scope({ kind: "renamed" })); // not a move: untouched
    await onScopeChanged(scope({ oldPath: null })); // no old path: untouched
    const path = async (id: string) =>
      (
        await inTenant((em) =>
          em.findOneOrFail(DevTeamRow, { id: id as never }, { filters: { scope: false } }),
        )
      ).scopePath;
    expect(await path(moved)).toBe("acad.north.u10");
    await onScopeChanged(scope({}));
    expect(await path(moved)).toBe("acad.east.u10");
    expect(await path(stays)).toBe("acad.south.u12");
  });
});
