import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { EventRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  leadHours,
  regularAttendees,
  reminderDue,
  reminderHoursOf,
  remindTenant,
} from "../actions/smart-reminder";
import { at, oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/* Spec 057 V.41: one automatic reminder, only to pending athletes who usually come. */

const HOUR = 3_600_000;
const day = (n: number) => new Date(Date.UTC(2026, 9, n, 16));

describe("regularAttendees", () => {
  const h = (athleteId: string, status: string, n: number) => ({
    athleteId,
    status,
    startsAt: day(n),
  });

  it("is 'going' on at least 2 of the last 3 invitations, newest first", () => {
    const history = [
      h("a", "confirmed", 1),
      h("a", "confirmed", 2),
      h("a", "declined", 3),
      h("b", "confirmed", 1),
      h("b", "pending", 2),
      h("b", "declined", 3),
      // c went often long ago, not lately.
      h("c", "confirmed", 1),
      h("c", "confirmed", 2),
      h("c", "pending", 3),
      h("c", "declined", 4),
      h("c", "pending", 5),
      h("d", "confirmed", 9),
    ];
    expect(regularAttendees(["a", "b", "c", "d", "e"], history)).toEqual(["a"]);
  });
});

describe("reminderDue", () => {
  const now = day(10);
  const e = (hoursAhead: number, over: Record<string, unknown> = {}) => ({
    status: "scheduled",
    startsAt: new Date(now.getTime() + hoursAhead * HOUR),
    lastChasedAt: null,
    autoRemindedAt: null,
    ...over,
  });

  it("is due inside the lead, once, never in the last hour or after a recent chase", () => {
    expect(reminderDue(e(20), 24, now)).toBe(true);
    expect(reminderDue(e(30), 24, now)).toBe(false);
    expect(reminderDue(e(0.5), 24, now)).toBe(false);
    expect(reminderDue(e(20), 0, now)).toBe(false);
    expect(reminderDue(e(20, { autoRemindedAt: now }), 24, now)).toBe(false);
    expect(reminderDue(e(20, { status: "cancelled" }), 24, now)).toBe(false);
    expect(reminderDue(e(20, { lastChasedAt: new Date(now.getTime() - 2 * HOUR) }), 24, now)).toBe(
      false,
    );
  });

  it("takes a series' own lead, else the academy's; a bad setting keeps 24", () => {
    expect(leadHours(null, 12)).toBe(12);
    expect(leadHours({ rsvp: { required: true, reminderHoursBefore: 48 } }, 12)).toBe(48);
    expect(leadHours({ rsvp: { required: true, reminderHoursBefore: null } }, 12)).toBe(0);
    expect(leadHours({ rsvp: { required: false, reminderHoursBefore: 24 } }, 12)).toBe(0);
    expect(reminderHoursOf(6)).toBe(6);
    expect(reminderHoursOf(-1)).toBe(24);
    expect(reminderHoursOf("12")).toBe(24);
  });
});

describe("remindTenant", () => {
  let w: OpsWorld;
  const sessions: string[] = [];

  beforeAll(async () => {
    w = await opsWorld("smartrsvp");
    // Three earlier sessions and the one being reminded, two days apart.
    for (const d of [2, 4, 6, 8]) sessions.push(await oneOff(w, d, "17:00"));
    const regular = w.u10.athletes[0]!;
    for (const id of sessions.slice(0, 2))
      await scheduling.respondRsvp(
        { idempotencyKey: idem(), id, athleteId: regular, status: "confirmed" },
        { authData: w.guardian },
      );
  });

  it("reminds the pending regular only, once", async () => {
    // "Now" is 20 h before the last session: the first three are in the past.
    const now = new Date(at(8, "17:00").getTime() - 20 * HOUR);
    expect(await remindTenant(w.tenantId, now)).toBe(1);
    const reminded = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOne(EventRow, { id: sessions[3] as never }, { filters: { scope: false } }),
    );
    expect(reminded?.autoRemindedAt?.toISOString()).toBe(now.toISOString());
    expect(await remindTenant(w.tenantId, new Date(now.getTime() + HOUR))).toBe(0);
  });
});
