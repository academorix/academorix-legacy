import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { competition, scheduling } from "~encore/clients";

import { draftFor, world as compWorld } from "../competition/test-world";
import type { FixtureChangedV1 } from "../competition/events";
import { EventRow, PersonLinkRow, RosterRow, RsvpRow, TeamRow } from "./entities";
import { getOrm } from "./orm";
import {
  onAthleteRegistered,
  onEnrollmentChanged,
  onFixtureChanged,
  onGuardianLinked,
  onMedicalStatus,
  onStaffChanged,
  onTeamChanged,
} from "./subscriptions";
import { oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * scheduling ← tenancy (teams, staff) / people (guardian links, rosters) / medical / competition (handlers called directly: `encore test` doesn't
 * deliver Pub/Sub).
 */

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("swire");
});

const enrolled = (
  athleteId: string,
  kind: "started" | "ended",
  extra: Record<string, unknown> = {},
) => ({
  version: 1 as const,
  dedupeKey: `enrollment.${kind}:${athleteId}`,
  tenantId: w.tenantId,
  scopePath: "x",
  kind,
  enrollmentId: newPublicId("enrollment"),
  athleteId,
  teamId: w.u10.id,
  seasonId: newPublicId("season"),
  sportKey: "football",
  on: "2026-09-01",
  endReason: null,
  transferId: null,
  occurredAt: new Date().toISOString(),
  athlete: { firstName: "Nadia", lastName: "New", dateOfBirth: "2016-05-05" },
  jerseyNumber: 9,
  squadRole: "captain",
  ...extra,
});

describe("rosters from people.enrollment-changed", () => {
  it("a new placement joins the roster with jersey / position, gets pending RSVPs; ending it removes both", async () => {
    const session = await oneOff(w, 3, "17:00");
    const athleteId = newPublicId("athlete");
    await onEnrollmentChanged(enrolled(athleteId, "started"));
    await onEnrollmentChanged(enrolled(athleteId, "started")); // redelivery
    const t = { tenantID: w.tenantId };
    const row = await withTenant(await getOrm(), t, (em) =>
      em.findOne(RosterRow, { teamId: w.u10.id as never, athleteId: athleteId as never }),
    );
    expect(row).toMatchObject({ firstName: "Nadia", jerseyNumber: 9, position: "captain" });
    expect(
      await withTenant(await getOrm(), t, (em) =>
        em.count(RsvpRow, { eventId: session as never, athleteId: athleteId as never }),
      ),
    ).toBe(1);

    // Medical clearance expired → ineligible on the roster studio reads.
    await onMedicalStatus({
      version: 1,
      dedupeKey: "med-1",
      tenantId: w.tenantId,
      athleteId,
      status: "available",
      statusNote: null,
      clearance: "expired",
      clearanceExpiresOn: "2026-01-01",
      hasAlert: false,
      cause: "clearance",
      occurredAt: new Date().toISOString(),
    } as never);
    const info = (await scheduling.teamsInfo({ teamIds: [w.u10.id] }, { authData: w.owner }))
      .teams[0]!;
    expect(info.roster.find((r) => r.athleteId === athleteId)).toMatchObject({
      jerseyNumber: 9,
      position: "captain",
      eligibility: "ineligible",
    });
    expect(typeof info.level).toBe("string");

    await onEnrollmentChanged(enrolled(athleteId, "ended"));
    expect(
      await withTenant(await getOrm(), t, (em) =>
        em.count(RosterRow, { teamId: w.u10.id as never, athleteId: athleteId as never }),
      ),
    ).toBe(0);
    expect(
      await withTenant(await getOrm(), t, (em) =>
        em.count(RsvpRow, { eventId: session as never, athleteId: athleteId as never }),
      ),
    ).toBe(0);
  });

  it("an unknown team is retried (the team-changed snapshot will land first)", async () => {
    await expect(
      onEnrollmentChanged(
        enrolled(newPublicId("athlete"), "started", { teamId: newPublicId("team") }),
      ),
    ).rejects.toThrow(/not known yet/);
  });
});

describe("teams and person links from tenancy / people", () => {
  const t = () => ({ tenantID: w.tenantId });
  const base = () => ({
    version: 1 as const,
    tenantId: w.tenantId,
    occurredAt: new Date().toISOString(),
  });
  const team = async (id: string) =>
    withTenant(await getOrm(), t(), (em) =>
      em.findOne(TeamRow, { id: id as never }, { filters: { scope: false } }),
    );
  const links = async (userId: string) =>
    withTenant(await getOrm(), t(), (em) => em.find(PersonLinkRow, { userId: userId as never }));
  const snapshot = (teamId: string, over: Record<string, unknown> = {}) => ({
    teamId,
    scopeId: newPublicId("scope"),
    scopePath: w.u10.path,
    branch: { scopeId: newPublicId("scope"), path: w.u10.path, name: "Downtown" },
    name: "U13 Boys",
    sportKey: "football",
    ageGroup: "U13",
    level: "Development",
    capacity: 20,
    status: "active",
    season: null,
    ageRule: null,
    registrationWindow: null,
    plan: null,
    coaches: [
      { staffId: "stf_a", userId: null, name: "Assistant", title: "Assistant", role: "assistant" },
      { staffId: "stf_h", userId: null, name: "Head", title: "Head coach", role: "head_coach" },
    ],
    ...over,
  });

  it("team-changed upserts the team (head coach first), ignores a stale revision and an unknown version", async () => {
    const id = newPublicId("team");
    const msg = (revision: number, over: Record<string, unknown> = {}) => ({
      ...base(),
      dedupeKey: `team:${id}:${revision}`,
      kind: "updated" as const,
      revision,
      team: snapshot(id, over) as never,
    });
    await onTeamChanged(msg(2));
    await onTeamChanged(msg(2)); // redelivery
    expect(await team(id)).toMatchObject({
      name: "U13 Boys",
      ageGroup: "U13",
      level: "Development",
      branchName: "Downtown",
      coachStaffIds: ["stf_h", "stf_a"],
      structureRevision: 2,
    });
    expect((await team(id))?.coaches.map((c) => c.role)).toEqual(["head_coach", "assistant"]);

    await onTeamChanged(msg(1, { name: "stale" }));
    expect((await team(id))?.name).toBe("U13 Boys");
    await onTeamChanged(msg(3, { name: "U13 Girls", ageGroup: "" }));
    expect(await team(id)).toMatchObject({
      name: "U13 Girls",
      ageGroup: null,
      structureRevision: 3,
    });

    const other = newPublicId("team");
    await onTeamChanged({ ...msg(1), team: snapshot(other) as never, version: 2 as 1 });
    expect(await team(other)).toBeNull();
  });

  it("staff-changed links the login to the staff record and removes it when they leave", async () => {
    const userId = newPublicId("user");
    const staff = (kind: "saved" | "left", userId: string | null) => ({
      ...base(),
      dedupeKey: `staff:${kind}`,
      kind,
      revision: 1,
      staff: {
        staffId: "stf_link",
        userId,
        name: "Coach",
        title: "Coach",
        email: null,
        office: false,
        teamIds: [],
        status: kind === "saved" ? "active" : "left",
      },
    });
    await onStaffChanged(staff("saved", userId));
    await onStaffChanged(staff("saved", userId)); // redelivery
    expect(await links(userId)).toMatchObject([{ relation: "staff", targetId: "stf_link" }]);
    await onStaffChanged(staff("left", userId));
    expect(await links(userId)).toEqual([]);
    // a staff member without a login has nothing to link
    await expect(onStaffChanged(staff("saved", null))).resolves.toBeUndefined();
  });

  it("guardian-linked and athlete-registered keep the guardian ↔ child links", async () => {
    const guardian = newPublicId("user");
    const second = newPublicId("user");
    const child = newPublicId("athlete");
    await onAthleteRegistered({
      ...base(),
      dedupeKey: "reg-1",
      scopeId: newPublicId("scope"),
      scopePath: w.u10.path,
      athleteId: child,
      athlete: { firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" },
      guardians: [
        { userId: guardian, isPrimary: true },
        { userId: second, isPrimary: false },
      ],
      enrollment: null,
      membership: null,
      source: "create",
      sourceId: null,
      actorUserId: null,
    });
    expect(await links(guardian)).toMatchObject([{ relation: "guardian", targetId: child }]);
    expect(await links(second)).toHaveLength(1);

    const unlink = (kind: "linked" | "unlinked") => ({
      ...base(),
      dedupeKey: `g:${kind}`,
      athleteId: child,
      userId: second,
      kind,
      childCount: kind === "linked" ? 1 : 0,
    });
    await onGuardianLinked(unlink("unlinked"));
    expect(await links(second)).toEqual([]);
    expect(await links(guardian)).toHaveLength(1); // the other guardian keeps theirs
    await onGuardianLinked(unlink("linked"));
    await onGuardianLinked(unlink("linked"));
    expect(await links(second)).toHaveLength(1);
    // another tenant's link table never sees this tenant's rows
    const stranger = newPublicId("tenant");
    expect(
      await withTenant(await getOrm(), { tenantID: stranger }, (em) =>
        em.find(PersonLinkRow, { userId: guardian as never }),
      ),
    ).toEqual([]);
  });
});

describe("match events from competition.fixture-changed", () => {
  it("creates the team's match event keyed on the fixture, links it back, then moves and cancels it", async () => {
    const cw = await compWorld("fxw");
    const d = await competition.createCompetition(draftFor(cw, {}), { authData: cw.owner });
    const ours = d.rounds.flatMap((r) => r.fixtures).find((f) => f.team)!;
    const team = ours.team!;
    // scheduling knows the team (dev-seed feed; team-changed in production).
    await scheduling.syncTeam(
      { teamId: team.id, name: team.name, sportKey: "football" },
      { authData: cw.owner },
    );
    const base: FixtureChangedV1 = {
      version: 1,
      dedupeKey: `scheduled:${ours.id}:1`,
      tenantId: cw.tenantId,
      kind: "scheduled",
      fixtureId: ours.id,
      competitionId: d.competition.id,
      competitionName: d.competition.name,
      teamId: team.id,
      scopePath: "x",
      eventId: null,
      title: "vs Al Wasl Juniors · League",
      opponent: "Al Wasl Juniors",
      homeAway: "away",
      startsAt: ours.startsAt,
      endsAt: ours.endsAt,
      venue: "Al Wasl ground",
      status: "scheduled",
      result: null,
      occurredAt: new Date().toISOString(),
    };
    await onFixtureChanged(base);
    await onFixtureChanged(base); // redelivery: same event
    const t = { tenantID: cw.tenantId };
    const events = await withTenant(await getOrm(), t, (em) =>
      em.find(EventRow, { fixtureId: ours.id }, { filters: { scope: false } }),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "match",
      homeAway: "away",
      venue: "Al Wasl ground",
      title: base.title,
    });
    const linked = await competition.fixture({ id: ours.id }, { authData: cw.owner });
    expect(linked.eventId).toBe(events[0]!.id);

    const later = new Date(Date.parse(ours.startsAt) + 3_600_000).toISOString();
    const laterEnd = new Date(Date.parse(ours.endsAt) + 3_600_000).toISOString();
    await onFixtureChanged({
      ...base,
      kind: "moved",
      dedupeKey: "m",
      eventId: events[0]!.id,
      startsAt: later,
      endsAt: laterEnd,
    });
    await onFixtureChanged({
      ...base,
      kind: "cancelled",
      dedupeKey: "c",
      eventId: events[0]!.id,
      startsAt: later,
      endsAt: laterEnd,
      status: "cancelled",
    });
    const after = await withTenant(await getOrm(), t, (em) =>
      em.findOne(EventRow, { id: events[0]!.id }, { filters: { scope: false } }),
    );
    expect(after?.startsAt.toISOString()).toBe(later);
    expect(after?.status).toBe("cancelled");
  });
});

// Session events carry kind / status / venue / home-away / coaches (reports, finance, calendar-sync).
describe("session-changed payload", () => {
  it("a plain training session is created without fixture / home-away (publish path with the additive fields)", async () => {
    const id = await oneOff(w, 5, "18:00");
    const e = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOne(EventRow, { id: id as never }),
    );
    expect(e?.homeAway).toBeNull();
  });
});
