import { describe, expect, it, vi } from "vitest";

import {
  cachedDeepCheck,
  jobsState,
  JOBS_FRESH_MS,
  runDeepCheck,
} from "../functions/deep-health.function";

const NOW = Date.parse("2026-11-10T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const up = {
  database: async () => {},
  lastJobRun: async () => ago(60_000),
  signIn: async () => {},
  payments: async () => {},
};

describe("jobsState", () => {
  it("is unknown when nothing ever ran, ok within 15 minutes, stale after", () => {
    expect(jobsState(null, NOW)).toBe("unknown");
    expect(jobsState("garbage", NOW)).toBe("unknown");
    expect(jobsState(ago(JOBS_FRESH_MS), NOW)).toBe("ok");
    expect(jobsState(ago(JOBS_FRESH_MS + 1000), NOW)).toBe("stale");
  });
});

describe("runDeepCheck", () => {
  it("is ok when every component passes and carries only the public fields", async () => {
    expect(await runDeepCheck(up, NOW)).toEqual({
      ok: true,
      checks: { database: "ok", jobs: "ok", signIn: "ok", payments: "ok", notifications: "ok" },
      checkedAt: "2026-11-10T12:00:00.000Z",
    });
  });

  it("fails when sign-in or payments fails, naming the component and nothing else (row 0.15)", async () => {
    const boom = async () => {
      throw new Error('relation "session" does not exist on identity-db.internal');
    };
    const signIn = await runDeepCheck({ ...up, signIn: boom }, NOW);
    expect(signIn.ok).toBe(false);
    expect(signIn.checks).toMatchObject({ signIn: "fail", payments: "ok" });
    const payments = await runDeepCheck({ ...up, payments: boom }, NOW);
    expect(payments.ok).toBe(false);
    expect(payments.checks).toMatchObject({ signIn: "ok", payments: "fail" });
    expect(JSON.stringify(payments)).not.toContain("internal");
  });

  it("a probe that does not answer in time counts as failed, and the answer still comes", async () => {
    const hang = () => new Promise<void>(() => {});
    const started = Date.now();
    const r = await runDeepCheck({ ...up, payments: hang }, NOW, 50);
    expect(r.checks.payments).toBe("fail");
    expect(r.checks.signIn).toBe("ok");
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("notifications fails when its heartbeat call does not answer", async () => {
    const r = await runDeepCheck(
      {
        ...up,
        lastJobRun: async () => {
          throw new Error("down");
        },
      },
      NOW,
    );
    expect(r.checks.notifications).toBe("fail");
  });

  it("stays ok on a fresh environment (jobs unknown)", async () => {
    const r = await runDeepCheck({ ...up, lastJobRun: async () => null }, NOW);
    expect(r.ok).toBe(true);
    expect(r.checks.jobs).toBe("unknown");
  });

  it("fails on a database error without leaking its message", async () => {
    const r = await runDeepCheck(
      {
        ...up,
        database: async () => {
          throw new Error("connect ECONNREFUSED db.internal:5432");
        },
      },
      NOW,
    );
    expect(r.ok).toBe(false);
    expect(r.checks.database).toBe("fail");
    expect(JSON.stringify(r)).not.toContain("internal");
  });

  it("fails on stale jobs and when the jobs service is unreachable", async () => {
    const stale = await runDeepCheck({ ...up, lastJobRun: async () => ago(3_600_000) }, NOW);
    expect(stale.ok).toBe(false);
    const down = await runDeepCheck(
      {
        ...up,
        lastJobRun: async () => {
          throw new Error("down");
        },
      },
      NOW,
    );
    expect(down.checks.jobs).toBe("stale");
    expect(down.ok).toBe(false);
  });
});

describe("cachedDeepCheck", () => {
  it("probes once per 15 seconds", async () => {
    let t = NOW;
    const database = vi.fn(async () => {});
    const check = cachedDeepCheck({ ...up, database, lastJobRun: async () => null }, () => t);
    await Promise.all([check(), check()]);
    t += 14_000;
    await check();
    expect(database).toHaveBeenCalledTimes(1);
    t += 2_000;
    await check();
    expect(database).toHaveBeenCalledTimes(2);
  });
});
