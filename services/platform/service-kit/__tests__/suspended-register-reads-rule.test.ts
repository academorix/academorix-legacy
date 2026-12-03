import { describe, expect, it } from "vitest";

import {
  SUSPENDED_REGISTER_AHEAD_MS,
  SUSPENDED_REGISTER_BACK_MS,
  SUSPENDED_REGISTER_READS_FLAG,
  suspendedRegisterRange,
  suspendedRegisterReadsOn,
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
