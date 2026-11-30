import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { TrialCandidateRow, TrialSlotRow } from "../../../database/entities/entities";
import { applyTrialSession } from "../../athletes/actions/internal.action";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * Teams › Trials: schedule → invite → attended → offer → convert (a registration request on
 * the trial's team), the coach's view (own teams, no guardian contact, may judge but not invite
 * or convert), and tenant isolation (tenant B sees nothing; RLS fail-closed; the ORM guard).
 */

const HOUR = 3_600_000;

async function moveToPast(tenantId: string, slotId: string) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const s = await em.findOneOrFail(
      TrialSlotRow,
      { id: slotId as never },
      { filters: { scope: false } },
    );
    s.startsAt = new Date(Date.now() - 2 * HOUR);
    s.endsAt = new Date(Date.now() - HOUR);
    await em.flush();
  });
}

const child = () => ({
  firstName: "Yusuf",
  lastName: `Rahman${letters()}`,
  dateOfBirth: "2017-04-12",
  gender: "male",
});
const guardian = () => ({
  firstName: "Aisha",
  lastName: "Rahman",
  email: `aisha.${letters()}@example.com`,
  phone: "+971 50 123 4567",
});

describe("trials board", () => {
  let A: TestWorld;
  let B: TestWorld;
  let slotId = "";
  let candidateId = "";
  let otherTeamSlotId = "";

  beforeAll(async () => {
    A = await buildTestWorld("ta");
    B = await buildTestWorld("tb");
    const s = await people.createTrialSlot(
      {
        idempotencyKey: idem(),
        teamId: A.teams.u10.id,
        startsAt: new Date(Date.now() + 2 * 24 * HOUR).toISOString(),
        durationMinutes: 60,
        capacity: 2,
      },
      { authData: A.frontDesk },
    );
    slotId = s.id;
    const c = await people.inviteTrialCandidate(
      { idempotencyKey: idem(), slotId, child: child(), guardian: guardian(), source: "Website" },
      { authData: A.frontDesk },
    );
    candidateId = c.id;
    const o = await people.createTrialSlot(
      {
        idempotencyKey: idem(),
        teamId: A.teams.u12.id,
        startsAt: new Date(Date.now() + 3 * 24 * HOUR).toISOString(),
        durationMinutes: 60,
        capacity: 4,
      },
      { authData: A.frontDesk },
    );
    otherTeamSlotId = o.id;
  });

  it("schedules a slot with public ids and counts its invitees", async () => {
    expect(slotId).toMatch(/^tsl_/);
    expect(candidateId).toMatch(/^tcd_/);
    const board = await people.trialBoard({ authData: A.frontDesk });
    const slot = board.slots.find((s) => s.id === slotId)!;
    expect(slot).toMatchObject({ teamId: A.teams.u10.id, invited: 1, capacity: 2, past: false });
    expect(board.can).toEqual({ invite: true, schedule: true });
    const c = board.candidates.find((x) => x.id === candidateId)!;
    expect(c.guardian?.email).toMatch(/@example\.com$/);
    expect(c.can).toEqual({ attend: false, decide: false, convert: false });
  });

  it("validates writes", async () => {
    await expect(
      people.createTrialSlot(
        {
          idempotencyKey: idem(),
          teamId: A.teams.u10.id,
          startsAt: new Date(Date.now() - HOUR).toISOString(),
          durationMinutes: 60,
          capacity: 4,
        },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      people.inviteTrialCandidate(
        {
          idempotencyKey: idem(),
          slotId,
          child: { ...child(), firstName: "" },
          guardian: guardian(),
        },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      people.recordTrialAttendance(
        { idempotencyKey: idem(), candidateId, attended: true },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses a full session", async () => {
    await people.inviteTrialCandidate(
      { idempotencyKey: idem(), slotId, child: child(), guardian: guardian() },
      { authData: A.frontDesk },
    );
    await expect(
      people.inviteTrialCandidate(
        { idempotencyKey: idem(), slotId, child: child(), guardian: guardian() },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a coach sees only his teams, without guardian contact, and cannot invite", async () => {
    const board = await people.trialBoard({ authData: A.coach });
    expect(board.slots.map((s) => s.id)).toContain(slotId);
    expect(board.slots.map((s) => s.id)).not.toContain(otherTeamSlotId);
    expect(board.teams.map((t) => t.id)).toEqual([A.teams.u10.id]);
    expect(board.candidates.every((c) => c.guardian === null)).toBe(true);
    expect(board.can).toEqual({ invite: false, schedule: false });
    await expect(
      people.inviteTrialCandidate(
        { idempotencyKey: idem(), slotId, child: child(), guardian: guardian() },
        { authData: A.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      people.inviteTrialCandidate(
        { idempotencyKey: idem(), slotId: otherTeamSlotId, child: child(), guardian: guardian() },
        { authData: A.coach },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("attend → offer (coach) → convert (desk) files one registration on the trial's team", async () => {
    await moveToPast(A.tenantId, slotId);
    const attended = await people.recordTrialAttendance(
      { idempotencyKey: idem(), candidateId, attended: true },
      { authData: A.coach },
    );
    expect(attended).toMatchObject({ status: "attended", guardian: null });
    expect(attended.can).toMatchObject({ decide: true, convert: false });
    await expect(
      people.decideTrialCandidate(
        { idempotencyKey: idem(), candidateId, decision: "decline" },
        { authData: A.coach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const offered = await people.decideTrialCandidate(
      { idempotencyKey: idem(), candidateId, decision: "offer", note: "Composed on the ball" },
      { authData: A.coach },
    );
    expect(offered).toMatchObject({ decision: "offer", note: "Composed on the ball" });
    await expect(
      people.convertTrialCandidate({ idempotencyKey: idem(), candidateId }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const converted = await people.convertTrialCandidate(
      { idempotencyKey: idem(), candidateId },
      { authData: A.frontDesk },
    );
    expect(converted.registrationId).toMatch(/^rgn_/);
    expect(converted.can).toEqual({ attend: false, decide: false, convert: false });
    const again = await people.convertTrialCandidate(
      { idempotencyKey: idem(), candidateId },
      { authData: A.frontDesk },
    );
    expect(again.registrationId).toBe(converted.registrationId);
    const reg = await people.getRegistration(
      { id: converted.registrationId! },
      { authData: A.owner },
    );
    expect(reg.registration).toMatchObject({
      preferredTeamId: A.teams.u10.id,
      status: "submitted",
    });
  });

  it("shows enrollment's lead-linked bookings, the same rows the lead carries", async () => {
    const lead = await people.createLead(
      {
        idempotencyKey: idem(),
        source: "walk_in",
        contact: { firstName: "Laila", lastName: `Hamdan${letters(3)}`, phone: "+971 50 000 0001" },
        child: { firstName: "Omar", dateOfBirth: "2017-01-01" },
        marketingConsent: false,
      } as never,
      { authData: A.frontDesk },
    );
    const sessionId = newPublicId("event");
    await applyTrialSession(A.tenantId, {
      id: sessionId,
      scopeId: A.teams.u10.scopeId,
      scopePath: A.teams.u10.scopePath,
      teamId: A.teams.u10.id,
      title: "Trial · U10",
      sportKey: "football",
      branchName: "Downtown",
      venue: "Pitch 2",
      startsAt: new Date(Date.now() + 2 * 24 * HOUR).toISOString(),
      endsAt: new Date(Date.now() + 2 * 24 * HOUR + HOUR).toISOString(),
      capacity: 8,
      status: "scheduled",
    });
    const booked = await people.bookTrial(
      { idempotencyKey: idem(), id: lead.id, sessionId },
      { authData: A.frontDesk },
    );
    const board = await people.trialBoard({ authData: A.frontDesk });
    const row = board.leadBookings.find((b) => b.id === booked.trial!.id)!;
    expect(row).toMatchObject({
      leadId: lead.id,
      status: "booked",
      childName: booked.trial!.childName,
    });
    expect(row.session).toMatchObject({ id: sessionId, teamName: "U10 Boys" });
    // Tenant B never sees A's lead bookings.
    const other = await people.trialBoard({ authData: B.owner });
    expect(other.leadBookings.map((b) => b.id)).not.toContain(booked.trial!.id);
  });

  it("isolation: tenant B sees none of A's trials and gets not_found on A's ids", async () => {
    const board = await people.trialBoard({ authData: B.owner });
    expect(board.slots.map((s) => s.id)).not.toContain(slotId);
    expect(board.candidates).toEqual([]);
    expect(board.leadBookings).toEqual([]);
    await expect(
      people.inviteTrialCandidate(
        { idempotencyKey: idem(), slotId: otherTeamSlotId, child: child(), guardian: guardian() },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    for (const call of [
      () =>
        people.recordTrialAttendance(
          { idempotencyKey: idem(), candidateId, attended: false },
          { authData: B.owner },
        ),
      () =>
        people.decideTrialCandidate(
          { idempotencyKey: idem(), candidateId, decision: "waitlist" },
          { authData: B.owner },
        ),
      () =>
        people.convertTrialCandidate(
          { idempotencyKey: idem(), candidateId },
          { authData: B.owner },
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
  });

  it("RLS fail-closed: without withTenant the trial tables read zero rows", async () => {
    const orm = await getOrm();
    for (const t of ["trial_slots", "trial_candidates"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute(`SELECT count(*)::int AS n FROM ${t}`);
      expect({ t, n: rows[0]?.n }).toEqual({ t, n: 0 });
    }
    await expect(orm.em.fork().find(TrialCandidateRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
