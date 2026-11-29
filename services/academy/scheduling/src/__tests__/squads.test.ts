import { newPublicId, withTenant } from "@academorix/db";
import { computeStandings, type CompetitionConfig, type Id } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { EventRow, RosterRow, TeamRow, type Roster } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { dayFromNow, oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * Squads against a real tenant (opsWorld): team capacity and the roster read model persist the
 * columns the entities map (role, capacity — migration 5), and sessions of every kind are created
 * through the service.
 */
describe("scheduling.squads", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("squads");
  });

  const inTenant = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
    withTenant(await getOrm(), w.owner, fn);

  const newMember = (athleteId: string, over: Partial<Roster> = {}) => ({
    teamId: w.u10.id,
    athleteId,
    tenantId: w.tenantId,
    firstName: "Test",
    lastName: "Athlete",
    dateOfBirth: "2012-01-01",
    enrollmentId: null,
    role: "member",
    position: null,
    jerseyNumber: null,
    eligibility: "eligible",
    updatedAt: new Date(),
    ...over,
  });

  describe("team capacity", () => {
    it("persists team capacity", async () => {
      await inTenant(async (em) => {
        const team = await em.findOneOrFail(TeamRow, { id: w.u10.id });
        team.capacity = { maxAthletes: 25, maxTrialists: 4, minAttendance: 10 };
        team.updatedAt = new Date();
        await em.flush();
      });
      const team = await inTenant((em) => em.findOneOrFail(TeamRow, { id: w.u10.id }));
      expect(team.capacity).toEqual({ maxAthletes: 25, maxTrialists: 4, minAttendance: 10 });
    });

    it("the other team is untouched", async () => {
      const team = await inTenant((em) => em.findOneOrFail(TeamRow, { id: w.u12.id }));
      expect(team.capacity ?? null).toBeNull();
    });
  });

  describe("roster operations", () => {
    it("adds a member with a jersey number and the default role", async () => {
      const athleteId = newPublicId("athlete");
      await inTenant(async (em) => {
        em.create(RosterRow, newMember(athleteId, { position: "MID", jerseyNumber: 10 }));
        await em.flush();
      });
      const found = await inTenant((em) => em.findOneOrFail(RosterRow, { athleteId }));
      expect(found.jerseyNumber).toBe(10);
      expect(found.role).toBe("member");
    });

    it("updates a member's role to captain", async () => {
      const athleteId = newPublicId("athlete");
      await inTenant(async (em) => {
        em.create(RosterRow, newMember(athleteId, { jerseyNumber: 7 }));
        await em.flush();
      });
      await inTenant(async (em) => {
        const member = await em.findOneOrFail(RosterRow, { athleteId });
        member.role = "captain";
        member.updatedAt = new Date();
        await em.flush();
      });
      const updated = await inTenant((em) => em.findOneOrFail(RosterRow, { athleteId }));
      expect(updated.role).toBe("captain");
    });

    it("removes a member from the roster", async () => {
      const athleteId = newPublicId("athlete");
      await inTenant(async (em) => {
        em.create(RosterRow, newMember(athleteId));
        await em.flush();
      });
      await inTenant(async (em) => {
        em.remove(await em.findOneOrFail(RosterRow, { athleteId }));
        await em.flush();
      });
      expect(await inTenant((em) => em.findOne(RosterRow, { athleteId }))).toBeNull();
    });
  });

  describe("sessions", () => {
    it("creates a private session", async () => {
      const r = await scheduling.createSessions(
        {
          idempotencyKey: idem(),
          teamId: w.u10.id,
          kind: "private_session",
          title: "Shooting practice",
          startLocal: `${dayFromNow(2)}T14:00`,
          durationMinutes: 60,
          resourceIds: [w.resources.pitch1],
          coachStaffIds: [w.staff.head],
          recurrence: null,
          skipBreaks: false,
          rsvp: {
            required: false,
            opensDaysBefore: 7,
            closesHoursBefore: 2,
            reminderHoursBefore: 24,
          },
          acknowledgeWarnings: true,
        },
        { authData: w.owner },
      );
      const found = await inTenant((em) => em.findOneOrFail(EventRow, { id: r.eventIds[0]! }));
      expect(found.kind).toBe("private_session");
      expect(found.title).toBe("Shooting practice");
    });

    it("creates a match fixture", async () => {
      const eventId = await oneOff(w, 4, "18:00", { kind: "match" });
      const found = await inTenant((em) => em.findOneOrFail(EventRow, { id: eventId }));
      expect(found.kind).toBe("match");
      expect(found.title).toBe("Friendly");
    });

    it("a match can be marked completed", async () => {
      const eventId = await oneOff(w, 5, "18:00", { kind: "match" });
      await inTenant(async (em) => {
        const match = await em.findOneOrFail(EventRow, { id: eventId });
        match.status = "completed";
        match.updatedAt = new Date();
        await em.flush();
      });
      const updated = await inTenant((em) => em.findOneOrFail(EventRow, { id: eventId }));
      expect(updated.status).toBe("completed");
    });
  });

  describe("standings", () => {
    it("computes standings from fixtures", () => {
      const a = newPublicId("competitionEntry") as Id<"competitionEntry">;
      const b = newPublicId("competitionEntry") as Id<"competitionEntry">;
      const c = newPublicId("competitionEntry") as Id<"competitionEntry">;
      const config: Pick<CompetitionConfig, "points" | "tieBreakers"> = {
        points: { win: 3, draw: 1, loss: 0 },
        tieBreakers: ["points", "score_difference", "score_for", "head_to_head"],
      };
      const fixture = (
        home: Id<"competitionEntry">,
        away: Id<"competitionEntry">,
        h: number,
        aw: number,
      ) => ({
        homeEntryId: home,
        awayEntryId: away,
        status: "completed",
        result: { kind: "score" as const, home: h, away: aw, decider: null },
        startsAt: new Date().toISOString(),
      });
      const table = computeStandings(
        [
          { id: a, name: "A" },
          { id: b, name: "B" },
          { id: c, name: "C" },
        ],
        [fixture(a, b, 3, 1), fixture(a, c, 2, 2)],
        config,
      );
      const top = table.find((r) => r.position === 1)!;
      expect(top.entryId).toBe(a);
      expect(top).toMatchObject({ played: 2, won: 1, drawn: 1, points: 4, for: 5, against: 3 });
    });
  });
});
