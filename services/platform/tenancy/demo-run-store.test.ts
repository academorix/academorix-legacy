import { withGlobal } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import {
  claimRun,
  DEMO_RUN_TABLE,
  finishRun,
  getRun,
  INTERRUPTED,
  queueRun,
  STALE_MINUTES,
} from "./demo-run-store";
import type { DemoRunMode, DemoSeedRunRecord } from "./demo-run-types";
import { getOrm } from "./orm";

/*
 * The DB-backed run store (migration 23): the single-flight lock, the worker's atomic claim,
 * the terminal write and the stale-run expiry. `encore test` migrates each service's database,
 * so `demo_seed_runs` exists here. Written for ci-box (the wave directive: tests are written,
 * not run locally).
 */

const rec = (mode: DemoRunMode = "seed"): DemoSeedRunRecord => ({
  runId: randomUUID(),
  mode,
  status: "queued",
  requestedAt: new Date().toISOString(),
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
});

const ids: string[] = [];
const queue = async (mode: DemoRunMode = "seed") => {
  const r = rec(mode);
  ids.push(r.runId);
  return { r, q: await queueRun(r) };
};

afterEach(async () => {
  // Rows are global (no tenant): remove what the test queued so tests never see each other's.
  const orm = await getOrm();
  await withGlobal(orm, async (em) => {
    for (const id of ids.splice(0))
      await em.execute(`DELETE FROM ${DEMO_RUN_TABLE} WHERE run_id = ?::uuid`, [id]);
  });
});

describe("queueRun: one active run across every instance", () => {
  it("queues when idle and answers the holder when a run is in flight", async () => {
    const { r, q } = await queue("reset");
    expect(q.queued).toBe(true);
    expect(q.run.runId).toBe(r.runId);

    // A second request — a human re-running the script, or a second instance — gets the holder.
    const second = rec("seed");
    ids.push(second.runId);
    const q2 = await queueRun(second);
    expect(q2.queued).toBe(false);
    expect(q2.run.runId).toBe(r.runId);
    expect(q2.run.mode).toBe("reset");
    expect(q2.run.status).toBe("queued");
  });

  it("a terminal run frees the lock: the next request queues", async () => {
    const { r } = await queue();
    const claimed = await claimRun(r.runId);
    expect(claimed?.status).toBe("running");
    await finishRun({
      ...claimed!,
      status: "succeeded",
      finishedAt: new Date().toISOString(),
      result: null,
    });
    const { q } = await queue();
    expect(q.queued).toBe(true);
  });

  it("two races: exactly one insert wins (the partial unique index decides)", async () => {
    const a = rec();
    const b = rec();
    ids.push(a.runId, b.runId);
    const [qa, qb] = await Promise.all([queueRun(a), queueRun(b)]);
    // One queued, one answered the holder — order between the two is the database's.
    expect([qa.queued, qb.queued].sort()).toEqual([false, true]);
    const holder = qa.queued ? qa.run : qb.run;
    expect((qa.queued ? qb : qa).run.runId).toBe(holder.runId);
  });
});

describe("claimRun: the worker runs the world exactly once", () => {
  it("flips queued → running once; a redelivery (or a second instance) claims nothing", async () => {
    const { r } = await queue();
    const first = await claimRun(r.runId);
    expect(first?.runId).toBe(r.runId);
    expect(first?.status).toBe("running");
    expect(first?.startedAt).toBeTruthy();

    expect(await claimRun(r.runId)).toBeUndefined();
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("running");
  });

  it("an unknown run id claims nothing (a message whose row is gone)", async () => {
    expect(await claimRun(randomUUID())).toBeUndefined();
  });
});

describe("getRun / finishRun", () => {
  it("an unknown run id reads as absent (the endpoint answers not_found)", async () => {
    expect(await getRun(randomUUID())).toBeUndefined();
  });

  it("persists the terminal state and the result for the status endpoint", async () => {
    const { r } = await queue("seed");
    const claimed = (await claimRun(r.runId))!;
    const finishedAt = new Date().toISOString();
    const result = {
      mode: "seed" as const,
      purge: null,
      tenants: [{ slug: "elite", tenantId: "ten_demo", created: false }],
      users: 12,
      passwordAccounts: 0,
      steps: [{ name: "tenancy", ok: true, detail: "2 academies" }],
      coverage: { tables: 3, withRows: 3, rows: 42, empty: [], unreadable: [] },
    };
    await finishRun({ ...claimed, status: "succeeded", finishedAt, result });
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("succeeded");
    expect(stored?.finishedAt).toBe(finishedAt);
    expect(stored?.result?.coverage.rows).toBe(42);
    expect(stored?.requestedAt).toBe(r.requestedAt);
    expect(stored?.startedAt).toBe(claimed.startedAt);
  });

  it("a failed run keeps a short, actionable error", async () => {
    const { r } = await queue();
    const claimed = (await claimRun(r.runId))!;
    await finishRun({
      ...claimed,
      status: "failed",
      finishedAt: new Date().toISOString(),
      error: "people.purgeAll: tcp connect error",
    });
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toContain("tcp connect error");
  });
});

describe("stale runs: an instance that died mid-run frees the lock", () => {
  it(`a run active for over ${STALE_MINUTES}m reads as failed ("interrupted") and no longer blocks`, async () => {
    const { r } = await queue();
    expect((await claimRun(r.runId))?.status).toBe("running");
    // Age the row past the stale window, as if the instance had died then.
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.execute(
        `UPDATE ${DEMO_RUN_TABLE}
           SET started_at = now() - make_interval(mins => ?) WHERE run_id = ?::uuid`,
        [STALE_MINUTES + 1, r.runId],
      ),
    );
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toBe(INTERRUPTED);
    // … and the next request queues instead of answering the dead run forever.
    const { q } = await queue();
    expect(q.queued).toBe(true);
  });
});
