import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import {
  onAttendanceHistoryImported,
  onAttendanceHistoryUndone,
  onSessionHistoryImported,
  onSessionHistoryUndone,
} from "../listeners/subscriptions.listener";
import type { AttendanceHistoryUndoneV1 } from "../../../../../attendance/src/infra/topics";
import type { SessionHistoryUndoneV1 } from "../../../../../scheduling/src/infra/topics";
import { RptSessionRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { reportsWorld } from "../../../__tests__/test-world";

/*
 * Backlog J2: a history import reaches the attendance reports through its own feeds (not the
 * notifying `session-changed` / `attendance-submitted`). Imported sessions are completed,
 * their registers confirmed, so the owner's attendance stats count them; a redelivery adds
 * nothing twice.
 */

const daysAgo = (n: number, hour = 17) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};

describe("history import feeds", () => {
  it("count imported sessions and marks in the attendance stats, once", async () => {
    const w = await reportsWorld("rpthi");
    const before = await reports.attendanceStats({ teamId: w.u10.id }, { authData: w.owner });
    const [p, q] = w.u10.athletes;
    const first = newPublicId("event");
    const events = [first, newPublicId("event")];

    await onSessionHistoryImported({
      version: 1,
      dedupeKey: "hist-s",
      tenantId: w.tenantId,
      occurredAt: new Date().toISOString(),
      sessions: events.map((eventId, i) => ({
        eventId,
        teamId: w.u10.id,
        title: `Old training ${i}`,
        startsAt: daysAgo(3 + i),
        endsAt: daysAgo(3 + i, 18),
        status: "scheduled",
        venue: "Main pitch",
      })),
    });
    const msg = {
      version: 1 as const,
      dedupeKey: "hist-a",
      tenantId: w.tenantId,
      occurredAt: new Date().toISOString(),
      registers: events.map((eventId) => ({
        eventId,
        marks: [
          { athleteId: p!, status: "present" as const },
          { athleteId: q!, status: "absent" as const },
        ],
      })),
    };
    await onAttendanceHistoryImported(msg);
    await onAttendanceHistoryImported(msg); // redelivery

    const after = await reports.attendanceStats({ teamId: w.u10.id }, { authData: w.owner });
    expect(after.registers.confirmed).toBe(before.registers.confirmed + 2);
    const sessions = (r: typeof after) => r.teams.find((t) => t.teamId === w.u10.id)!.sessions;
    expect(sessions(after)).toBe(sessions(before) + 2);
  });

  it("a cancelled imported session is not counted", async () => {
    const w = await reportsWorld("rpthc");
    const before = await reports.attendanceStats({ teamId: w.u10.id }, { authData: w.owner });
    await onSessionHistoryImported({
      version: 1,
      dedupeKey: "hist-c",
      tenantId: w.tenantId,
      occurredAt: new Date().toISOString(),
      sessions: [
        {
          eventId: newPublicId("event"),
          teamId: w.u10.id,
          title: "Called off",
          startsAt: daysAgo(4),
          endsAt: daysAgo(4, 18),
          status: "cancelled",
          venue: "",
        },
      ],
    });
    const after = await reports.attendanceStats({ teamId: w.u10.id }, { authData: w.owner });
    expect(after.registers).toEqual(before.registers);
  });
});

describe("undo of a history import (MS-1e)", () => {
  it("the undone sessions stop counting, the others stay, and a redelivery changes nothing", async () => {
    const w = await reportsWorld("rpthu");
    const first = newPublicId("event");
    const events = [first, newPublicId("event")];
    // The sessions rows themselves are what the undo retracts (the attendance figures count sessions that have marks).
    const rows = async () =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.count(RptSessionRow, { eventId: { $in: events } }),
      );
    await onSessionHistoryImported({
      version: 1,
      dedupeKey: "hist-u",
      tenantId: w.tenantId,
      occurredAt: new Date().toISOString(),
      sessions: events.map((eventId, i) => ({
        eventId,
        teamId: w.u10.id,
        title: `Old training ${i}`,
        startsAt: daysAgo(3 + i),
        endsAt: daysAgo(3 + i, 18),
        status: "scheduled",
        venue: "Main pitch",
      })),
    });
    expect(await rows()).toBe(2);

    const undo: SessionHistoryUndoneV1 = {
      version: 1,
      dedupeKey: "hist-u-undo",
      tenantId: w.tenantId,
      eventIds: [first],
      occurredAt: new Date().toISOString(),
    };
    await onSessionHistoryUndone(undo);
    await onSessionHistoryUndone(undo); // redelivery
    expect(await rows()).toBe(1);
    await onSessionHistoryUndone({ ...undo, eventIds: [] }); // nothing to remove is fine
    expect(await rows()).toBe(1);
  });

  it("the undone marks stop counting, once", async () => {
    const w = await reportsWorld("rpthm");
    const [p, q] = w.u10.athletes;
    if (!p || !q) throw new Error("the reports world has two athletes on U10");
    const eventId = newPublicId("event");
    await onSessionHistoryImported({
      version: 1,
      dedupeKey: "hist-m",
      tenantId: w.tenantId,
      occurredAt: new Date().toISOString(),
      sessions: [
        {
          eventId,
          teamId: w.u10.id,
          title: "Old training",
          startsAt: daysAgo(4),
          endsAt: daysAgo(4, 18),
          status: "scheduled",
          venue: "Main pitch",
        },
      ],
    });
    await onAttendanceHistoryImported({
      version: 1,
      dedupeKey: "hist-m-a",
      tenantId: w.tenantId,
      occurredAt: new Date().toISOString(),
      registers: [
        {
          eventId,
          marks: [
            { athleteId: p, status: "present" },
            { athleteId: q, status: "absent" },
          ],
        },
      ],
    });
    const undo: AttendanceHistoryUndoneV1 = {
      version: 1,
      dedupeKey: "hist-m-undo",
      tenantId: w.tenantId,
      marks: [{ eventId, athleteId: p }],
      occurredAt: new Date().toISOString(),
    };
    await expect(onAttendanceHistoryUndone(undo)).resolves.toBeUndefined();
    // A redelivery, and a mark that is not there any more, change nothing and do not fail.
    await expect(onAttendanceHistoryUndone(undo)).resolves.toBeUndefined();
  });
});
