import { describe, expect, it } from "vitest";

import {
  bookingContactDue,
  clearedAuditChanges,
  contactCutoff,
  CLEARED_NAME,
  HIRE_CONTACT_RETENTION_MONTHS,
  isClearedHirer,
  quoteClockStart,
  quoteContactDue,
  runIsDry,
  seriesContactDue,
} from "../modules/venues/functions/hire-contact-retention-rule";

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
  /** A quote made `createdMonths` ago, open a week, naming a hire that ended `endsMonths` ago (or none). */
  const quote = (createdMonths: number, endsMonths: number | null = null) => {
    const createdAt = monthsAgo(createdMonths);
    return {
      createdAt,
      validUntil: new Date(createdAt.getTime() + 7 * 86_400_000),
      endsAt: endsMonths === null ? null : monthsAgo(endsMonths),
    };
  };

  it("a quote naming no hire counts from its created date (the CTO decision), not a day sooner", () => {
    const q = quote(25);
    expect(quoteClockStart(q).getTime()).toBe(q.createdAt.getTime());
    expect(quoteContactDue(q, NOW)).toBe(true);
    expect(quoteContactDue(quote(23), NOW)).toBe(false);
    expect(quoteContactDue(quote(24, null), monthsAgo(0, 1))).toBe(false);
  });

  it("a quote naming a hire counts from the hire's end (from hire end)", () => {
    // made 30 months ago for a hire that ended only 20 months ago: not yet
    const notOver = quote(30, 20);
    expect(quoteClockStart(notOver).getTime()).toBe(notOver.endsAt?.getTime());
    expect(quoteContactDue(notOver, NOW)).toBe(false);
    // the same kind of hire, ended 25 months ago: due
    expect(quoteContactDue(quote(30, 25), NOW)).toBe(true);
  });

  it("a quote still inside its validity is never cleared, however old its clock", () => {
    const stillOpen = {
      createdAt: monthsAgo(40),
      validUntil: new Date(NOW.getTime() + 86_400_000),
      endsAt: null,
    };
    expect(quoteContactDue(stillOpen, NOW)).toBe(false);
  });
});

describe("hirer removed", () => {
  it("a cleared row is told apart from a hirer's own name", () => {
    expect(isClearedHirer(CLEARED_NAME)).toBe(true);
    expect(isClearedHirer("Invented Hirer")).toBe(false);
    expect(isClearedHirer("")).toBe(false);
  });
});

describe("the audit line", () => {
  it("carries the three counts and nothing else", () => {
    expect(clearedAuditChanges({ quotes: 2, bookings: 1, series: 0 })).toEqual([
      { field: "quotesCleared", after: 2, class: "internal" },
      { field: "bookingsCleared", after: 1, class: "internal" },
      { field: "seriesCleared", after: 0, class: "internal" },
    ]);
  });

  it("is not written when nothing was cleared", () => {
    expect(clearedAuditChanges({ quotes: 0, bookings: 0, series: 0 })).toEqual([]);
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
