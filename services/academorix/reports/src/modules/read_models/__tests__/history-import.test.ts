import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import {
  onAttendanceHistoryImported,
  onSessionHistoryImported,
} from "../listeners/subscriptions.listener";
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
    const events = [newPublicId("event"), newPublicId("event")];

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
