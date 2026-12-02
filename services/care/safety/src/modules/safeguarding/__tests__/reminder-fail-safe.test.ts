/**
 * @file reminder-fail-safe.test.ts
 * @description The no-lead reminder run's fail-safe (ACA-3101 s6, CTO ruling 2 Dec), pure:
 *
 *   iam throws while counting → the Ops alert `safeguarding_reminder.check_failed` (attempt 1, no
 *   count) and a retry mark · tenancy throws → the same · telling the owners fails → the alert
 *   carries the uncovered count · success → no alert, and a mark left by an earlier failure is
 *   cleared · a second failure in the same hour marks attempt 2 without a second alert; the next
 *   hour alerts again · a failed alert leaves the mark's alerted hour empty so the next run tries
 *   again · a mark store that is down never stops the alert · the cron's hour decides: 07:00 UTC
 *   is the daily run, every other hour reruns only marked academies.
 *
 *   ACA-3115, the run can't list academies: listing throws → one platform-level alert
 *   `safeguarding_reminder.run_failed` (the run time and the error class, no academy), no academy
 *   reminded or alerted, and the run ends cleanly · listing succeeds → no platform alert · a repeated
 *   failure in the same hour → still one alert · the next hour's run is the whole daily run, and it
 *   clears the mark.
 *
 * Purpose: pin the decision logic `remindNoLeadSafely` / `retryNoLeadChecks` apply.
 * Boundary: test-only; fakes for every effect, made-up errors, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3101 (s6), ACA-3115.
 */
import { describe, expect, it } from "vitest";

import {
  NO_LEAD_DAILY_HOUR_UTC,
  NO_LEAD_RETRY_TTL_HOURS,
  NoLeadCheckError,
  errorClassOf,
  hourOf,
  nextRetryMark,
  noLeadRunKind,
  runNoLeadFailSafe,
  runNoLeadHour,
  shouldAlertCheckFailed,
  type NoLeadCheckFailedAlert,
  type NoLeadFailSafeDeps,
  type NoLeadRetryMark,
  type NoLeadRunDeps,
  type NoLeadRunFailedAlert,
} from "../functions/reminder-fail-safe.function";

const AT = new Date("2026-12-02T07:00:00.000Z");
const LATER_SAME_HOUR = new Date("2026-12-02T07:40:00.000Z");
const NEXT_HOUR = new Date("2026-12-02T08:00:00.000Z");

/** Fakes for every effect: what was alerted, marked and logged. */
function fakes(
  run: NoLeadFailSafeDeps["run"],
  opts: { mark?: NoLeadRetryMark; alertOk?: boolean; storeDown?: boolean } = {},
) {
  let mark = opts.mark;
  const alerts: NoLeadCheckFailedAlert[] = [];
  const logs: Record<string, string | number | null>[] = [];
  let cleared = 0;
  const deps: NoLeadFailSafeDeps = {
    run,
    readMark: async () => {
      if (opts.storeDown) throw new Error("cache unavailable");
      return mark;
    },
    writeMark: async (m) => {
      if (opts.storeDown) throw new Error("cache unavailable");
      mark = m;
    },
    clearMark: async () => {
      cleared += 1;
      mark = undefined;
    },
    alertCheckFailed: async (a) => {
      alerts.push(a);
      return opts.alertOk ?? true;
    },
    log: (_message, fields) => logs.push(fields),
  };
  return { deps, alerts, logs, mark: () => mark, cleared: () => cleared };
}

const iamDown = async (): Promise<never> => {
  throw new Error("iam: resolve unavailable");
};
const tenancyDown = async (): Promise<never> => {
  throw new Error("tenancy: rootScope unavailable");
};

describe("a failed reminder run alerts Ops and marks a retry", () => {
  it("iam throws: the check_failed alert (attempt 1, no count) and a retry mark", async () => {
    const f = fakes(iamDown);
    const r = await runNoLeadFailSafe(AT, f.deps);
    expect(r).toEqual({ ok: false, stage: "count", attempt: 1, uncovered: null, alerted: true });
    expect(f.alerts).toEqual([{ attempt: 1, uncovered: null, hour: "2026-12-02T07" }]);
    expect(f.mark()).toEqual({
      attempt: 1,
      since: AT.toISOString(),
      alertedHour: "2026-12-02T07",
    });
  });

  it("tenancy throws: the same", async () => {
    const f = fakes(tenancyDown);
    const r = await runNoLeadFailSafe(AT, f.deps);
    expect(r).toMatchObject({ ok: false, stage: "count", attempt: 1, alerted: true });
    expect(f.alerts).toHaveLength(1);
    expect(f.mark()?.attempt).toBe(1);
  });

  it("telling the owners fails: the alert carries the uncovered count", async () => {
    const f = fakes(async () => {
      throw new NoLeadCheckError("tell", 3, "the notice was not handed off");
    });
    const r = await runNoLeadFailSafe(AT, f.deps);
    expect(r).toMatchObject({ ok: false, stage: "tell", uncovered: 3, alerted: true });
    expect(f.alerts).toEqual([{ attempt: 1, uncovered: 3, hour: "2026-12-02T07" }]);
  });

  it("logs counts and fixed words only, never the error text", async () => {
    const f = fakes(iamDown);
    await runNoLeadFailSafe(AT, f.deps);
    expect(f.logs).toEqual([{ stage: "count", attempt: 1, uncovered: null }]);
  });
});

describe("a finished run", () => {
  it("success: no alert, no mark", async () => {
    const f = fakes(async () => ({ cases: 0, told: 0 }));
    const r = await runNoLeadFailSafe(AT, f.deps);
    expect(r).toEqual({ ok: true, cases: 0, told: 0 });
    expect(f.alerts).toEqual([]);
    expect(f.mark()).toBeUndefined();
    expect(f.cleared()).toBe(0);
  });

  it("success after a failure clears the mark, with no alert", async () => {
    const f = fakes(async () => ({ cases: 1, told: 2 }), {
      mark: { attempt: 2, since: AT.toISOString(), alertedHour: "2026-12-02T07" },
    });
    const r = await runNoLeadFailSafe(NEXT_HOUR, f.deps);
    expect(r).toEqual({ ok: true, cases: 1, told: 2 });
    expect(f.alerts).toEqual([]);
    expect(f.mark()).toBeUndefined();
    expect(f.cleared()).toBe(1);
  });
});

describe("at most one alert per academy per hour", () => {
  it("a second failure in the same hour: attempt 2, no second alert; the next hour alerts again", async () => {
    const f = fakes(iamDown);
    await runNoLeadFailSafe(AT, f.deps);
    const again = await runNoLeadFailSafe(LATER_SAME_HOUR, f.deps);
    expect(again).toMatchObject({ ok: false, attempt: 2, alerted: false });
    expect(f.alerts).toHaveLength(1);
    expect(f.mark()).toEqual({
      attempt: 2,
      since: AT.toISOString(),
      alertedHour: "2026-12-02T07",
    });
    const next = await runNoLeadFailSafe(NEXT_HOUR, f.deps);
    expect(next).toMatchObject({ ok: false, attempt: 3, alerted: true });
    expect(f.alerts.map((a) => [a.attempt, a.hour])).toEqual([
      [1, "2026-12-02T07"],
      [3, "2026-12-02T08"],
    ]);
  });

  it("an alert that was not recorded leaves the hour open, so the next run tries again", async () => {
    const f = fakes(iamDown, { alertOk: false });
    const r = await runNoLeadFailSafe(AT, f.deps);
    expect(r).toMatchObject({ alerted: false, attempt: 1 });
    expect(f.mark()?.alertedHour).toBeNull();
    expect(shouldAlertCheckFailed(f.mark(), LATER_SAME_HOUR)).toBe(true);
  });

  it("a mark store that is down never stops the alert", async () => {
    const f = fakes(iamDown, { storeDown: true });
    const r = await runNoLeadFailSafe(AT, f.deps);
    expect(r).toMatchObject({ ok: false, alerted: true });
    expect(f.alerts).toHaveLength(1);
  });
});

describe("the hourly cron", () => {
  it(`is the daily run for every academy at ${NO_LEAD_DAILY_HOUR_UTC}:00 UTC, retries otherwise`, () => {
    expect(noLeadRunKind(AT)).toBe("daily");
    expect(noLeadRunKind(LATER_SAME_HOUR)).toBe("daily");
    expect(noLeadRunKind(NEXT_HOUR)).toBe("retries");
    expect(noLeadRunKind(new Date("2026-12-02T06:59:00.000Z"))).toBe("retries");
    expect(noLeadRunKind(new Date("2026-12-03T00:00:00.000Z"))).toBe("retries");
  });

  it("a mark lives 26 hours, so a failed daily run is retried until the next day's run", () => {
    expect(NO_LEAD_RETRY_TTL_HOURS).toBe(26);
  });

  it("hours and marks", () => {
    expect(hourOf(AT)).toBe("2026-12-02T07");
    expect(nextRetryMark(undefined, AT, false)).toEqual({
      attempt: 1,
      since: AT.toISOString(),
      alertedHour: null,
    });
  });
});

/** A made-up database error class, as MikroORM's driver would throw. */
class DriverException extends Error {}

/** Fakes for one hourly run: the listing, both kinds of marks, the reminder and the alert. */
function runFakes(
  list: NoLeadRunDeps["listTenants"],
  opts: { runMark?: NoLeadRetryMark; marked?: string[] } = {},
) {
  let runMark = opts.runMark;
  const platformAlerts: NoLeadRunFailedAlert[] = [];
  const reminded: string[][] = [];
  const logs: Record<string, string | number | null>[] = [];
  const deps: NoLeadRunDeps = {
    listTenants: list,
    readRunMark: async () => runMark,
    writeRunMark: async (m) => {
      runMark = m;
    },
    clearRunMark: async () => {
      runMark = undefined;
    },
    isMarked: async (t) => (opts.marked ?? []).includes(t),
    // The per-academy path (where `check_failed` lives): reached only after a listing.
    remind: async (tenants) => {
      reminded.push([...tenants]);
      return { academies: tenants.length, told: tenants.length * 2 };
    },
    alertRunFailed: async (a) => {
      platformAlerts.push(a);
      return true;
    },
    log: (_message, fields) => logs.push(fields),
  };
  return { deps, platformAlerts, reminded, logs, runMark: () => runMark };
}

const dbDown = async (): Promise<never> => {
  throw new DriverException("connect ECONNREFUSED 10.0.0.7:5432 (safety)");
};
const TENANTS = async () => ["ten_a", "ten_b", "ten_c"];

describe("ACA-3115: the run can't list academies", () => {
  it("listing throws: one platform alert, no academy reminded or alerted, the run ends cleanly", async () => {
    const f = runFakes(dbDown);
    const r = await runNoLeadHour(AT, f.deps);
    expect(r).toEqual({ listed: false, attempt: 1, alerted: true, errorClass: "DriverException" });
    expect(f.platformAlerts).toEqual([
      { at: AT.toISOString(), hour: "2026-12-02T07", errorClass: "DriverException" },
    ]);
    expect(f.reminded).toEqual([]);
    expect(f.runMark()).toEqual({
      attempt: 1,
      since: AT.toISOString(),
      alertedHour: "2026-12-02T07",
    });
  });

  it("the alert and the log carry the error class only, never the message", async () => {
    const f = runFakes(dbDown);
    await runNoLeadHour(AT, f.deps);
    const said = JSON.stringify([f.platformAlerts, f.logs]);
    expect(said).not.toContain("ECONNREFUSED");
    expect(said).not.toContain("10.0.0.7");
    expect(said).not.toContain("ten_");
  });

  it("listing succeeds: no platform alert", async () => {
    const f = runFakes(TENANTS);
    const r = await runNoLeadHour(AT, f.deps);
    expect(r).toEqual({ listed: true, kind: "daily", academies: 3, told: 6 });
    expect(f.platformAlerts).toEqual([]);
    expect(f.reminded).toEqual([["ten_a", "ten_b", "ten_c"]]);
    expect(f.runMark()).toBeUndefined();
  });

  it("a repeated failure in the same hour: still one alert", async () => {
    const f = runFakes(dbDown);
    await runNoLeadHour(AT, f.deps);
    const again = await runNoLeadHour(LATER_SAME_HOUR, f.deps);
    expect(again).toMatchObject({ listed: false, attempt: 2, alerted: false });
    expect(f.platformAlerts).toHaveLength(1);
    const next = await runNoLeadHour(NEXT_HOUR, f.deps);
    expect(next).toMatchObject({ listed: false, attempt: 3, alerted: true });
    expect(f.platformAlerts.map((a) => a.hour)).toEqual(["2026-12-02T07", "2026-12-02T08"]);
  });

  it("the next hour retries on its own: the whole daily run, then the mark is cleared", async () => {
    const f = runFakes(TENANTS, {
      runMark: { attempt: 1, since: AT.toISOString(), alertedHour: "2026-12-02T07" },
      marked: ["ten_b"],
    });
    const r = await runNoLeadHour(NEXT_HOUR, f.deps);
    expect(r).toEqual({ listed: true, kind: "daily", academies: 3, told: 6 });
    expect(f.reminded).toEqual([["ten_a", "ten_b", "ten_c"]]);
    expect(f.platformAlerts).toEqual([]);
    expect(f.runMark()).toBeUndefined();
  });

  it("an ordinary retry hour (no run mark) reminds only the marked academies", async () => {
    const f = runFakes(TENANTS, { marked: ["ten_b"] });
    const r = await runNoLeadHour(NEXT_HOUR, f.deps);
    expect(r).toEqual({ listed: true, kind: "retries", academies: 1, told: 2 });
    expect(f.reminded).toEqual([["ten_b"]]);
  });

  it("the manual run is a full run whatever the hour", async () => {
    const f = runFakes(TENANTS);
    const r = await runNoLeadHour(NEXT_HOUR, f.deps, { full: true });
    expect(r).toMatchObject({ listed: true, kind: "daily", academies: 3 });
  });

  it("error classes", () => {
    expect(errorClassOf(new DriverException("x"))).toBe("DriverException");
    expect(errorClassOf(new TypeError("x"))).toBe("TypeError");
    expect(errorClassOf("down")).toBe("NonError");
  });
});
