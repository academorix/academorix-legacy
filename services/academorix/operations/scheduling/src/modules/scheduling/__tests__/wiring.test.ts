import { newPublicId, withTenant } from "@academorix/db";
import { fixtureEventFields } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { competitions as competition, scheduling } from "~encore/clients";

import {
  draftFor,
  world as compWorld,
} from "../../../../../../coaching/competitions/src/__tests__/test-world";
import type { FixtureChangedV1 } from "../../../../../../coaching/competitions/src/infra/topics";
import { EventRow, RosterRow, RsvpRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  onEnrollmentChanged,
  onFixtureChanged,
  onMedicalStatus,
} from "../listeners/subscriptions.listener";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * scheduling ← people / medical / competition (handlers called directly: `encore test` doesn't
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

describe("match events from competition.fixture-changed", () => {
  it("creates the team's match event keyed on the fixture, links it back, then moves and cancels it", async () => {
    const cw = await compWorld("fxw");
    const d = await competition.createCompetition(draftFor(cw, {}), { authData: cw.owner });
    const ours = d.rounds.flatMap((r) => r.fixtures).find((f) => f.team)!;
    const team = ours.team!;
    // scheduling knows the team (dev-seed feed; team-changed in production), with a coach: a
    // match event is a session, and a session always has one (ACA-2202).
    const coach = newPublicId("staff");
    await scheduling.syncTeam(
      { teamId: team.id, name: team.name, sportKey: "football", coachStaffIds: [coach] },
      { authData: cw.owner },
    );
    // createCompetition publishes this same fixture (same dedupe key) on its own; whichever copy
    // lands first wins, so the test's copy carries the fields the competition service derives.
    const oursIsHome = ours.home.ours;
    const fields = fixtureEventFields({
      fixture: { ...ours, status: "scheduled", result: null } as never,
      competitionName: d.competition.name,
      oursIsHome,
      opponent: (oursIsHome ? ours.away?.name : ours.home.name) ?? null,
      eventWord: "Match",
    });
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
      title: fields.title,
      opponent: fields.opponent,
      homeAway: fields.homeAway,
      startsAt: ours.startsAt,
      endsAt: ours.endsAt,
      venue: fields.venue,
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
      coachStaffIds: [coach],
      homeAway: base.homeAway,
      venue: base.venue,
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

// ACA-2202: the fixture generator makes a session like every other path: never with no coach.
describe("a fixture for a team with no coach", () => {
  it("is refused with the coded no-coach error and writes nothing; once the team has a coach the redelivery lands", async () => {
    const cw = await compWorld("fxnocoach");
    const d = await competition.createCompetition(draftFor(cw, {}), { authData: cw.owner });
    const ours = d.rounds.flatMap((r) => r.fixtures).find((f) => f.team)!;
    const team = ours.team!;
    await scheduling.syncTeam(
      { teamId: team.id, name: team.name, sportKey: "football" },
      { authData: cw.owner },
    );
    const msg: FixtureChangedV1 = {
      version: 1,
      dedupeKey: `scheduled:${ours.id}:nocoach`,
      tenantId: cw.tenantId,
      kind: "scheduled",
      fixtureId: ours.id,
      competitionId: d.competition.id,
      competitionName: d.competition.name,
      teamId: team.id,
      scopePath: "x",
      eventId: null,
      title: "Match",
      opponent: null,
      homeAway: "home",
      startsAt: ours.startsAt,
      endsAt: ours.endsAt,
      venue: "",
      status: "scheduled",
      result: null,
      occurredAt: new Date().toISOString(),
    };
    const err = await onFixtureChanged(msg).then(
      () => null,
      (e: { code?: string; message?: string }) => e,
    );
    expect(err?.code).toBe("invalid_argument");
    expect(err?.message).toMatch(/Assign at least one coach to the session/);
    const t = { tenantID: cw.tenantId };
    const none = await withTenant(await getOrm(), t, (em) =>
      em.find(EventRow, { fixtureId: ours.id }, { filters: { scope: false } }),
    );
    expect(none).toEqual([]);

    // team-changed gives the team a coach; the retried delivery makes the match event.
    const coach = newPublicId("staff");
    await scheduling.syncTeam(
      { teamId: team.id, name: team.name, sportKey: "football", coachStaffIds: [coach] },
      { authData: cw.owner },
    );
    await onFixtureChanged(msg);
    const made = await withTenant(await getOrm(), t, (em) =>
      em.find(EventRow, { fixtureId: ours.id }, { filters: { scope: false } }),
    );
    expect(made).toHaveLength(1);
    expect(made[0]!.coachStaffIds).toEqual([coach]);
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
