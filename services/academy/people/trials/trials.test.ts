import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { TrialBookingRow, TrialSessionRow } from "../entities";
import { getOrm } from "../orm";
import { buildTestWorld, idem, letters, type TestWorld } from "../testing";

/*
 * Teams › Trials: schedule → invite → attended → offer → convert (a registration request on
 * the trial's team), the coach's view (own teams, no guardian contact, may judge but not invite
 * or convert), the ONE model shared with Enrollment › Leads (the same sessions and bookings,
 * the lead follows every step), and tenant isolation (tenant B sees nothing; RLS fail-closed;
 * the ORM guard).
 */

const HOUR = 3_600_000;

async function moveToPast(tenantId: string, slotId: string) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const s = await em.findOneOrFail(
      TrialSessionRow,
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
    expect(slotId).toMatch(/^evt_/); // a trial_sessions row — the one Leads books onto
    expect(candidateId).toMatch(/^tbk_/); // a trial_bookings row — the one a lead links to
    const board = await people.trialBoard({ authData: A.frontDesk });
    const slot = board.slots.find((s) => s.id === slotId)!;
    expect(slot).toMatchObject({
      teamId: A.teams.u10.id,
      invited: 1,
      capacity: 2,
      past: false,
      cancelled: false,
      origin: "board",
    });
    expect(board.can).toEqual({ invite: true, schedule: true });
    const c = board.candidates.find((x) => x.id === candidateId)!;
    expect(c.guardian?.email).toMatch(/@example\.com$/);
    expect(c.can).toEqual({ attend: false, decide: false, convert: false });
  });

  it("shares sessions and bookings with Enrollment › Leads, and the lead follows the board", async () => {
    // The invitation made a lead (walk-in) already on Trial booked, linked to the same booking.
    const board = await people.trialBoard({ authData: A.frontDesk });
    const c = board.candidates.find((x) => x.id === candidateId)!;
    expect(c.leadId).toMatch(/^led_/);
    const detail = await people.getLead({ id: c.leadId! }, { authData: A.frontDesk });
    expect(detail.lead).toMatchObject({
      stage: "trial_booked",
      source: "walk_in",
      trialBookingId: candidateId,
    });
    expect(detail.lead.trial).toMatchObject({ id: candidateId, eventId: slotId, status: "booked" });
    expect(detail.lead.consent.marketing).toBe(false);
    // Leads' session picker lists the board's session with its booking counted.
    const { sessions } = await people.trialSessions({ authData: A.frontDesk });
    expect(sessions.find((x) => x.id === slotId)).toMatchObject({ booked: 1, capacity: 2 });
  });

  it("a guardian's second invitation reuses the open lead; siblings keep their bookings, the same child is rebooked", async () => {
    const g = guardian();
    const x = child();
    const first = await people.inviteTrialCandidate(
      { idempotencyKey: idem(), slotId: otherTeamSlotId, child: x, guardian: g },
      { authData: A.frontDesk },
    );
    const sibling = await people.inviteTrialCandidate(
      {
        idempotencyKey: idem(),
        slotId: otherTeamSlotId,
        child: { ...child(), firstName: "Zayed" },
        guardian: g,
      },
      { authData: A.frontDesk },
    );
    expect(sibling.leadId).toBe(first.leadId);
    let board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.filter((c) => c.leadId === first.leadId)).toHaveLength(2);
    // The same child again, on another session of the team: the earlier booking is cancelled.
    const later = await people.createTrialSlot(
      {
        idempotencyKey: idem(),
        teamId: A.teams.u12.id,
        startsAt: new Date(Date.now() + 4 * 24 * HOUR).toISOString(),
        durationMinutes: 60,
        capacity: 4,
      },
      { authData: A.frontDesk },
    );
    const moved = await people.inviteTrialCandidate(
      { idempotencyKey: idem(), slotId: later.id, child: x, guardian: g },
      { authData: A.frontDesk },
    );
    expect(moved.leadId).toBe(first.leadId);
    board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === first.id)).toBeUndefined();
    expect(board.candidates.find((c) => c.id === sibling.id)).toBeDefined();
    const lead = await people.getLead({ id: first.leadId! }, { authData: A.frontDesk });
    expect(lead.lead.trialBookingId).toBe(moved.id);
  });

  it("a booking made from a lead shows on the board, without the child's details", async () => {
    const lead = await people.createLead(
      {
        idempotencyKey: idem(),
        source: "phone",
        contact: {
          firstName: "Mona",
          lastName: "Hadi",
          email: `mona.${letters()}@example.com`,
          phone: null,
        },
        child: { firstName: "Rami", dateOfBirth: "2016-02-01" },
        marketingConsent: false,
      },
      { authData: A.frontDesk },
    );
    const booked = await people.bookTrial(
      { idempotencyKey: idem(), id: lead.id, sessionId: otherTeamSlotId },
      { authData: A.frontDesk },
    );
    const board = await people.trialBoard({ authData: A.frontDesk });
    const c = board.candidates.find((x) => x.id === booked.trialBookingId)!;
    expect(c).toMatchObject({
      leadId: lead.id,
      status: "invited",
      child: { firstName: "Rami", lastName: "Hadi", dateOfBirth: "2016-02-01", gender: null },
    });
    expect(c.guardian).toMatchObject({ name: "Mona Hadi" });
    expect(c.can.convert).toBe(false); // no gender on file: finish via the registration link
    const coach = await people.trialBoard({ authData: A.coach });
    expect(coach.candidates.every((x) => x.guardian === null)).toBe(true);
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
    // The lead moved on with the board: Trial done, then Offer.
    const trialDone = await people.getLead({ id: attended.leadId! }, { authData: A.owner });
    expect(trialDone.lead.stage).toBe("trial_done");
    expect(trialDone.lead.trial?.status).toBe("attended");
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
    expect((await people.getLead({ id: offered.leadId! }, { authData: A.owner })).lead.stage).toBe(
      "offer",
    );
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

  it("isolation: tenant B sees none of A's trials and gets not_found on A's ids", async () => {
    const board = await people.trialBoard({ authData: B.owner });
    expect(board.slots.map((s) => s.id)).not.toContain(slotId);
    expect(board.candidates).toEqual([]);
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
    for (const t of ["trial_sessions", "trial_bookings"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute(`SELECT count(*)::int AS n FROM ${t}`);
      expect({ t, n: rows[0]?.n }).toEqual({ t, n: 0 });
    }
    await expect(orm.em.fork().find(TrialBookingRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
