import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { JobInputStoreError } from "#lib/job-inputs";
import {
  errorShape,
  JobFailure,
  queueJob,
  resumeQueuedJob,
  runQueuedJob,
  type JobHandler,
  type JobsPort,
} from "#lib/queued-jobs";
import { jobInputs } from "../actions/job-inputs.action";
import { getOrm as peopleOrm } from "../../../database/orm";
import { buildTestWorld, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * ACA-2467, the CTO's deletion condition (revised), on people's real `job_inputs` table (RLS
 * ENABLE + FORCE, migration 21) through the shared runner: a queued job's input — an import's CSV
 * rows, names and dates of birth — is deleted when the job completes; after a failure it is kept
 * (resumable) for "Try again" and deleted by the first of a retry that completes, the member's
 * Discard, or the hourly sweep once it is 24 hours old. notifications is a fake port here (its
 * discard endpoint is tested in notifications/background-jobs.test.ts; the runner's own tests
 * cover its fencing); the store is the one people's endpoints use.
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

/** Run the job's attempt (1 by default) with `handler` as the import. */
async function run(port: JobsPort, jobId: string, handler: JobHandler, attempt = 1): Promise<void> {
  await runQueuedJob({
    jobs: port,
    store: jobInputs,
    actor: { ...W.frontDesk, tenantID: W.tenantId },
    jobId,
    attempt,
    handlers: { importAthletes: handler },
  });
}

/** A failed job: one row saved, then the import stops. */
async function failedJob(port: JobsPort): Promise<string> {
  const jobId = await queued(port);
  await run(port, jobId, async (_body, progress) => {
    await progress.save({ line: 2, done: 0 });
    throw new JobFailure("0 of 2 rows were imported. Line 2: Pick a team.");
  });
  return jobId;
}

describe("ACA-2467: a queued job's input is deleted on completion; a failure keeps it for a day", () => {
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

  it("failure keeps the input and checkpoint, and the job stays resumable for Try again", async () => {
    const { port, rows } = fakeJobs();
    const jobId = await failedJob(port);
    expect(rows.get(jobId)).toMatchObject({ status: "failed", resumable: true });
    expect(await stored(jobId)).toBe(2);
    expect(await jobInputs.get({ tenant: W.tenantId, job: jobId })).toMatchObject({
      op: "importAthletes",
      attempt: 1,
    });
  }, 120_000);

  it("a retry that completes deletes the input and its checkpoint", async () => {
    const { port, rows } = fakeJobs();
    const jobId = await failedJob(port);
    // "Try again": notifications moves the job on to attempt 2 and publishes the resume.
    rows.set(jobId, { status: "running", attempts: 2, resumable: true });
    await resumeQueuedJob({
      service: "people",
      store: jobInputs,
      msg: { tenantId: W.tenantId, jobId, service: "people", attempt: 2 },
      run: (as, req) =>
        run(
          port,
          req.jobId,
          async (body, progress) => {
            expect(JSON.parse(body)).toEqual({ csv: CSV });
            expect(progress.resumed).toEqual({ line: 2, done: 0 }); // from the checkpoint
            return { link: "/athletes" };
          },
          req.attempt,
        ),
    });
    expect(rows.get(jobId)?.status).toBe("done");
    expect(await stored(jobId)).toBe(0);
  }, 120_000);

  it("Discard deletes the input and its checkpoint, and runs nothing", async () => {
    const { port } = fakeJobs();
    const jobId = await failedJob(port);
    expect(await stored(jobId)).toBe(2);
    // What notifications' discard endpoint publishes (`background-job-resume` with `discard`).
    await resumeQueuedJob({
      service: "people",
      store: jobInputs,
      msg: { tenantId: W.tenantId, jobId, service: "people", attempt: 1, discard: true },
      run: async () => {
        throw new Error("a discard never runs the job");
      },
    });
    expect(await stored(jobId)).toBe(0);
  }, 120_000);

  it("the hourly sweep purges a failed job's input 24 hours on, and keeps a fresh one", async () => {
    const { port } = fakeJobs();
    const jobId = await failedJob(port);
    expect(await stored(jobId)).toBe(2);
    // Nobody pressed Try again or Discard: a day after the failure the sweep deletes both rows.
    await withTenant(await peopleOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE job_inputs SET updated_at = now() - interval '24 hours 1 minute'
          WHERE job_id = ? OR job_id = ?`,
        [jobId, `${jobId}.checkpoint`],
      ),
    );
    // Past its day it already reads as gone, before the sweep runs.
    expect(await jobInputs.get({ tenant: W.tenantId, job: jobId })).toBeUndefined();
    expect((await people.sweepPeopleJobInputs()).deleted).toBeGreaterThanOrEqual(2);
    expect(await stored(jobId)).toBe(0);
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

describe("the attempt lease on the real table (r7: two runners of one attempt)", () => {
  it("of two runners of the same attempt at once, one runs the import; the job finishes done", async () => {
    const { port, rows } = fakeJobs();
    const jobId = await queued(port);
    let runs = 0;
    const handler: JobHandler = async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 200));
      return { link: "/athletes" };
    };
    await Promise.all([run(port, jobId, handler), run(port, jobId, handler)]);
    expect(runs).toBe(1);
    expect(rows.get(jobId)?.status).toBe("done");
    expect(await stored(jobId)).toBe(0);
  }, 120_000);

  it("the lease moves the attempt forward only", async () => {
    const { port } = fakeJobs();
    const jobId = await queued(port);
    const key = { tenant: W.tenantId, job: jobId };
    const input = { op: "importAthletes", body: JSON.stringify({ csv: CSV }), attempt: 1 };
    const [a, b] = await Promise.all([jobInputs.lease(key, input), jobInputs.lease(key, input)]);
    expect([a, b].sort()).toEqual([false, true]);
    expect(await jobInputs.lease(key, { ...input, attempt: 1 })).toBe(false);
    expect(await jobInputs.lease(key, { ...input, attempt: 2 })).toBe(true);
    expect(await jobInputs.get(key)).toMatchObject({ attempt: 2 });
    await jobInputs.delete(key);
  }, 120_000);
});

describe("ACA-2467: no input in a log line or an error", () => {
  it("a statement the database refuses throws without the input", async () => {
    // A NUL byte is refused by Postgres; the driver's own error quotes the statement with its
    // parameters (the CSV), and the store must not pass that on.
    const thrown = await jobInputs
      .set(
        { tenant: W.tenantId, job: `bgj_aca2467nul${letters(8)}` },
        { op: "importAthletes", body: `{"csv":"Kid,Deletion,2017-06-01\u0000"}\u0000`, attempt: 0 },
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(thrown).toBeInstanceOf(JobInputStoreError);
    expect(String((thrown as Error).message)).toMatch(/^job_inputs write failed/);
    expect(JSON.stringify(thrown)).not.toContain("Deletion");
    expect(String((thrown as Error).stack)).not.toContain("Deletion");
  }, 120_000);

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
