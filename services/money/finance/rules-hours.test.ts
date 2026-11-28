import { describe, expect, it } from "vitest";

import {
  holidaysError,
  hourlyPayLines,
  hoursRuleFrom,
  HOURS_SETTING_KEYS,
  localMinute,
  mondayOf,
  nightMinutes,
  parseDateRange,
  premiumError,
  ramadanPeriodsError,
  restDaysError,
  splitHours,
  UAE_HOURS_DEFAULTS,
  weekdayOf,
  type HoursRule,
  type WorkedStretch,
} from "./rules-hours";

const DUBAI = "Asia/Dubai"; // UTC+4, no daylight saving
const PERIOD = { start: "2026-09-01", end: "2026-09-30" };
// No rest days unless a test sets them, so the arithmetic below is about hours only.
const RULE: HoursRule = { ...UAE_HOURS_DEFAULTS, restDays: [] };

let n = 0;
/** A closed stretch: local start "HH:MM" in Dubai on `date`, `minutes` long. */
function stretch(
  date: string,
  start: string,
  minutes: number,
  flags: string[] = [],
): WorkedStretch {
  const [h, m] = start.split(":").map(Number) as [number, number];
  const inMs = Date.parse(`${date}T00:00:00Z`) + ((h - 4) * 60 + m) * 60_000;
  return {
    date,
    inAt: new Date(inMs).toISOString(),
    outAt: new Date(inMs + minutes * 60_000).toISOString(),
    workedMinutes: minutes,
    flags,
    ref: `wck_${++n}`,
  };
}

const split = (stretches: WorkedStretch[], rule: HoursRule = RULE) =>
  splitHours({ stretches, period: PERIOD, rule, timeZone: DUBAI });

describe("dates and the clock", () => {
  it("weekdays and ISO week Mondays", () => {
    expect(weekdayOf("2026-09-04")).toBe("fri");
    expect(weekdayOf("2026-09-06")).toBe("sun");
    expect(mondayOf("2026-09-01")).toBe("2026-08-31");
    expect(mondayOf("2026-09-07")).toBe("2026-09-07");
    expect(mondayOf("2026-09-13")).toBe("2026-09-07");
  });

  it("reads the local minute in the academy's time zone", () => {
    expect(localMinute("2026-09-01T18:30:00Z", DUBAI)).toBe(22 * 60 + 30);
    expect(localMinute("2026-09-01T20:00:00Z", DUBAI)).toBe(0);
  });

  it("counts night minutes, also past midnight", () => {
    expect(nightMinutes(21 * 60, 60)).toBe(0);
    expect(nightMinutes(21 * 60, 120)).toBe(60);
    expect(nightMinutes(23 * 60, 360)).toBe(300); // 23:00 → 05:00: 23–04 is night
    expect(nightMinutes(2 * 60, 180)).toBe(120); // 02:00 → 05:00
    expect(nightMinutes(10 * 60, 0)).toBe(0);
  });
});

describe("the settings", () => {
  it("UAE defaults when nothing is set", () => {
    expect(hoursRuleFrom([])).toEqual(UAE_HOURS_DEFAULTS);
    expect(UAE_HOURS_DEFAULTS).toMatchObject({
      dailyHours: 8,
      weeklyHours: 48,
      ramadanReductionHours: 2,
      overtimePremiumBps: 2500,
      nightOvertimePremiumBps: 5000,
      restDayRule: "premium",
      restDayPremiumBps: 5000,
    });
  });

  it("an academy's values, and the default for an unusable one", () => {
    const r = hoursRuleFrom([
      { key: HOURS_SETTING_KEYS.dailyHours, value: 9 },
      { key: HOURS_SETTING_KEYS.overtimePremiumBps, value: 1000 }, // below the legal 25%
      { key: HOURS_SETTING_KEYS.restDays, value: ["sat", "sun"] },
      { key: HOURS_SETTING_KEYS.ramadanPeriods, value: ["2027-02-08..2027-03-09"] },
      { key: HOURS_SETTING_KEYS.restDayRule, value: "substitute" },
    ]);
    expect(r.dailyHours).toBe(9);
    expect(r.overtimePremiumBps).toBe(2500);
    expect(r.restDays).toEqual(["sat", "sun"]);
    expect(r.ramadanPeriods).toEqual([{ from: "2027-02-08", to: "2027-03-09" }]);
    expect(r.restDayRule).toBe("substitute");
  });

  it("validators refuse what the law or the calendar doesn't allow", () => {
    expect(premiumError(2500)(2499)).not.toBeNull();
    expect(premiumError(2500)(3000)).toBeNull();
    expect(restDaysError(["fri", "fri"])).not.toBeNull();
    expect(restDaysError(["sun"])).toBeNull();
    expect(holidaysError(["2026-02-30"])).not.toBeNull();
    expect(holidaysError(["2026-12-02"])).toBeNull();
    expect(parseDateRange("2027-03-09..2027-02-08")).toBeNull();
    expect(parseDateRange("2027-01-01..2027-03-01")).toBeNull(); // too long for Ramadan
    expect(ramadanPeriodsError(["2027-02-08..2027-03-09"])).toBeNull();
  });
});

describe("splitting hours", () => {
  it("8 hours a day are regular, the rest is overtime", () => {
    const b = split([stretch("2026-09-01", "08:00", 10 * 60)]);
    expect(b).toMatchObject({ regularMinutes: 480, overtimeMinutes: 120, nightOvertimeMinutes: 0 });
  });

  it("overtime between 10 pm and 4 am takes the night premium", () => {
    // 14:00 → 01:00: 8 h regular (to 22:00), then 3 h of night overtime.
    const b = split([stretch("2026-09-02", "14:00", 11 * 60)]);
    expect(b).toMatchObject({ regularMinutes: 480, overtimeMinutes: 0, nightOvertimeMinutes: 180 });
    expect(b.overtimeLimitDays).toBe(1);
  });

  it("two stretches on one day share the daily limit, in clock order", () => {
    const b = split([stretch("2026-09-03", "15:00", 300), stretch("2026-09-03", "07:00", 300)]);
    expect(b).toMatchObject({ regularMinutes: 480, overtimeMinutes: 120 });
  });

  it("a Ramadan day has 2 hours less", () => {
    const rule = { ...RULE, ramadanPeriods: [{ from: "2026-09-01", to: "2026-09-29" }] };
    const b = split([stretch("2026-09-01", "08:00", 8 * 60)], rule);
    expect(b).toMatchObject({ regularMinutes: 360, overtimeMinutes: 120 });
  });

  it("past 48 regular hours in a week the rest is overtime, counted from Monday", () => {
    // Mon 7 → Sat 12 September, 8 h each: 48 h regular; Sunday 13 the week is full.
    const days = ["07", "08", "09", "10", "11", "12", "13"].map((d) =>
      stretch(`2026-09-${d}`, "08:00", 480),
    );
    const b = split(days);
    expect(b).toMatchObject({ regularMinutes: 48 * 60, overtimeMinutes: 480 });
  });

  it("days before the period fill the week but are not paid again", () => {
    // Mon 31 Aug → Sat 5 Sep at 8 h; the period starts Tue 1 Sep. Sunday 6 Sep is overtime.
    const days = ["2026-08-31", "2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"]
      .concat(["2026-09-05", "2026-09-06"])
      .map((d) => stretch(d, "08:00", 480));
    const b = split(days);
    expect(b.regularMinutes).toBe(5 * 480);
    expect(b.overtimeMinutes).toBe(480);
  });

  it("a rest day or public holiday is rest-day work, never regular", () => {
    const rule = { ...RULE, restDays: ["fri" as const], holidays: ["2026-09-02"] };
    const b = split(
      [stretch("2026-09-04", "08:00", 300), stretch("2026-09-02", "08:00", 120)],
      rule,
    );
    expect(b).toMatchObject({ regularMinutes: 0, restDayMinutes: 420 });
    expect(b.restDayDates).toEqual(["2026-09-02", "2026-09-04"]);
  });

  it("open entries are held, not paid", () => {
    const b = split([
      stretch("2026-09-01", "08:00", 480),
      { ...stretch("2026-09-02", "08:00", 0), outAt: null, flags: ["missing_out"] },
      { ...stretch("2026-09-03", "08:00", 480), flags: ["in_progress"] },
    ]);
    expect(b).toMatchObject({ regularMinutes: 480, heldEntries: 2 });
  });
});

describe("pay lines", () => {
  const rate = 6000; // AED 60.00 an hour

  it("prices regular, overtime and night overtime in minor units", () => {
    const b = split([stretch("2026-09-01", "08:00", 600), stretch("2026-09-02", "14:00", 11 * 60)]);
    const { lines } = hourlyPayLines(b, rate, RULE);
    expect(lines.map((l) => [l.kind, l.quantity, l.rateMinor, l.amountMinor])).toEqual([
      ["hours", 16, 6000, 96_000],
      ["overtime", 2, 7500, 15_000],
      ["overtime", 3, 9000, 27_000],
    ]);
    for (const l of lines) expect(Number.isSafeInteger(l.amountMinor)).toBe(true);
  });

  it("rounds part hours half-up on the amount", () => {
    const b = split([stretch("2026-09-01", "08:00", 25)]);
    const [line] = hourlyPayLines(b, 1001, RULE).lines;
    expect(line).toMatchObject({ quantity: 0.42, amountMinor: 417 }); // 1001 × 25 / 60 = 417.08
  });

  it("rest-day work: +50%, or a substitute day owed", () => {
    const rule = { ...RULE, restDays: ["fri" as const] };
    const b = split([stretch("2026-09-04", "08:00", 120)], rule);
    expect(hourlyPayLines(b, rate, rule).lines[0]).toMatchObject({
      rateMinor: 9000,
      amountMinor: 18_000,
    });
    const sub = hourlyPayLines(b, rate, { ...rule, restDayRule: "substitute" });
    expect(sub.lines[0]).toMatchObject({ rateMinor: 6000, amountMinor: 12_000 });
    expect(sub.warnings.join(" ")).toContain("1 substitute rest day owed");
  });

  it("warns about open entries and overtime past the daily limit", () => {
    const b = split([
      stretch("2026-09-02", "08:00", 11 * 60),
      { ...stretch("2026-09-03", "08:00", 0), flags: ["no_clock"] },
    ]);
    const { warnings } = hourlyPayLines(b, rate, RULE);
    expect(warnings).toEqual([
      "1 timesheet entry still open — not paid yet",
      "More than 2 hours of overtime on 1 day — check it was agreed",
    ]);
  });
});
