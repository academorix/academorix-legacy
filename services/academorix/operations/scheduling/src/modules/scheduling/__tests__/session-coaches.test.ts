import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { scheduling } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import type { TeamChangedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { EventRow, SeriesRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onTeamChanged } from "../listeners/subscriptions.listener";
import {
  dayFromNow,
  opsWorld,
  setSessionTimes,
  soonSession,
  weekdayOf,
  type OpsWorld,
} from "../../../__tests__/test-world";

/*
 * ACA-2202 (threat model F-06): on duty for a child's medical card means ASSIGNED to the
 * session. So a session always has a coach, a cover coach can be added late (audited), and a
 * change to a team's coaches reaches its future sessions.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const MIN = 60_000;
let w: OpsWorld;

const coachesOf = async (eventId: string) =>
  (await scheduling.sessionsInfo({ eventIds: [eventId] }, { authData: w.owner })).sessions[0]!
    .coachStaffIds;

/** A session of U10 that started 10 minutes ago and runs 50 more. */
async function startedSession(coachStaffIds?: string[]) {
  const id = await soonSession(w, 20, coachStaffIds ? { coachStaffIds } : {});
  await setSessionTimes(w, id, new Date(Date.now() - 10 * MIN), new Date(Date.now() + 50 * MIN));
  return id;
}

beforeAll(async () => {
  w = await opsWorld("sescoach");
});

describe("a session always has a coach", () => {
  const draft = (coachStaffIds: string[]) => ({
    idempotencyKey: idem(),
    teamId: w.u10.id,
    kind: "training" as const,
    title: "No coach",
    startLocal: `${dayFromNow(9)}T06:00`,
    durationMinutes: 60,
    resourceIds: [],
    coachStaffIds,
    recurrence: null,
    skipBreaks: false,
    rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
    acknowledgeWarnings: true,
  });

  it("a new session with no coach is refused", async () => {
    expect(await code(scheduling.createSessions(draft([]), { authData: w.owner }))).toBe(
      "invalid_argument",
    );
  });

  it("a session's coaches can't be emptied by a move", async () => {
    const r = await scheduling.createSessions(draft([w.staff.head]), { authData: w.owner });
    const id = r.eventIds[0]!;
    const info = (await scheduling.sessionsInfo({ eventIds: [id] }, { authData: w.owner }))
      .sessions[0]!;
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: id,
            start: info.event.startsAt,
            end: info.event.endsAt,
            coachStaffIds: [],
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(await coachesOf(id)).toEqual([w.staff.head]);
  });
});

describe("late assignment: a cover coach added to a session that has started", () => {
  it("a branch manager adds a team coach after kick-off; the change is audited with ids only", async () => {
    const manager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.branch.path)],
      name: "Bea Branch",
    });
    const id = await startedSession();
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const r = await scheduling.assignSessionCoach(
        { idempotencyKey: idem(), eventId: id, staffId: w.staff.assistant },
        { authData: manager },
      );
      expect(r.added).toBe(true);
      expect(r.coachStaffIds).toContain(w.staff.assistant);
      expect(await coachesOf(id)).toContain(w.staff.assistant);
      const audits = spy.mock.calls
        .map(([m]) => m)
        .filter((m) => m.action === "session.coach_assigned");
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actor: { userId: manager.userID },
        target: { type: "session", id, eventId: id, athleteId: null },
        changes: [
          { field: "coachStaffId", after: w.staff.assistant },
          { field: "started", after: true },
        ],
      });
      // Asking again changes nothing and audits nothing.
      const again = await scheduling.assignSessionCoach(
        { idempotencyKey: idem(), eventId: id, staffId: w.staff.assistant },
        { authData: manager },
      );
      expect(again.added).toBe(false);
      expect(spy.mock.calls.filter(([m]) => m.action === "session.coach_assigned")).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("an admin adds a cover coach too; a coach without events.manage can't", async () => {
    const admin = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.rootPath)],
      name: "Adil Admin",
    });
    const id = await startedSession();
    expect(
      await code(
        scheduling.assignSessionCoach(
          { idempotencyKey: idem(), eventId: id, staffId: w.staff.assistant },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    const r = await scheduling.assignSessionCoach(
      { idempotencyKey: idem(), eventId: id, staffId: w.staff.head },
      { authData: admin },
    );
    expect(r.added).toBe(true);
  });

  it("a coach outside the team passes the vetting gate first", async () => {
    const id = await startedSession();
    const unvetted = newPublicId("staff");
    expect(
      await code(
        scheduling.assignSessionCoach(
          { idempotencyKey: idem(), eventId: id, staffId: unvetted },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await coachesOf(id)).not.toContain(unvetted);
  });

  it("closes with the medical window (30 minutes after the end) and never reopens a cancelled session", async () => {
    const ended = await soonSession(w, 20);
    await setSessionTimes(
      w,
      ended,
      new Date(Date.now() - 120 * MIN),
      new Date(Date.now() - 60 * MIN),
    );
    expect(
      await code(
        scheduling.assignSessionCoach(
          { idempotencyKey: idem(), eventId: ended, staffId: w.staff.assistant },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const cancelled = await soonSession(w, 300);
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: cancelled, reason: "Pitch closed" },
      { authData: w.owner },
    );
    expect(
      await code(
        scheduling.assignSessionCoach(
          { idempotencyKey: idem(), eventId: cancelled, staffId: w.staff.assistant },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("another academy's session is not found", async () => {
    const other = await opsWorld("sescoach2");
    const theirs = await soonSession(other, 20);
    expect(
      await code(
        scheduling.assignSessionCoach(
          { idempotencyKey: idem(), eventId: theirs, staffId: w.staff.assistant },
          { authData: w.owner },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("a change to a team's coaches reaches its future sessions, not past ones", () => {
  it("a coach who left comes off future sessions, a new coach goes on, history keeps its coaches", async () => {
    const t = await opsWorld("sescoach3");
    const ownerOf = { authData: t.owner };
    const future = (
      await scheduling.createSessions(
        {
          idempotencyKey: idem(),
          teamId: t.u10.id,
          kind: "training",
          title: "Next week",
          startLocal: `${dayFromNow(7)}T06:00`,
          durationMinutes: 60,
          resourceIds: [],
          coachStaffIds: [t.staff.head, t.staff.assistant],
          recurrence: null,
          skipBreaks: false,
          rsvp: {
            required: true,
            opensDaysBefore: 7,
            closesHoursBefore: 2,
            reminderHoursBefore: 24,
          },
          acknowledgeWarnings: true,
        },
        ownerOf,
      )
    ).eventIds[0]!;
    const past = await soonSession(t, 20, { coachStaffIds: [t.staff.head, t.staff.assistant] });
    await setSessionTimes(
      t,
      past,
      new Date(Date.now() - 26 * 60 * MIN),
      new Date(Date.now() - 25 * 60 * MIN),
    );
    const newcomer = newPublicId("staff");
    const msg: TeamChangedV1 = {
      version: 1,
      dedupeKey: `team:${t.u10.id}:1000`,
      tenantId: t.tenantId,
      kind: "updated",
      revision: 1000,
      occurredAt: new Date().toISOString(),
      team: {
        teamId: t.u10.id,
        scopeId: toPublicId("scope", fromPublicId("team", t.u10.id)),
        scopePath: t.u10.path,
        branch: { scopeId: t.branch.id, path: t.branch.path, name: "Downtown" },
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        level: "",
        capacity: 20,
        status: "active",
        season: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [
          {
            staffId: t.staff.head,
            userId: null,
            name: "Omar Head",
            title: "Head coach",
            role: "head_coach",
          },
          {
            staffId: newcomer,
            userId: null,
            name: "Nadia New",
            title: "Assistant",
            role: "assistant",
          },
        ],
      },
    };
    await onTeamChanged(msg);
    const read = async (id: string) =>
      (await scheduling.sessionsInfo({ eventIds: [id] }, ownerOf)).sessions[0]!.coachStaffIds;
    expect(await read(future)).toEqual([t.staff.head, newcomer]);
    expect(await read(past)).toEqual([t.staff.head, t.staff.assistant]);
    // Redelivery is a no-op.
    await onTeamChanged(msg);
    expect(await read(future)).toEqual([t.staff.head, newcomer]);
  });
});

// ACA-2202 (read-4 follow-up 3): every path that makes or changes a session keeps a coach, with
// the same coded refusal. A session saved before the rule (no coach) is the "legacy" case below.
describe("every path that makes or changes a session keeps a coach", () => {
  let t: OpsWorld;
  const NO_COACH = /Assign at least one coach to the session/;
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
      return "ok";
    } catch (e) {
      const x = e as { code?: string; message?: string };
      return `${x.code ?? "?"}: ${x.message ?? String(e)}`;
    }
  };
  const rsvp = {
    required: true,
    opensDaysBefore: 7,
    closesHoursBefore: 2,
    reminderHoursBefore: 24,
  };
  const series = (coachStaffIds: string[], days: number) => ({
    idempotencyKey: idem(),
    teamId: t.u10.id,
    kind: "training" as const,
    title: "Early mornings",
    startLocal: `${dayFromNow(days)}T05:00`,
    durationMinutes: 45,
    resourceIds: [],
    coachStaffIds,
    recurrence: {
      frequency: "weekly" as const,
      interval: 1,
      weekdays: [weekdayOf(days)],
      until: null,
      count: 3,
    },
    skipBreaks: false,
    rsvp,
    acknowledgeWarnings: true,
  });
  /** Empties the coaches of a series and its sessions, as rows saved before the rule were. */
  const makeLegacy = async (eventIds: string[], seriesId: string | null) =>
    withTenant(await getOrm(), t.owner, async (em) => {
      for (const e of await em.find(EventRow, { id: { $in: eventIds as never[] } }))
        e.coachStaffIds = [];
      if (seriesId) {
        const s = await em.findOneOrFail(SeriesRow, { id: seriesId as never });
        s.coachStaffIds = [];
      }
      await em.flush();
    });
  const info = async (id: string) =>
    (await scheduling.sessionsInfo({ eventIds: [id] }, { authData: t.owner })).sessions[0]!;

  beforeAll(async () => {
    t = await opsWorld("sescoach4");
  });

  it("a new series with no coach is refused, and none of its sessions is made", async () => {
    const r = await refusal(
      scheduling.createSessions(
        { ...series([], 2), title: "Coachless series" },
        { authData: t.owner },
      ),
    );
    expect(r).toMatch(/^invalid_argument/);
    expect(r).toMatch(NO_COACH);
    const made = await withTenant(await getOrm(), t.owner, (em) =>
      em.count(EventRow, { title: "Coachless series" }),
    );
    expect(made).toBe(0);
  });

  it("a series edit ('all') of a series saved with no coach is refused until it names one", async () => {
    const made = await scheduling.createSessions(series([t.staff.head], 3), { authData: t.owner });
    expect(made.eventIds).toHaveLength(3);
    await makeLegacy(made.eventIds, made.seriesId);
    const first = await info(made.eventIds[0]!);
    const shift = 30 * MIN;
    const move = (extra: { coachStaffIds?: string[] }) =>
      scheduling.moveSession(
        {
          idempotencyKey: idem(),
          eventId: first.event.id,
          start: new Date(Date.parse(first.event.startsAt) + shift).toISOString(),
          end: new Date(Date.parse(first.event.endsAt) + shift).toISOString(),
          scope: "all",
          acknowledgeWarnings: true,
          ...extra,
        },
        { authData: t.owner },
      );
    const r = await refusal(move({}));
    expect(r).toMatch(/^invalid_argument/);
    expect(r).toMatch(NO_COACH);
    // Nothing moved.
    expect((await info(first.event.id)).event.startsAt).toBe(first.event.startsAt);
    // Naming a coach moves the series, and every upcoming occurrence has the coach.
    const ok = await move({ coachStaffIds: [t.staff.head] });
    expect(ok.appliedScope).toBe("all");
    for (const id of made.eventIds) expect((await info(id)).coachStaffIds).toEqual([t.staff.head]);
  });

  it("a series edit ('following') that empties the coaches is refused", async () => {
    const made = await scheduling.createSessions(series([t.staff.assistant], 4), {
      authData: t.owner,
    });
    const second = await info(made.eventIds[1]!);
    const r = await refusal(
      scheduling.moveSession(
        {
          idempotencyKey: idem(),
          eventId: second.event.id,
          start: second.event.startsAt,
          end: second.event.endsAt,
          scope: "following",
          coachStaffIds: [],
          acknowledgeWarnings: true,
        },
        { authData: t.owner },
      ),
    );
    expect(r).toMatch(/^invalid_argument/);
    for (const id of made.eventIds)
      expect((await info(id)).coachStaffIds).toEqual([t.staff.assistant]);
  });

  it("a one-off session saved with no coach is not moved until it names one; it can still be cancelled", async () => {
    const draft = {
      idempotencyKey: idem(),
      teamId: t.u10.id,
      kind: "training" as const,
      title: "Legacy one-off",
      startLocal: `${dayFromNow(11)}T05:00`,
      durationMinutes: 45,
      resourceIds: [],
      coachStaffIds: [t.staff.head],
      recurrence: null,
      skipBreaks: false,
      rsvp,
      acknowledgeWarnings: true,
    };
    const [id] = (await scheduling.createSessions(draft, { authData: t.owner })).eventIds;
    await makeLegacy([id!], null);
    const s = await info(id!);
    const later = (iso: string) => new Date(Date.parse(iso) + 60 * MIN).toISOString();
    const r = await refusal(
      scheduling.moveSession(
        {
          idempotencyKey: idem(),
          eventId: id!,
          start: later(s.event.startsAt),
          end: later(s.event.endsAt),
          acknowledgeWarnings: true,
        },
        { authData: t.owner },
      ),
    );
    expect(r).toMatch(/^invalid_argument/);
    expect(r).toMatch(NO_COACH);
    await scheduling.moveSession(
      {
        idempotencyKey: idem(),
        eventId: id!,
        start: later(s.event.startsAt),
        end: later(s.event.endsAt),
        coachStaffIds: [t.staff.head],
        acknowledgeWarnings: true,
      },
      { authData: t.owner },
    );
    expect((await info(id!)).coachStaffIds).toEqual([t.staff.head]);

    // A cancel never needs a coach.
    const [other] = (
      await scheduling.createSessions(
        { ...draft, idempotencyKey: idem(), startLocal: `${dayFromNow(12)}T05:00` },
        { authData: t.owner },
      )
    ).eventIds;
    await makeLegacy([other!], null);
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: other!, scope: "this", reason: "Pitch closed" },
      { authData: t.owner },
    );
    expect((await info(other!)).event.status).toBe("cancelled");
  });

  it("the demo writer refuses a past session with no coach (and writes none of the batch)", async () => {
    const startsAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const one = (coachStaffIds: string[], title: string) => ({
      teamId: t.u10.id,
      kind: "training",
      title,
      startsAt,
      durationMinutes: 60,
      coachStaffIds,
      venue: "Downtown Sports Park",
      notes: null,
    });
    const r = await refusal(
      scheduling.seedDemoPastSessions({
        tenantId: t.tenantId,
        sessions: [one([t.staff.head], "Demo with coach"), one([], "Demo without coach")],
      }),
    );
    expect(r).toMatch(/^invalid_argument/);
    expect(r).toMatch(NO_COACH);
    const written = await withTenant(await getOrm(), t.owner, (em) =>
      em.count(EventRow, { title: { $in: ["Demo with coach", "Demo without coach"] } }),
    );
    expect(written).toBe(0);
    const ok = await scheduling.seedDemoPastSessions({
      tenantId: t.tenantId,
      sessions: [one([t.staff.head], "Demo with coach")],
    });
    expect(ok.created).toBe(1);
  });
});
