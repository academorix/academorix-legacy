import { describe, expect, it } from "vitest";

import {
  SUSPENDED_REGISTER_AHEAD_MS,
  SUSPENDED_REGISTER_BACK_MS,
  SUSPENDED_REGISTER_READS_FLAG,
  suspendedRegisterRange,
  suspendedRegisterReader,
  suspendedRegisterReadsOn,
  suspendedRegisterSessionOpen,
} from "../suspended-register-reads-rule";

/*
 * ACA-3482: while an academy is suspended, the register's reads (the session, the coach's sessions,
 * the team's names) answer only behind `safety.suspendedRegisterReads`, and the session list only
 * inside the register window. Flag off, unreadable or a catalogue default: refused as before.
 */

const DAY = 24 * 3_600_000;
const NOW = Date.parse("2026-12-03T10:00:00.000Z");

describe("suspendedRegisterReadsOn", () => {
  it("is the platform flag safety.suspendedRegisterReads", () => {
    expect(SUSPENDED_REGISTER_READS_FLAG).toBe("safety.suspendedRegisterReads");
  });

  it("lets the read through only for an ON from config's store", () => {
    expect(suspendedRegisterReadsOn({ on: true, source: "store" })).toBe(true);
  });

  it("fails closed: off, a catalogue default, no source or no answer refuse", () => {
    expect(suspendedRegisterReadsOn({ on: false, source: "store" })).toBe(false);
    expect(suspendedRegisterReadsOn({ on: true, source: "defaults" })).toBe(false);
    expect(suspendedRegisterReadsOn({ on: true })).toBe(false);
    expect(suspendedRegisterReadsOn(null)).toBe(false);
  });
});

describe("suspendedRegisterRange", () => {
  it("reaches 7 days back (a register is due for 7 days) and one day ahead", () => {
    expect(SUSPENDED_REGISTER_BACK_MS).toBe(7 * DAY);
    expect(SUSPENDED_REGISTER_AHEAD_MS).toBe(DAY);
  });

  it("clamps the coach's Today request (28 days back, 8 ahead) to the register window", () => {
    expect(suspendedRegisterRange({ from: NOW - 28 * DAY, to: NOW + 8 * DAY }, NOW)).toEqual({
      from: NOW - 7 * DAY,
      to: NOW + DAY,
    });
  });

  it("keeps a range already inside the window as asked", () => {
    const today = { from: NOW - 10 * 3_600_000, to: NOW + 14 * 3_600_000 };
    expect(suspendedRegisterRange(today, NOW)).toEqual(today);
  });

  it("answers nothing for a range wholly outside the window (next month, last month)", () => {
    expect(suspendedRegisterRange({ from: NOW + 2 * DAY, to: NOW + 30 * DAY }, NOW)).toBeNull();
    expect(suspendedRegisterRange({ from: NOW - 40 * DAY, to: NOW - 8 * DAY }, NOW)).toBeNull();
  });

  it("answers nothing when the range only touches an edge of the window", () => {
    expect(suspendedRegisterRange({ from: NOW + DAY, to: NOW + 3 * DAY }, NOW)).toBeNull();
  });
});

// ACA-3967: GET /events/:id keeps to the register window, and only the coach's register reads.
describe("suspendedRegisterSessionOpen", () => {
  const session = (startH: number, hours = 1.5) => ({
    startsAt: NOW + startH * 3_600_000,
    endsAt: NOW + (startH + hours) * 3_600_000,
  });

  it("opens today's session, one later today and one tomorrow morning", () => {
    expect(suspendedRegisterSessionOpen(session(-2), NOW)).toBe(true);
    expect(suspendedRegisterSessionOpen(session(6), NOW)).toBe(true);
    expect(suspendedRegisterSessionOpen(session(20), NOW)).toBe(true);
  });

  it("opens a register still due: a session that ended up to 7 days ago", () => {
    expect(suspendedRegisterSessionOpen(session(-6 * 24), NOW)).toBe(true);
    expect(suspendedRegisterSessionOpen(session(-7 * 24 + 1), NOW)).toBe(true);
  });

  it("keeps any other session closed: next week, next month, last month", () => {
    expect(suspendedRegisterSessionOpen(session(2 * 24), NOW)).toBe(false);
    expect(suspendedRegisterSessionOpen(session(30 * 24), NOW)).toBe(false);
    expect(suspendedRegisterSessionOpen(session(-30 * 24), NOW)).toBe(false);
  });

  it("keeps closed a session that only touches an edge of the window", () => {
    expect(
      suspendedRegisterSessionOpen({ startsAt: NOW + DAY, endsAt: NOW + DAY + 3_600_000 }, NOW),
    ).toBe(false);
    expect(
      suspendedRegisterSessionOpen(
        { startsAt: NOW - 7 * DAY - 3_600_000, endsAt: NOW - 7 * DAY },
        NOW,
      ),
    ).toBe(false);
  });

  it("fails closed on an unreadable time", () => {
    expect(suspendedRegisterSessionOpen({ startsAt: Number.NaN, endsAt: NOW }, NOW)).toBe(false);
    expect(suspendedRegisterSessionOpen({ startsAt: NOW, endsAt: Number.NaN }, NOW)).toBe(false);
  });

  it("agrees with the session list: a session it opens overlaps the clamped range", () => {
    const listed = suspendedRegisterRange({ from: NOW - 28 * DAY, to: NOW + 8 * DAY }, NOW)!;
    for (const h of [-7 * 24 + 1, -24, 0, 20]) {
      const s = session(h);
      const overlaps = s.startsAt < listed.to && s.endsAt > listed.from;
      expect(suspendedRegisterSessionOpen(s, NOW)).toBe(overlaps);
    }
  });
});

describe("suspendedRegisterReader", () => {
  it("lets the coach's register read through (staff reach)", () => {
    expect(suspendedRegisterReader({ staff: true })).toBe(true);
  });

  it("refuses a family or athlete view while suspended (nothing from the schedule)", () => {
    expect(suspendedRegisterReader({ staff: false })).toBe(false);
  });
});
