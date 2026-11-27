import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { JobInputStoreError } from "../../lib/job-inputs";
import {
  errorShape,
  JobFailure,
  queueJob,
  runQueuedJob,
  type JobHandler,
  type JobsPort,
} from "../../lib/queued-jobs";
import { jobInputs } from "./job-inputs";
import { getOrm as peopleOrm } from "./orm";
import { buildTestWorld, letters, type TestWorld } from "./testing";

/*
 * ACA-2467, the CTO's deletion condition, on people's real `job_inputs` table (RLS ENABLE +
 * FORCE, migration 21) through the shared runner: a queued job's input — an import's CSV rows,
 * names and dates of birth — is deleted when the job completes, deleted when it fails (and the job
 * is closed not resumable, so nothing ever needs it again), and an orphan left behind is purged by
 * the hourly sweep once it is 24 hours old. notifications is a fake port here (the runner's own
 * tests cover its fencing); the store is the one people's endpoints use.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("bgj-del");
});

const CSV = "first_name,last_name,date_of_birth\nKid,Deletion,2017-06-01\nAmal,Deletion,2016-02-11";

/** notifications' side, in memory: the job's status and whether it may be retried. */
function fakeJobs() {
  const rows = new Map<string, { status: string; attempts: number; resumable: boolean }>();
  let n = 0;
  const port: JobsPort = {
    async startBackgroundJob() {
      const jobId = `bgj_aca2467del${letters(6)}${++n}`;
      rows.set(jobId, { status: "running", attempts: 1, resumable: true });
      return { jobId };
    },
    async updateBackgroundJob(req) {
      const r = rows.get(req.jobId)!;
      if (req.attempt !== undefined && req.attempt !== r.attempts) return { attempts: r.attempts };
      if (r.status === "running" && req.status) r.status = req.status;
      if (req.resumable === false) r.resumable = false;
      return { attempts: r.attempts };
    },
  };
  return { port, rows };
}

/** people's stored rows for a job (its input and its checkpoint), read as the academy. */
async function stored(jobId: string): Promise<number> {
  const rows = await withTenant(await peopleOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute<{ n: string }[]>(
      `SELECT count(*)::text AS n FROM job_inputs WHERE job_id = ? OR job_id = ?`,
      [jobId, `${jobId}.checkpoint`],
    ),
  );
  return Number(rows[0]?.n ?? 0);
}

/** Queue a job with the CSV as its input, into people's database. */
async function queued(port: JobsPort): Promise<string> {
  return queueJob({
    jobs: port,
    store: jobInputs,
    actor: { ...W.frontDesk, tenantID: W.tenantId },
    kind: "import",
    label: "Athlete import",
    total: 2,
    link: "/athletes",
    service: "people",
    op: "importAthletes",
    input: { csv: CSV },
    publish: async () => undefined,
  });
}

/** Run the job's first attempt with `handler` as the import. */
async function run(port: JobsPort, jobId: string, handler: JobHandler): Promise<void> {
  await runQueuedJob({
    jobs: port,
    store: jobInputs,
    actor: { ...W.frontDesk, tenantID: W.tenantId },
    jobId,
    attempt: 1,
    handlers: { importAthletes: handler },
  });
}

describe("ACA-2467: a queued job's input is deleted on completion, on failure and after 24 h", () => {
  it("completion deletes the input and its checkpoint", async () => {
    const { port, rows } = fakeJobs();
    const jobId = await queued(port);
    expect(await stored(jobId)).toBe(1);
    await run(port, jobId, async (body, progress) => {
      expect(JSON.parse(body)).toEqual({ csv: CSV });
      await progress.save({ line: 3, done: 2 }); // a checkpoint row exists while it runs
      expect(await stored(jobId)).toBe(2);
      return { link: "/athletes" };
    });
    expect(rows.get(jobId)?.status).toBe("done");
    expect(await stored(jobId)).toBe(0);
    expect(await jobInputs.get({ tenant: W.tenantId, job: jobId })).toBeUndefined();
  }, 120_000);

  it("failure deletes the input and its checkpoint, and the job is closed not resumable", async () => {
    const { port, rows } = fakeJobs();
    const jobId = await queued(port);
    await run(port, jobId, async (_body, progress) => {
      await progress.save({ line: 2, done: 0 });
      throw new JobFailure("0 of 2 rows were imported. Line 2: Pick a team.");
    });
    expect(rows.get(jobId)).toMatchObject({ status: "failed", resumable: false });
    expect(await stored(jobId)).toBe(0);

    // An unexpected error fails it the same way.
    const other = await queued(port);
    await run(port, other, async (body) => {
      JSON.parse(`${body}<not json`); // a SyntaxError that quotes the input
      return {};
    });
    expect(rows.get(other)).toMatchObject({ status: "failed", resumable: false });
    expect(await stored(other)).toBe(0);
  }, 120_000);

  it("the hourly sweep purges an orphan once it is 24 hours old, and keeps a fresh one", async () => {
    const orphan = { tenant: W.tenantId, job: `bgj_aca2467orph${letters(8)}` };
    const fresh = { tenant: W.tenantId, job: `bgj_aca2467fresh${letters(8)}` };
    for (const key of [orphan, fresh])
      await jobInputs.set(key, {
        op: "importAthletes",
        body: JSON.stringify({ csv: CSV }),
        actor: W.frontDesk,
        attempt: 1,
      });
    // The worker died and nothing finished the job: only the sweep removes its input.
    await withTenant(await peopleOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE job_inputs SET updated_at = now() - interval '24 hours 1 minute' WHERE job_id = ?`,
        [orphan.job],
      ),
    );
    expect(await stored(orphan.job)).toBe(1);
    const swept = await people.sweepPeopleJobInputs();
    expect(swept.deleted).toBeGreaterThanOrEqual(1);
    expect(await stored(orphan.job)).toBe(0);
    // Under a day old: kept (the job may still be running).
    expect(await stored(fresh.job)).toBe(1);
    await jobInputs.delete(fresh);
    expect(await stored(fresh.job)).toBe(0);
  }, 120_000);
});

describe("ACA-2467: no input in a log line", () => {
  it("an error inside a job is logged by its name and code, never its message", () => {
    let parse: unknown;
    try {
      JSON.parse(`{"csv":"Kid,Deletion,2017-06-01"`);
    } catch (e) {
      parse = e;
    }
    expect(String((parse as Error).message)).not.toBe(""); // the message may quote the input…
    expect(JSON.stringify(errorShape(parse))).not.toContain("Deletion"); // …the log line never does
    expect(errorShape(parse)).toEqual({ error: "SyntaxError" });
  });

  it("a failed store statement names the table, the step and the SQLSTATE only", () => {
    const e = new JobInputStoreError("write", "23505");
    expect(e.message).toBe("job_inputs write failed (23505)");
    expect((e as { cause?: unknown }).cause).toBeUndefined();
    expect(errorShape(e)).toEqual({ error: "JobInputStoreError" });
  });
});
