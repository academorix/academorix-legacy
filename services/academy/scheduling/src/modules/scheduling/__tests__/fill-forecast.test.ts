import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { dayFromNow, opsWorld, weekdayOf, type OpsWorld } from "../../../__tests__/test-world";

/*
 * Session fill forecast (fill-forecast.ts, spec 058 E.43): a weekly bookable series whose past
 * occurrences were booked 1, 2, 3 forecasts its next occurrence from that trend, capped at the
 * seat limit; families and other tenants see nothing.
 */

let w: OpsWorld;
let ids: string[] = [];

beforeAll(async () => {
  w = await opsWorld("fill");
  const r = await scheduling.createSessions(
    {
      idempotencyKey: idem(),
      teamId: w.u10.id,
      kind: "training",
      title: "Fill clinic",
      startLocal: `${dayFromNow(2)}T07:00`,
      durationMinutes: 60,
      resourceIds: [w.resources.pitch2],
      coachStaffIds: [w.staff.head],
      recurrence: {
        frequency: "weekly",
        interval: 1,
        weekdays: [weekdayOf(2)],
        until: null,
        count: 4,
      },
      skipBreaks: false,
      rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
      acknowledgeWarnings: true,
    },
    { authData: w.owner },
  );
  ids = r.eventIds;
  for (const id of ids)
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id, bookable: true, capacity: 4 },
      { authData: w.owner },
    );
  // Occurrences 1–3 get 1, 2, 3 bookings while still upcoming …
  for (const [i, id] of ids.slice(0, 3).entries())
    for (const athleteId of w.u10.athletes.slice(0, i + 1))
      await scheduling.bookSession(
        { idempotencyKey: idem(), id, athleteId },
        { authData: w.owner },
      );
  // … then move them into the past (four weeks back keeps their order).
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `UPDATE events SET starts_at = starts_at - interval '28 days', ends_at = ends_at - interval '28 days'
        WHERE id = ANY(?::uuid[])`,
      [
        `{${ids
          .slice(0, 3)
          .map((id) => fromPublicId("event", id))
          .join(",")}}`,
      ],
    ),
  );
});

describe("session fill forecast", () => {
  it("forecasts the next occurrence from the series' trend, capped at capacity", async () => {
    const r = await scheduling.sessionFillForecast({ days: "30" }, { authData: w.owner });
    const next = r.sessions.find((s) => s.eventId === ids[3]);
    expect(next).toMatchObject({ capacity: 4, booked: 0, basedOn: 3, expectedBooked: 4 });
    expect(next!.likelyFull).toBe(true);
    expect(next!.fillPercent).toBe(100);
  });

  it("shows families nothing", async () => {
    const r = await scheduling.sessionFillForecast({}, { authData: w.guardian });
    expect(r.sessions).toEqual([]);
  });
});
