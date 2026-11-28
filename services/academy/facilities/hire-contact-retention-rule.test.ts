import { describe, expect, it } from "vitest";

import {
  bookingContactDue,
  contactCutoff,
  HIRE_CONTACT_RETENTION_MONTHS,
  quoteClockStart,
  quoteContactDue,
  runIsDry,
  seriesContactDue,
} from "./hire-contact-retention-rule";

/*
 * The pure rules of the hirer-contact retention (V7, ACA-749; CTO decision 26 Nov 2026): 24 months from the end of the
 * hire, the first run of the job is a dry run, and nothing clears before a dry run is recorded.
 */

const NOW = new Date("2026-11-28T03:20:00Z");
const monthsAgo = (m: number, days = 0) => {
  const d = new Date(NOW.getTime());
  d.setUTCMonth(d.getUTCMonth() - m);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
};

describe("contactCutoff", () => {
  it("is 24 calendar months before now", () => {
    expect(HIRE_CONTACT_RETENTION_MONTHS).toBe(24);
    expect(contactCutoff(NOW).toISOString()).toBe("2024-11-28T03:20:00.000Z");
  });

  it("lands on the last day of a shorter month, never spills into the next", () => {
    expect(contactCutoff(new Date("2026-03-31T00:00:00Z"), 1).toISOString()).toBe(
      "2026-02-28T00:00:00.000Z",
    );
    expect(contactCutoff(new Date("2026-02-28T12:00:00Z"), 24).toISOString()).toBe(
      "2024-02-28T12:00:00.000Z",
    );
  });
});

describe("quote clock", () => {
  const closed = (status: string, closedMonths: number, endsMonths: number | null = null) => ({
    status,
    updatedAt: monthsAgo(closedMonths),
    validUntil: monthsAgo(closedMonths - 1),
    endsAt: endsMonths === null ? null : monthsAgo(endsMonths),
  });

  it("clears a closed quote 24 months after it closed, not a day sooner", () => {
    for (const s of ["accepted", "declined", "expired", "replaced"]) {
      expect(quoteContactDue(closed(s, 25), NOW), s).toBe(true);
      expect(quoteContactDue(closed(s, 23), NOW), s).toBe(false);
    }
  });

  it("waits for the end of the hire a quote names (from hire end)", () => {
    // accepted 30 months ago for a hire that ended only 20 months ago: not yet
    expect(quoteContactDue(closed("accepted", 30, 20), NOW)).toBe(false);
    // the same hire ended 25 months ago: due
    expect(quoteContactDue(closed("accepted", 30, 25), NOW)).toBe(true);
  });

  it("an expired quote settled late counts from the end of its validity", () => {
    const q = {
      status: "expired",
      updatedAt: monthsAgo(1),
      validUntil: monthsAgo(25),
      endsAt: null,
    };
    expect(quoteClockStart(q)?.getTime()).toBe(q.validUntil.getTime());
    expect(quoteContactDue(q, NOW)).toBe(true);
  });

  it("an open quote counts from the end of its validity; one still valid never runs out", () => {
    for (const status of ["draft", "sent", "viewed"]) {
      const abandoned = {
        status,
        updatedAt: monthsAgo(30),
        validUntil: monthsAgo(25),
        endsAt: null,
      };
      const valid = {
        status,
        updatedAt: monthsAgo(40),
        validUntil: new Date(NOW.getTime() + 86_400_000),
        endsAt: null,
      };
      expect(quoteContactDue(abandoned, NOW), status).toBe(true);
      expect(quoteContactDue(valid, NOW), status).toBe(false);
    }
  });

  it("an unknown status is never cleared", () => {
    expect(
      quoteClockStart({
        status: "other",
        updatedAt: monthsAgo(60),
        validUntil: monthsAgo(60),
        endsAt: null,
      }),
    ).toBeNull();
  });
});

describe("bookings and series", () => {
  it("an external booking is due 24 months after the hire ended", () => {
    expect(bookingContactDue(monthsAgo(24, 1), NOW)).toBe(true);
    expect(bookingContactDue(monthsAgo(23), NOW)).toBe(false);
  });

  it("a series is due once nothing of it ended in the last 24 months", () => {
    expect(seriesContactDue(monthsAgo(36), monthsAgo(25), NOW)).toBe(true);
    expect(seriesContactDue(monthsAgo(36), monthsAgo(10), NOW)).toBe(false);
    expect(seriesContactDue(monthsAgo(36), null, NOW)).toBe(true);
    expect(seriesContactDue(monthsAgo(6), null, NOW)).toBe(false);
  });
});

describe("dry run first", () => {
  it("the first run is dry; later runs clear; a dry run can be asked for at any time", () => {
    expect(runIsDry(undefined, false)).toBe(true);
    expect(runIsDry(undefined, true)).toBe(false);
    expect(runIsDry(true, true)).toBe(true);
  });

  it("nothing clears before a dry run is recorded, even when asked", () => {
    expect(runIsDry(false, false)).toBe(true);
    expect(runIsDry(false, true)).toBe(false);
  });
});
