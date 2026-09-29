import { describe, expect, it } from "vitest";

import type { Id } from "@academorix/domain";
import { isApiError } from "../errors";
import { trialStage } from "../trials";
import { createFixtureClient } from "./client";

/*
 * Regions, rosters, trials, private sessions, registers and memberships: reads scoped like the
 * rest of the console (a coach sees his teams, no contact details, no payments), writes gated
 * and audited.
 */

const NOW = new Date("2026-09-23T13:00:00Z");
const failure = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? `${e.code}: ${e.message}` : String(e)),
  );
let n = 0;
const key = () => `cp${++n}`;

async function world() {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  const as = async (email: string) => {
    await c.signIn({ email });
    return c;
  };
  return { c, as };
}
const OWNER = "reem@elite.academy";
const DESK = "hessa@elite.academy";
const COACH = "daniel@elite.academy";

describe("regions", () => {
  it("turns the level on, creates a region, moves a branch in, refuses to archive it until empty", async () => {
    const { as } = await world();
    const c = await as(OWNER);
    const before = await c.adminRegions();
    expect(before.levelEnabled).toBe(false);
    expect(before.unassigned.map((b) => b.name)).toContain("Downtown Sports Park");
    expect(
      await failure(
        c.saveRegion({ idempotencyKey: key(), name: "UAE", parentId: "scp_org_sport" }),
      ),
    ).toMatch(/^failed_precondition: Turn on the Region level/);
    await c.setScopeLevels({
      idempotencyKey: key(),
      config: { enabled: ["academy", "organization", "region", "branch", "team"] },
      dryRun: false,
    });
    const region = await c.saveRegion({
      idempotencyKey: key(),
      name: "UAE",
      parentId: "scp_org_sport",
    });
    expect(region.type).toBe("region");
    const moved = await c.moveBranchToRegion({
      idempotencyKey: key(),
      branchId: "scp_downtown",
      regionId: region.id,
    });
    const row = moved.regions.find((r) => r.node.id === region.id)!;
    expect(row.branchCount).toBe(1);
    expect(row.currencies).toEqual(["AED"]);
    expect(row.branches[0]!.teamCount).toBeGreaterThan(0);
    // Teams under the branch follow the path.
    expect(c.world.teams.find((t) => t.id === "tea_u10")!.scopePath).toContain(".uae.");
    expect(await failure(c.archiveRegion({ idempotencyKey: key(), regionId: region.id }))).toBe(
      "failed_precondition: Move its branch out first",
    );
    await c.moveBranchToRegion({ idempotencyKey: key(), branchId: "scp_downtown", regionId: null });
    const archived = await c.archiveRegion({ idempotencyKey: key(), regionId: region.id });
    expect(archived.status).toBe("archived");
    const actions = (await c.auditLog({ action: "scope.saved" })).items.map((e) => e.target.id);
    expect(actions).toContain(region.id);
  });

  it("front desk reads; only owners and admins write; a coach can't open it", async () => {
    const { as } = await world();
    const desk = await as(DESK);
    expect((await desk.adminRegions()).canManage).toBe(false);
    expect(
      await failure(desk.saveRegion({ idempotencyKey: key(), name: "X", parentId: "scp_elite" })),
    ).toMatch(/^permission_denied/);
    const coach = await as(COACH);
    expect(await failure(coach.adminRegions())).toMatch(/^permission_denied/);
  });
});

describe("rosters", () => {
  it("a coach sees only his teams, with clearance status and no write access", async () => {
    const { as } = await world();
    const coach = await as(COACH);
    const board = await coach.adminRosters();
    expect(board.teams.map((t) => t.teamId).sort()).toEqual(["tea_tennis", "tea_u10", "tea_u12g"]);
    expect(board.can.manage).toBe(false);
    const u10 = board.teams.find((t) => t.teamId === "tea_u10")!;
    expect(
      u10.players.every((p) =>
        ["cleared", "clearance_expired", "clearance_unknown"].includes(p.eligibility),
      ),
    ).toBe(true);
    expect(u10.positions).toEqual(["GK", "DEF", "MID", "FWD"]);
    expect(u10.staff[0]!.role).toBe("head_coach");
    expect(JSON.stringify(board)).not.toMatch(/asthma/i); // never medical details
    expect(
      await failure(
        coach.removeFromRoster({
          idempotencyKey: key(),
          enrollmentId: u10.players[0]!.enrollmentId,
          reason: "left",
        }),
      ),
    ).toMatch(/^permission_denied/);
  });

  it("front desk adds, renumbers (unique) and removes a player — audited", async () => {
    const { as } = await world();
    const desk = await as(DESK);
    const board = await desk.adminRosters();
    const u12 = board.teams.find((t) => t.teamId === "tea_u12g")!;
    const taken = u12.players.find((p) => p.jerseyNumber !== null)!;
    const other = u12.players.find((p) => p.enrollmentId !== taken.enrollmentId)!;
    expect(
      await failure(
        desk.updateRosterEntry({
          idempotencyKey: key(),
          enrollmentId: other.enrollmentId,
          jerseyNumber: taken.jerseyNumber,
          position: "GK",
          squadRole: "player",
        }),
      ),
    ).toMatch(/^failed_precondition: #\d+ is already taken/);
    const after = await desk.updateRosterEntry({
      idempotencyKey: key(),
      enrollmentId: other.enrollmentId,
      jerseyNumber: 77,
      position: "GK",
      squadRole: "captain",
    });
    expect(after.players.find((p) => p.enrollmentId === other.enrollmentId)).toMatchObject({
      jerseyNumber: 77,
      position: "GK",
      squadRole: "captain",
    });
    const removed = await desk.removeFromRoster({
      idempotencyKey: key(),
      enrollmentId: other.enrollmentId,
      reason: "left",
      note: "Moved abroad",
    });
    expect(removed.players.some((p) => p.enrollmentId === other.enrollmentId)).toBe(false);
    const added = await desk.addToRoster({
      idempotencyKey: key(),
      teamId: "tea_u12g",
      athleteId: other.athleteId,
      jerseyNumber: 21,
    });
    expect(added.players.find((p) => p.athleteId === other.athleteId)?.jerseyNumber).toBe(21);
    const owner = await as(OWNER);
    const logged = (await owner.auditLog({ limit: 100 })).items.map((e) => e.action);
    expect(logged).toEqual(
      expect.arrayContaining(["enrollment.updated", "enrollment.ended", "enrollment.created"]),
    );
  });
});

describe("trials", () => {
  it("front desk invites, the coach attends and decides (no contact details), desk converts to a registration", async () => {
    const { as } = await world();
    const desk = await as(DESK);
    const board = await desk.trialBoard();
    expect(board.can.invite).toBe(true);
    const upcoming = board.slots.find((s) => !s.past && s.teamId === "tea_u12g")!;
    const invited = await desk.inviteTrialCandidate({
      idempotencyKey: key(),
      slotId: upcoming.id,
      child: {
        firstName: "Hala",
        lastName: "Mansour",
        dateOfBirth: "2015-05-02",
        gender: "female",
      },
      guardian: { firstName: "Rami", lastName: "Mansour", email: "rami@example.com", phone: null },
    });
    expect(trialStage(invited)).toBe("invited");
    expect(
      await failure(
        desk.recordTrialAttendance({
          idempotencyKey: key(),
          candidateId: invited.id,
          attended: true,
        }),
      ),
    ).toMatch(/^failed_precondition: Attendance can be recorded once the session starts/);

    const coach = await as(COACH);
    const coachBoard = await coach.trialBoard();
    expect(coachBoard.can.invite).toBe(false);
    expect(coachBoard.candidates.every((x) => x.guardian === null)).toBe(true);
    expect(new Set(coachBoard.slots.map((s) => s.teamId))).toEqual(
      new Set(["tea_u10", "tea_u12g", "tea_tennis"]),
    );
    const past = coachBoard.candidates.find(
      (x) => x.teamId === "tea_u12g" && x.status === "attended" && x.decision === null,
    )!;
    expect(
      await failure(
        coach.decideTrialCandidate({
          idempotencyKey: key(),
          candidateId: past.id,
          decision: "decline",
        }),
      ),
    ).toBe("invalid_argument: Give the family a reason");
    const offered = await coach.decideTrialCandidate({
      idempotencyKey: key(),
      candidateId: past.id,
      decision: "offer",
    });
    expect(offered.can.convert).toBe(false);
    expect(
      await failure(coach.convertTrialCandidate({ idempotencyKey: key(), candidateId: past.id })),
    ).toMatch(/^permission_denied/);

    const desk2 = await as(DESK);
    const k = key();
    const converted = await desk2.convertTrialCandidate({
      idempotencyKey: k,
      candidateId: past.id,
    });
    expect(converted.registrationId).toMatch(/^rgn_/);
    expect(
      (await desk2.convertTrialCandidate({ idempotencyKey: key(), candidateId: past.id }))
        .registrationId,
    ).toBe(converted.registrationId);
    const reg = await desk2.adminRegistration(converted.registrationId!);
    expect(reg.registration.preferredTeamId).toBe("tea_u12g");
  });

  it("a coach can't see another coach's trials", async () => {
    const { as } = await world();
    const coach = await as(COACH);
    const swim = (await (await as(OWNER)).trialBoard()).slots.find((s) => s.teamId === "tea_swim")!;
    await as(COACH);
    expect(
      await failure(
        coach.inviteTrialCandidate({
          idempotencyKey: key(),
          slotId: swim.id,
          child: { firstName: "A", lastName: "B", dateOfBirth: "2015-01-01", gender: "male" },
          guardian: { firstName: "C", lastName: "D", email: "c@d.com", phone: null },
        }),
      ),
    ).toMatch(/^permission_denied/);
  });
});

describe("private sessions", () => {
  it("books inside availability, invoices the payer (never charges), cancels and voids", async () => {
    const { as } = await world();
    const desk = await as(DESK);
    const board = await desk.privateSessions();
    expect(board.can.book).toBe(true);
    const seededPaid = board.bookings.filter((b) => b.payment?.invoices.length);
    expect(seededPaid.length).toBeGreaterThan(0);
    const daniel = board.coaches.find((x) => x.staffId === "stf_daniel")!;
    expect(daniel.availability.map((w) => w.weekday)).toEqual([1, 3, 6]);
    // Monday 28 Sep 2026, 15:00 Dubai = 11:00Z.
    const outside = await failure(
      desk.createPrivateBooking({
        idempotencyKey: key(),
        staffId: "stf_daniel",
        athleteIds: ["ath_adam" as Id<"athlete">],
        startsAt: "2026-09-28T16:30:00.000Z",
        durationMinutes: 60,
      }),
    );
    expect(outside).toBe("failed_precondition: Daniel Costa isn't available then");
    const b = await desk.createPrivateBooking({
      idempotencyKey: key(),
      staffId: "stf_daniel",
      athleteIds: ["ath_adam" as Id<"athlete">],
      startsAt: "2026-10-05T12:00:00.000Z",
      durationMinutes: 60,
      note: "Finishing",
    });
    expect(b.kind).toBe("one_to_one");
    expect(b.price).toEqual({ amountMinor: 25_000, currency: "AED" });
    expect(b.payment?.status).toBe("unpaid");
    expect(b.payment?.invoices[0]?.invoiceNumber).toBeTruthy();
    const cancelled = await desk.cancelPrivateBooking({
      idempotencyKey: key(),
      bookingId: b.id,
      reason: "Coach ill",
    });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.payment?.status).toBe("void");
  });

  it("a coach sees his own bookings without payment and can't book", async () => {
    const { as } = await world();
    const coach = await as(COACH);
    const board = await coach.privateSessions();
    expect(board.coaches.map((x) => x.staffId)).toEqual(["stf_daniel"]);
    expect(
      board.bookings.every((b) => b.coach.staffId === "stf_daniel" && b.payment === null),
    ).toBe(true);
    expect(board.can).toEqual({ book: false, seePayments: false });
    expect(
      await failure(
        coach.createPrivateBooking({
          idempotencyKey: key(),
          staffId: "stf_daniel",
          athleteIds: ["ath_adam" as Id<"athlete">],
          startsAt: "2026-10-05T12:00:00.000Z",
          durationMinutes: 60,
        }),
      ),
    ).toMatch(/^permission_denied/);
  });
});

describe("registers", () => {
  it("lists registers by status, a coach only his teams", async () => {
    const { as } = await world();
    const owner = await as(OWNER);
    const all = await owner.attendanceRegisters({ from: "2026-08-25", to: "2026-09-23" });
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all.map((r) => r.status)).has("confirmed")).toBe(true);
    const late = await owner.attendanceRegisters({
      from: "2026-08-25",
      to: "2026-09-23",
      status: "late",
    });
    expect(late.every((r) => r.status === "late" && r.dueAt < NOW.toISOString())).toBe(true);
    const coach = await as(COACH);
    const mine = await coach.attendanceRegisters({ from: "2026-08-25", to: "2026-09-23" });
    expect(new Set(mine.map((r) => r.session.team.id)).has("tea_swim")).toBe(false);
    expect(await failure(coach.attendanceRegisters({ from: "2026-01-01", to: "2026-09-23" }))).toBe(
      "invalid_argument: Pick at most three months",
    );
  });
});

describe("memberships", () => {
  it("pauses, resumes, schedules a plan change and cancels — audited; coaches refused", async () => {
    const { as } = await world();
    const desk = await as(DESK);
    const board = await desk.adminMemberships();
    expect(board.rows.length).toBeGreaterThan(30);
    const active = board.rows.find((r) => r.membership.status === "active")!;
    expect(
      await failure(
        desk.adminUpdateMembership({
          idempotencyKey: key(),
          membershipId: active.membership.id,
          change: { kind: "pause", reason: " " },
        }),
      ),
    ).toBe("invalid_argument: Give a reason");
    const paused = await desk.adminUpdateMembership({
      idempotencyKey: key(),
      membershipId: active.membership.id,
      change: { kind: "pause", reason: "Injury break" },
    });
    expect(paused.membership.status).toBe("paused");
    expect(paused.can).toMatchObject({ pause: false, resume: true });
    const resumed = await desk.adminUpdateMembership({
      idempotencyKey: key(),
      membershipId: active.membership.id,
      change: { kind: "resume" },
    });
    expect(resumed.membership.status).toBe("active");
    const football = board.plans.find((p) => p.teamId === null)!;
    const tennis = board.plans.find((p) => p.teamId === "tea_tennis")!;
    const target = board.rows.find(
      (r) => r.plan.id !== football.id && r.membership.status === "active",
    )!;
    const changed = await desk.adminUpdateMembership({
      idempotencyKey: key(),
      membershipId: target.membership.id,
      change: { kind: "change_plan", planId: football.id },
    });
    expect(changed.pendingPlan?.id).toBe(football.id);
    const wrongTeam = board.rows.find((r) => r.teamName === "U10 Boys")!;
    expect(
      await failure(
        desk.adminUpdateMembership({
          idempotencyKey: key(),
          membershipId: wrongTeam.membership.id,
          change: { kind: "change_plan", planId: tennis.id },
        }),
      ),
    ).toMatch(/is for another team/);
    const cancelled = await desk.adminUpdateMembership({
      idempotencyKey: key(),
      membershipId: target.membership.id,
      change: { kind: "cancel", atPeriodEnd: true, reason: "Moving away" },
    });
    expect(cancelled.membership.cancelAtPeriodEnd).toBe(true);
    expect(cancelled.renewalOn).toBe(cancelled.membership.currentPeriodEnd);
    const owner = await as(OWNER);
    const actions = (await owner.auditLog({ limit: 100 })).items.map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "membership.paused",
        "membership.resumed",
        "membership.plan_changed",
        "membership.cancelled",
      ]),
    );
    const coach = await as(COACH);
    expect(await failure(coach.adminMemberships())).toMatch(/^permission_denied/);
  });
});
