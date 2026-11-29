import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { dayFromNow, opsWorld, weekdayOf, type OpsWorld } from "../../../__tests__/test-world";
import { weeklySlots } from "../actions/site-data";

/*
 * The website's internal reads of scheduling (plan sites-builder §6, review F1 / F6): weekdays,
 * wall-clock times, instants and a yes/no only — never a title, venue, notes or coach; training
 * series only (never private sessions); trials still to come; the caller's grants decide.
 */

const SENTINEL = "ZZSENTINELzz";
const RSVP = { required: false, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };

let A: OpsWorld;
let B: OpsWorld;
let trial = "";
let training = "";

async function create(
  w: OpsWorld,
  over: {
    kind: "training" | "trial" | "private_session";
    teamId?: string;
    weekly?: boolean;
    days?: number;
  },
) {
  const r = await scheduling.createSessions(
    {
      idempotencyKey: idem(),
      teamId: over.teamId ?? w.u10.id,
      kind: over.kind,
      title: `${over.kind} ${SENTINEL}`,
      notes: `Bring kit ${SENTINEL}`,
      startLocal: `${dayFromNow(over.days ?? 3)}T17:00`,
      durationMinutes: 90,
      resourceIds: [w.resources.pitch1],
      coachStaffIds: [w.staff.head],
      recurrence: over.weekly
        ? {
            frequency: "weekly",
            interval: 1,
            weekdays: [weekdayOf(over.days ?? 3)],
            until: null,
            count: null,
          }
        : null,
      skipBreaks: false,
      rsvp: RSVP,
      acknowledgeWarnings: true,
    },
    { authData: w.owner },
  );
  return r.eventIds[0]!;
}

beforeAll(async () => {
  A = await opsWorld("ssa");
  B = await opsWorld("ssb");
  await create(A, { kind: "training", weekly: true });
  await create(A, { kind: "private_session", weekly: true, days: 4 });
  training = await create(A, { kind: "training", days: 5 });
  trial = await create(A, { kind: "trial", days: 6 });
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: trial, bookable: true, capacity: 10 },
    { authData: A.owner },
  );
});

describe("scheduling site reads", () => {
  it("weekly slots of training series only: weekday and times, nothing written", async () => {
    const { teams } = await scheduling.siteWeeklySlots({
      tenantId: A.tenantId,
      teamRefs: [A.u10.id],
    });
    expect(teams).toHaveLength(1);
    const day = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(weekdayOf(3));
    expect(teams[0]!.slots).toEqual([{ weekday: day, start: "17:00", end: "18:30" }]);
    expect(Object.keys(teams[0]!).sort()).toEqual(["slots", "teamRef", "timeZone"]);
    expect(JSON.stringify(teams)).not.toContain(SENTINEL);
  });

  it("trials: only kind trial, still to come; instants and a yes/no", async () => {
    const { trials } = await scheduling.siteTrials({
      tenantId: A.tenantId,
      refs: [trial, training],
    });
    expect(trials.map((t) => t.ref)).toEqual([trial]);
    expect(Object.keys(trials[0]!).sort()).toEqual(["bookable", "endsAt", "ref", "startsAt"]);
    expect(trials[0]!.bookable).toBe(true);
    expect(JSON.stringify(trials)).not.toContain(SENTINEL);
  });

  it("a trial with fewer places than the floor never says whether it is full (review L6)", async () => {
    const small = await create(A, { kind: "trial", days: 7 });
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id: small, bookable: true, capacity: 4 },
      { authData: A.owner },
    );
    const { trials } = await scheduling.siteTrials({ tenantId: A.tenantId, refs: [small] });
    expect(trials).toHaveLength(1);
    expect(trials[0]!.bookable).toBe(false);
  });

  it("another academy's tenant gets nothing for A's refs", async () => {
    expect((await scheduling.siteTrials({ tenantId: B.tenantId, refs: [trial] })).trials).toEqual(
      [],
    );
    expect(
      (await scheduling.siteWeeklySlots({ tenantId: B.tenantId, teamRefs: [A.u10.id] })).teams[0]!
        .slots,
    ).toEqual([]);
  });

  it("choices: a trial on a team the caller can't read is refused", async () => {
    const u12Coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.u12.path)] });
    expect(
      (await scheduling.siteChoicesAllowed({ refs: [trial] }, { authData: A.owner })).allowed,
    ).toEqual([trial]);
    expect(
      (await scheduling.siteChoicesAllowed({ refs: [trial] }, { authData: u12Coach })).allowed,
    ).toEqual([]);
    expect(
      (await scheduling.siteChoicesAllowed({ refs: [trial] }, { authData: B.owner })).allowed,
    ).toEqual([]);
  });
});

describe("weeklySlots", () => {
  const s = (rrule: string, startLocal = "2026-11-01T16:30", durationMinutes = 60) => ({
    rrule,
    startLocal,
    durationMinutes,
  });
  it("reads plain weekly rules that still run", () => {
    expect(weeklySlots(s("FREQ=WEEKLY;BYDAY=SU,TU"), "2026-11-12")).toEqual([
      { weekday: 0, start: "16:30", end: "17:30" },
      { weekday: 2, start: "16:30", end: "17:30" },
    ]);
    expect(weeklySlots(s("FREQ=WEEKLY"), "2026-11-12")).toEqual([
      { weekday: 0, start: "16:30", end: "17:30" },
    ]);
  });
  it("reads a counted series while it can still run, and drops it after", () => {
    // Starts Sun 1 Nov, Sun + Tue, 4 sessions: two weeks, so it can run until Sat 14 Nov at most.
    const counted = s("FREQ=WEEKLY;BYDAY=SU,TU;COUNT=4");
    expect(weeklySlots(counted, "2026-11-12")).toHaveLength(2);
    expect(weeklySlots(counted, "2026-11-14")).toHaveLength(2);
    expect(weeklySlots(counted, "2026-11-15")).toEqual([]);
    // Every other week: the second week of sessions is two weeks on.
    expect(weeklySlots(s("FREQ=WEEKLY;INTERVAL=2;COUNT=2"), "2026-11-20")).toHaveLength(1);
    expect(weeklySlots(s("FREQ=WEEKLY;INTERVAL=2;COUNT=2"), "2026-11-22")).toEqual([]);
  });
  it("ignores ended, daily and malformed rules", () => {
    expect(weeklySlots(s("FREQ=WEEKLY;BYDAY=MO;UNTIL=20261001T235900Z"), "2026-11-12")).toEqual([]);
    expect(weeklySlots(s("FREQ=WEEKLY;COUNT=0"), "2026-11-12")).toEqual([]);
    expect(weeklySlots(s("FREQ=WEEKLY;COUNT=x"), "2026-11-12")).toEqual([]);
    expect(weeklySlots(s("FREQ=DAILY"), "2026-11-12")).toEqual([]);
    expect(weeklySlots(s("FREQ=WEEKLY", "bad"), "2026-11-12")).toEqual([]);
  });
});
