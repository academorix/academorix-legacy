import { describe, expect, it } from "vitest";

import {
  coverFindings,
  planFindings,
  publishReadiness,
  restFindings,
  RULED_MODES,
  weekStartOf,
  weeklyHoursFindings,
  type PlanFinding,
  type PlanFindingKind,
  type PlanSeverity,
  type PlanShift,
} from "../functions/rules-plan";

const at = (iso: string) => new Date(iso);
let n = 0;
const shift = (
  staffId: string | null,
  from: string,
  to: string,
  over: Partial<PlanShift> = {},
): PlanShift => ({
  id: `s${++n}`,
  staffId,
  venueId: "v1",
  role: "coach",
  startsAt: at(from),
  endsAt: at(to),
  ...over,
});

describe("restFindings", () => {
  it("warns (the ruling's default) on a gap shorter than the minimum rest, on the later shift", () => {
    const a = shift("u1", "2026-11-20T18:00:00Z", "2026-11-21T00:00:00Z");
    const b = shift("u1", "2026-11-21T08:00:00Z", "2026-11-21T12:00:00Z"); // 8 h gap
    const out = restFindings([b, a], 10);
    expect(out).toEqual([
      {
        kind: "rest_too_short",
        severity: "warn",
        staffId: "u1",
        shiftId: b.id,
        value: 8,
        limit: 10,
      },
    ]);
    // An academy that picked "block" for the rest rule gets a block.
    expect(restFindings([b, a], 10, "block").map((f) => f.severity)).toEqual(["block"]);
  });

  it("an overlap is always a warning a manager overrides, whatever the rest rule says", () => {
    const a = shift("u1", "2026-11-20T08:00:00Z", "2026-11-20T12:00:00Z");
    const over = shift("u1", "2026-11-20T11:00:00Z", "2026-11-20T13:00:00Z");
    expect(restFindings([a, over], 10, "block")).toMatchObject([
      { kind: "overlap", severity: "warn" },
    ]);
  });

  it("an exact gap is fine, an overlap is its own finding, other people are independent", () => {
    const a = shift("u1", "2026-11-20T08:00:00Z", "2026-11-20T12:00:00Z");
    const exact = shift("u1", "2026-11-20T23:00:00Z", "2026-11-21T03:00:00Z"); // 11 h
    expect(restFindings([a, exact], 11)).toEqual([]);
    const over = shift("u1", "2026-11-20T11:00:00Z", "2026-11-20T13:00:00Z");
    expect(restFindings([a, over], 11).map((f) => f.kind)).toEqual(["overlap"]);
    const other = shift("u2", "2026-11-20T12:30:00Z", "2026-11-20T14:00:00Z");
    expect(restFindings([a, other], 11)).toEqual([]);
  });

  it("an open shift (no holder) is never a rest problem", () => {
    const a = shift("u1", "2026-11-20T08:00:00Z", "2026-11-20T12:00:00Z");
    const open = shift(null, "2026-11-20T12:30:00Z", "2026-11-20T14:00:00Z");
    expect(restFindings([a, open], 11)).toEqual([]);
  });
});

describe("weekStartOf", () => {
  it("is the Monday of the week", () => {
    expect(weekStartOf("2026-11-19")).toBe("2026-11-16"); // Thursday
    expect(weekStartOf("2026-11-16")).toBe("2026-11-16"); // Monday
    expect(weekStartOf("2026-11-22")).toBe("2026-11-16"); // Sunday
    expect(weekStartOf("2026-11-23")).toBe("2026-11-23");
  });
});

describe("weeklyHoursFindings", () => {
  it("reports the shift that takes a person over the limit, per local week", () => {
    const tz = "Asia/Dubai";
    const shifts = [
      shift("u1", "2026-11-16T04:00:00Z", "2026-11-16T14:00:00Z"), // 10 h Mon
      shift("u1", "2026-11-17T04:00:00Z", "2026-11-17T14:00:00Z"), // 20
      shift("u1", "2026-11-18T04:00:00Z", "2026-11-18T14:00:00Z"), // 30
      shift("u1", "2026-11-19T04:00:00Z", "2026-11-19T14:00:00Z"), // 40
      shift("u1", "2026-11-20T04:00:00Z", "2026-11-20T14:00:00Z"), // 50 -> over 48
    ];
    const out = weeklyHoursFindings(shifts, 48, tz);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      kind: "weekly_hours_exceeded",
      shiftId: shifts[4]!.id,
      value: 50,
      limit: 48,
    });
  });

  it("a new week starts again at zero; the local week decides, not UTC", () => {
    const tz = "Asia/Dubai"; // UTC+4: Sun 21:00Z is already Mon 01:00 local
    const sunNight = shift("u1", "2026-11-22T21:00:00Z", "2026-11-23T03:00:00Z"); // starts Mon local
    const tueMorning = shift("u1", "2026-11-17T04:00:00Z", "2026-11-17T12:00:00Z"); // week before
    const big = shift("u1", "2026-11-16T04:00:00Z", "2026-11-16T12:00:00Z");
    expect(weeklyHoursFindings([big, tueMorning, sunNight], 16, tz)).toEqual([]);
    expect(weeklyHoursFindings([big, tueMorning, sunNight], 15, tz)).toHaveLength(1);
  });
});

describe("coverFindings", () => {
  it("by the ruling, no safeguarding lead blocks and no first aider warns", () => {
    const day = [shift("u1", "2026-11-20T05:00:00Z", "2026-11-20T09:00:00Z")];
    const out = coverFindings(day, "Asia/Dubai");
    expect(out.map((f) => [f.kind, f.severity]).sort()).toEqual([
      ["no_first_aider", "warn"],
      ["no_safeguarding_lead", "block"],
    ]);
  });

  it("the academy's settings decide each cover rule's severity", () => {
    const day = [shift("u1", "2026-11-20T05:00:00Z", "2026-11-20T09:00:00Z")];
    const out = coverFindings(day, "Asia/Dubai", { firstAider: "block", safeguardingLead: "warn" });
    expect(out.map((f) => [f.kind, f.severity]).sort()).toEqual([
      ["no_first_aider", "block"],
      ["no_safeguarding_lead", "warn"],
    ]);
  });

  it("an open shift alone is no venue-day to cover", () => {
    expect(
      coverFindings([shift(null, "2026-11-20T05:00:00Z", "2026-11-20T09:00:00Z")], "UTC"),
    ).toEqual([]);
  });

  it("a first aider and a safeguarding lead on the day clear both warnings", () => {
    const day = [
      shift("u1", "2026-11-20T05:00:00Z", "2026-11-20T09:00:00Z", { role: "first_aider" }),
      shift("u2", "2026-11-20T05:00:00Z", "2026-11-20T09:00:00Z", { role: "safeguarding_lead" }),
    ];
    expect(coverFindings(day, "Asia/Dubai")).toEqual([]);
  });
});

describe("planFindings", () => {
  it("puts blocks before warnings in a stable order", () => {
    const a = shift("u1", "2026-11-20T18:00:00Z", "2026-11-21T00:00:00Z");
    const b = shift("u1", "2026-11-21T08:00:00Z", "2026-11-21T12:00:00Z");
    const out = planFindings({
      shifts: [a, b],
      minRestHours: 11,
      maxWeeklyHours: 48,
      timeZone: "Asia/Dubai",
    });
    expect(out[0]!.severity).toBe("block");
    expect(out.at(-1)!.severity).toBe("warn");
    expect(out.map((f) => f.kind)).toContain("rest_too_short");
  });

  it("takes the rule modes from the settings", () => {
    const a = shift("u1", "2026-11-20T18:00:00Z", "2026-11-21T00:00:00Z");
    const b = shift("u1", "2026-11-21T08:00:00Z", "2026-11-21T12:00:00Z");
    const out = planFindings({
      shifts: [a, b],
      minRestHours: 10,
      maxWeeklyHours: 48,
      timeZone: "Asia/Dubai",
      modes: { ...RULED_MODES, rest: "block", safeguardingLead: "warn" },
    });
    expect(out.find((f) => f.kind === "rest_too_short")?.severity).toBe("block");
    expect(
      out.filter((f) => f.kind === "no_safeguarding_lead").every((f) => f.severity === "warn"),
    ).toBe(true);
  });
});

describe("publishReadiness", () => {
  const f = (kind: PlanFindingKind, severity: PlanSeverity): PlanFinding => ({
    kind,
    severity,
    staffId: null,
    shiftId: "s",
    value: null,
    limit: null,
  });

  it("a block is never overridable; warnings need an override; nothing is ready", () => {
    expect(publishReadiness([], true, "block")).toEqual({ readiness: "ready", overridable: [] });
    expect(
      publishReadiness(
        [f("rest_too_short", "warn"), f("no_first_aider", "warn"), f("rest_too_short", "warn")],
        true,
        "block",
      ),
    ).toEqual({ readiness: "needs_override", overridable: ["no_first_aider", "rest_too_short"] });
    expect(
      publishReadiness(
        [f("no_safeguarding_lead", "block"), f("no_first_aider", "warn")],
        true,
        "block",
      ).readiness,
    ).toBe("blocked");
  });

  it("credentials that could not be read block under a blocking rule, and need an override under a warning one", () => {
    expect(publishReadiness([], false, "block").readiness).toBe("blocked");
    expect(publishReadiness([], false, "warn")).toEqual({
      readiness: "needs_override",
      overridable: ["credential_unchecked"],
    });
  });
});
