import { describe, expect, it } from "vitest";

import {
  isOverdue,
  TRIAGE_HOURS_KEYS,
  TRIAGE_SLA_HOURS,
  triageDueAt,
  triageHoursFrom,
  triageHoursKey,
} from "./safeguarding";

describe("safeguarding triage hours", () => {
  it("the platform standard is today's table, one setting key per severity", () => {
    expect(TRIAGE_SLA_HOURS).toEqual({ immediate_risk: 1, high: 24, medium: 72, low: 168 });
    expect(TRIAGE_HOURS_KEYS).toEqual([
      "safeguarding.triage.hours.immediateRisk",
      "safeguarding.triage.hours.high",
      "safeguarding.triage.hours.medium",
      "safeguarding.triage.hours.low",
    ]);
  });

  it("with nothing set, the standard applies", () => {
    expect(triageHoursFrom(undefined, undefined)).toEqual(TRIAGE_SLA_HOURS);
    expect(triageHoursFrom({}, {})).toEqual(TRIAGE_SLA_HOURS);
  });

  it("an academy may tighten a time, never loosen it", () => {
    const k = triageHoursKey("high");
    expect(triageHoursFrom({ [k]: 24 }, { [k]: 12 }).high).toBe(12);
    expect(triageHoursFrom({ [k]: 24 }, { [k]: 48 }).high).toBe(24);
    expect(triageHoursFrom({ [k]: 24 }, { [k]: 24 }).high).toBe(24);
  });

  it("the platform standard itself may be moved by an operator, inside the bounds", () => {
    const k = triageHoursKey("medium");
    expect(triageHoursFrom({ [k]: 48 }, undefined).medium).toBe(48);
    // an academy value is judged against the platform's, not the code's
    expect(triageHoursFrom({ [k]: 96 }, { [k]: 90 }).medium).toBe(90);
  });

  it("a value that is not a whole number of hours inside the bounds is ignored", () => {
    const k = triageHoursKey("low");
    for (const bad of [0, -5, 1.5, 721, "12", null, NaN, {}, true]) {
      expect(triageHoursFrom({ [k]: bad }, undefined).low).toBe(168);
      expect(triageHoursFrom(undefined, { [k]: bad }).low).toBe(168);
    }
  });

  it("the due time and the overdue test use the hours given", () => {
    const c = {
      raisedAt: "2026-11-20T10:00:00.000Z",
      severity: "high" as const,
      status: "new" as const,
    };
    expect(triageDueAt(c)).toBe("2026-11-21T10:00:00.000Z");
    const tight = triageHoursFrom(undefined, { [triageHoursKey("high")]: 6 });
    expect(triageDueAt(c, tight)).toBe("2026-11-20T16:00:00.000Z");
    const now = new Date("2026-11-20T18:00:00.000Z");
    expect(isOverdue(c, now)).toBe(false);
    expect(isOverdue(c, now, tight)).toBe(true);
    expect(isOverdue({ ...c, status: "triage" as never }, now, tight)).toBe(false);
  });
});
