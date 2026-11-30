import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";

/*
 * Tenant isolation of the portrait tables, the one-live-job-per-athlete rule and the worker's
 * claim function (one job at a time, tenant id and job id only, never twice).
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
const athlete = newPublicId("athlete");
let orm: MikroORM;

const insertJob = (tenantId: string, athleteId: string, status = "queued") =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO portrait_jobs (id, tenant_id, athlete_id, status, method, reference_file_id,
         kit_file_ids, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, 'studio-v1', ?::uuid, ARRAY[?], now(), now())`,
      [
        fromPublicId("mediadayPortrait", newPublicId("mediadayPortrait")),
        fromPublicId("tenant", tenantId),
        fromPublicId("athlete", athleteId),
        status,
        fromPublicId("file", newPublicId("file")),
        newPublicId("file"),
      ],
    ),
  );

beforeAll(async () => {
  orm = await getOrm();
});

describe("mediaday isolation", () => {
  it("an academy sees only its own jobs", async () => {
    await insertJob(A, athlete);
    const seenByB = await withTenant(orm, { tenantID: B }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM portrait_jobs`);
      return r!.n;
    });
    expect(seenByB).toBe(0);
  });

  it("an athlete has at most one live job, and a finished one frees the slot", async () => {
    await expect(insertJob(A, athlete)).rejects.toThrow();
    await withTenant(orm, { tenantID: A }, (em) =>
      em.execute(`UPDATE portrait_jobs SET status = 'cancelled' WHERE athlete_id = ?::uuid`, [
        fromPublicId("athlete", athlete),
      ]),
    );
    await insertJob(A, athlete);
  });

  it("a job must carry 1 to 6 kit photos", async () => {
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(
          `INSERT INTO portrait_jobs (id, tenant_id, athlete_id, status, method, reference_file_id,
             kit_file_ids, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'cancelled', 'studio-v1', ?::uuid, '{}', now(), now())`,
          [
            fromPublicId("mediadayPortrait", newPublicId("mediadayPortrait")),
            fromPublicId("tenant", A),
            fromPublicId("athlete", newPublicId("athlete")),
            fromPublicId("file", newPublicId("file")),
          ],
        ),
      ),
    ).rejects.toThrow();
  });

  it("the claim takes a queued job once, marks it running with an event, and answers ids only", async () => {
    const claim = () =>
      withGlobal(orm, (em) =>
        em.execute<{ out_tenant: string; out_job: string }[]>(
          `SELECT out_tenant, out_job FROM mediaday_claim_job()`,
        ),
      );
    const first = await claim();
    expect(first).toHaveLength(1);
    expect(Object.keys(first[0]!).sort()).toEqual(["out_job", "out_tenant"]);
    const owner = toPublicId("tenant", first[0]!.out_tenant) as string;
    const row = await withTenant(orm, { tenantID: owner }, async (em) => {
      const [r] = await em.execute<{ status: string; attempts: number; events: number }[]>(
        `SELECT j.status, j.attempts,
                (SELECT count(*)::int FROM portrait_events e WHERE e.job_id = j.id) AS events
           FROM portrait_jobs j WHERE j.id = ?::uuid`,
        [first[0]!.out_job],
      );
      return r!;
    });
    expect(row).toMatchObject({ status: "running", attempts: 1, events: 1 });
    // The one queued job is taken: nothing else of this test's academy is waiting.
    const again = await claim();
    expect(again.map((r) => r.out_job)).not.toContain(first[0]!.out_job);
  });
  it("a retry waits for its retry_after", async () => {
    const waiting = newPublicId("athlete");
    await insertJob(B, waiting);
    await withTenant(orm, { tenantID: B }, async (em) => {
      await em.execute(
        `UPDATE portrait_jobs SET retry_after = now() + interval '1 hour' WHERE athlete_id = ?::uuid`,
        [fromPublicId("athlete", waiting)],
      );
    });
    await withGlobal(orm, (em) =>
      em.execute(`SELECT out_tenant, out_job FROM mediaday_claim_job()`),
    );
    // Whatever else the claim took, the job still inside its backoff stayed queued.
    const status = await withTenant(orm, { tenantID: B }, async (em) => {
      const [r] = await em.execute<{ status: string }[]>(
        `SELECT status FROM portrait_jobs WHERE athlete_id = ?::uuid`,
        [fromPublicId("athlete", waiting)],
      );
      return r!.status;
    });
    expect(status).toBe("queued");
  });
});
