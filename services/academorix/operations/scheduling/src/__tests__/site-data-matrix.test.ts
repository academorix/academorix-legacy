import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "#lib/testing";
import { dayFromNow, opsWorld, weekdayOf, type OpsWorld } from "./test-world";

/*
 * Backend-control matrix (sites revamp, wave 15): the website's weekly timetable follows the
 * academy's real sessions. A training series that was cancelled for good must leave the public
 * timetable. Found live on the Ace demo site: cancelling "all" from the series' first session
 * cancelled every session but left the series' rule, and the weekly time stayed on the site
 * until the rule's natural end (services/academorix/operations/scheduling/src/modules/site/actions/site-data.action.ts, siteWeeklySlots).
 */

const RSVP = { required: false, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };

let W: OpsWorld;

async function weekly(days: number, count: number | null) {
  const r = await scheduling.createSessions(
    {
      idempotencyKey: idem(),
      teamId: W.u10.id,
      kind: "training",
      title: "Matrix series",
      startLocal: `${dayFromNow(days)}T18:30`,
      durationMinutes: 60,
      resourceIds: [W.resources.pitch1],
      coachStaffIds: [W.staff.head],
      recurrence: {
        frequency: "weekly",
        interval: 1,
        weekdays: [weekdayOf(days)],
        until: null,
        count,
      },
      skipBreaks: false,
      rsvp: RSVP,
      acknowledgeWarnings: true,
    },
    { authData: W.owner },
  );
  return r.eventIds;
}

const slotsOf = async () =>
  (await scheduling.siteWeeklySlots({ tenantId: W.tenantId, teamRefs: [W.u10.id] })).teams[0]!
    .slots;

beforeAll(async () => {
  W = await opsWorld("swm");
});

describe("the weekly timetable follows the series' sessions", () => {
  it("a series shows while it has a session to come", async () => {
    const ids = await weekly(2, 3);
    expect(ids.length).toBeGreaterThanOrEqual(1);
    expect(await slotsOf()).toEqual([
      {
        weekday: ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(weekdayOf(2)),
        start: "18:30",
        end: "19:30",
      },
    ]);
  });

  it("cancelling one session leaves the series on the timetable", async () => {
    const ids = await weekly(3, 4);
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: ids[0]!, scope: "this", reason: "Pitch closed" },
      { authData: W.owner },
    );
    expect((await slotsOf()).length).toBeGreaterThanOrEqual(1);
  });

  it("cancelling the whole series from its first session takes its weekly time off the timetable", async () => {
    // A team of its own would hide the earlier series; read the difference instead: a new series
    // adds a slot, cancelling all of it removes exactly that slot again.
    const before = await slotsOf();
    const ids = await weekly(4, 3);
    const during = await slotsOf();
    expect(during.length).toBe(before.length + 1);
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: ids[0]!, scope: "all", reason: "Season ended early" },
      { authData: W.owner },
    );
    expect(await slotsOf()).toEqual(before);
  });
});
