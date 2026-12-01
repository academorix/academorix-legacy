import { ERROR_CODE_FIELD, errorCodeOf, JOB_CONFLICT_FIELD } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { coded } from "../errors";
import { authAs } from "../testing";
import {
  contentKey,
  EXPORT_SCANNING_UNAVAILABLE,
  failOnRunProblems,
  jobConflictError,
  JobFailure,
  queueJob,
  resumeQueuedJob,
  rowRun,
  runQueuedJob,
  storeExportFile,
  type ExportFilesPort,
  type JobInputRecord,
  type JobInputStore,
  type JobProgress,
  type JobsPort,
} from "../queued-jobs";

/*
 * V2 / V3 on the shared queued-job runner, with a fake notifications port and an in-memory stash
 * (no Pub/Sub under `encore test`): a worker that dies mid-import is resumed from its checkpoint
 * and writes every row exactly once; an older attempt that wakes up is fenced off; a conflict at
 * the start refuses the request with the running job's id; an export resumes with its stored file.
 */

const TENANT = "ten_00000000000000000000000001";

/** notifications' job rows, as the fake port keeps them. */
function fakeJobs() {
  const rows = new Map<
    string,
    {
      status: string;
      done: number;
      attempts: number;
      fileId: string | null;
      error: string | null;
      resumable?: boolean;
    }
  >();
  let n = 0;
  const keys = new Map<string, string>();
  const idemKeys = new Map<string, string>();
  const port: JobsPort = {
    async startBackgroundJob(req) {
      const first = req.idempotencyKey ? idemKeys.get(req.idempotencyKey) : undefined;
      if (first) return { jobId: first, replayed: true };
      const held = req.dedupeKey ? keys.get(req.dedupeKey) : undefined;
      if (held && rows.get(held)?.status === "running")
        return { jobId: held, conflict: { reason: "duplicate", jobId: held, own: true } };
      const jobId = `bgj_${++n}`;
      rows.set(jobId, { status: "running", done: 0, attempts: 1, fileId: null, error: null });
      if (req.dedupeKey) keys.set(req.dedupeKey, jobId);
      if (req.idempotencyKey) idemKeys.set(req.idempotencyKey, jobId);
      return { jobId };
    },
    async updateBackgroundJob(req) {
      const r = rows.get(req.jobId)!;
      if (req.releaseIdempotencyKey)
        for (const [k, v] of idemKeys) if (v === req.jobId) idemKeys.delete(k);
      if (req.attempt !== undefined && req.attempt !== r.attempts) return { attempts: r.attempts };
      if (r.status === "running") {
        if (req.done !== undefined) r.done = Math.max(r.done, req.done);
        if (req.status) r.status = req.status;
        if (req.error !== undefined) r.error = req.error;
        if (req.fileId !== undefined) r.fileId = req.fileId;
      }
      if (req.resumable === false) r.resumable = false;
      return { attempts: r.attempts };
    },
  };
  return { port, rows };
}

function fakeStore() {
  const m = new Map<string, JobInputRecord>();
  /** Every write, in order (what a checkpoint held after the row was deleted). */
  const writes: [string, JobInputRecord][] = [];
  const k = (key: { tenant: string; job: string }) => `${key.tenant}/${key.job}`;
  const store = {
    async get(key: { tenant: string; job: string }) {
      return m.get(k(key));
    },
    async set(key: { tenant: string; job: string }, v: JobInputRecord) {
      m.set(k(key), structuredClone(v));
      writes.push([k(key), structuredClone(v)]);
    },
    async delete(...keys: { tenant: string; job: string }[]) {
      let d = 0;
      for (const key of keys) if (m.delete(k(key))) d++;
      return d;
    },
  } as unknown as JobInputStore;
  return { store, m, writes };
}

const actor = { ...authAs({ tenantID: TENANT }), tenantID: TENANT };

/** A per-row import over `lines`, the way the importers loop (rows already written are invalid). */
function importer(written: number[], lines: number[], gate?: { at: number; wait: Promise<void> }) {
  return async (_body: string, progress: JobProgress) => {
    const valid = lines.filter((l) => !written.includes(l));
    const rows = rowRun(progress, valid.length);
    for (const line of lines) {
      const stillValid = !written.includes(line);
      if (rows.run.finishedEarlier(line, stillValid)) continue;
      if (!stillValid) continue;
      await rows.step(rows.run.begin(line), false);
      if (gate && line === gate.at) await gate.wait; // the worker "dies" here, mid-row
      written.push(line);
      await rows.step(line === 7 ? rows.run.problem(line, "Pick a team") : rows.run.imported(line));
    }
    failOnRunProblems(rows.run);
    return { link: "/athletes" };
  };
}

describe("V2: a lost worker resumes from its checkpoint", () => {
  it("writes every row once, fences the old attempt and keeps the failure for a retry", async () => {
    const { port, rows } = fakeJobs();
    const { store, m, writes } = fakeStore();
    const lines = Array.from({ length: 30 }, (_, i) => i + 2);
    const written: number[] = [];
    let wake!: () => void;
    const gate = { at: 15, wait: new Promise<void>((r) => (wake = r)) };

    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Athlete import",
      total: lines.length,
      link: "/athletes",
      service: "people",
      op: "importAthletes",
      input: { csv: "…" },
      publish: async () => undefined,
    });
    expect(m.get(`${TENANT}/${jobId}`)).toMatchObject({ op: "importAthletes", attempt: 0 });

    // Attempt 1 stops responding while writing line 15 (it is never awaited here).
    const first = runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      attempt: 1,
      handlers: { importAthletes: importer(written, lines, gate) },
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(written).toEqual(lines.slice(0, 13)); // lines 2–14

    // The sweeper moves the job on; a redelivery of attempt 1 does nothing.
    rows.get(jobId)!.attempts = 2;
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      attempt: 1,
      handlers: { importAthletes: importer(written, lines) },
    });
    // The resume reaches people through `background-job-resume`, as the stashed member.
    let ranAs: string | null = null;
    await resumeQueuedJob({
      service: "people",
      store,
      msg: { tenantId: TENANT, jobId, service: "people", attempt: 2 },
      run: async (as, req) => {
        ranAs = as.userID;
        await runQueuedJob({
          jobs: port,
          store,
          actor: { ...as, tenantID: TENANT },
          jobId: req.jobId,
          attempt: req.attempt,
          handlers: { importAthletes: importer(written, lines) },
        });
      },
    });
    expect(ranAs).toBe(actor.userID);
    // Another service's resume is ignored.
    await resumeQueuedJob({
      service: "tenancy",
      store,
      msg: { tenantId: TENANT, jobId, service: "people", attempt: 3 },
      run: async () => {
        throw new Error("must not run");
      },
    });

    // Every line written exactly once; line 7 reported, so the job failed with the summary.
    expect([...written].sort((a, b) => a - b)).toEqual(lines);
    expect(new Set(written).size).toBe(written.length);
    expect(rows.get(jobId)).toMatchObject({ status: "failed", attempts: 2 });
    expect(rows.get(jobId)!.error).toBe("29 of 30 rows were imported. Line 7: Pick a team.");
    // ACA-2467 (CTO, revised): a failed job keeps its input and checkpoint (at most a day) so
    // "Try again" can carry on; the job stays resumable.
    expect(rows.get(jobId)!.resumable).toBeUndefined();
    expect(m.get(`${TENANT}/${jobId}`)).toMatchObject({ op: "importAthletes", attempt: 2 });
    const cp = `${TENANT}/${jobId}.checkpoint`;
    const kept = m.get(cp);
    expect(JSON.parse(kept!.body)).toMatchObject({ attempt: 2, at: { line: 31, done: 29 } });

    // The first attempt wakes up mid-row (the row's own idempotency key makes that write a
    // no-op in a real import), then learns it was superseded and stops: it neither finishes the
    // job nor overwrites the newer attempt's checkpoint.
    const before = writes.length;
    wake();
    await first;
    expect(rows.get(jobId)).toMatchObject({ status: "failed", attempts: 2 });
    expect(m.get(cp)).toEqual(kept);
    expect(writes.slice(before).filter(([key]) => key === cp)).toEqual([]);
  });

  it("a failed job keeps its input for a retry; the retry that finishes deletes it (ACA-2467)", async () => {
    const { port, rows } = fakeJobs();
    const { store, m } = fakeStore();
    let fail = true;
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Staff import",
      total: 2,
      link: "/staff",
      service: "iam",
      op: "importStaff",
      input: { csv: "name\nHessa" },
      publish: async () => undefined,
    });
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: {
        importStaff: async (_body, progress) => {
          await progress.save({ line: 2 });
          throw new Error("boom");
        },
      },
    });
    expect(rows.get(jobId)).toMatchObject({ status: "failed" });
    expect(rows.get(jobId)!.resumable).toBeUndefined();
    expect([...m.keys()].filter((key) => key.includes(jobId)).sort()).toEqual([
      `${TENANT}/${jobId}`,
      `${TENANT}/${jobId}.checkpoint`,
    ]);

    // "Try again": notifications moves the job to attempt 2 and the service resumes it.
    const r = rows.get(jobId)!;
    r.status = "running";
    r.attempts = 2;
    fail = false;
    await resumeQueuedJob({
      service: "iam",
      store,
      msg: { tenantId: TENANT, jobId, service: "iam", attempt: 2 },
      run: (as, req) =>
        runQueuedJob({
          jobs: port,
          store,
          actor: { ...as, tenantID: TENANT },
          jobId: req.jobId,
          attempt: req.attempt,
          handlers: {
            importStaff: async (_body, progress) => {
              expect(progress.resumed).toEqual({ line: 2 }); // carries on from the checkpoint
              if (fail) throw new Error("boom");
              return { link: "/staff" };
            },
          },
        }),
    });
    expect(rows.get(jobId)!.status).toBe("done");
    expect([...m.keys()].filter((key) => key.includes(jobId))).toEqual([]);
  });

  it("a discarded job's input and checkpoint are deleted, and nothing runs (ACA-2467)", async () => {
    const { port, rows } = fakeJobs();
    const { store, m } = fakeStore();
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Guardian import",
      total: 2,
      link: "/guardians",
      service: "people",
      op: "importGuardians",
      input: { csv: "first_name\nDina" },
      publish: async () => undefined,
    });
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: {
        importGuardians: async (_body, progress) => {
          await progress.save({ line: 2 });
          throw new JobFailure("Line 2: Add an email or a phone.");
        },
      },
    });
    expect(rows.get(jobId)!.status).toBe("failed");
    expect([...m.keys()].filter((key) => key.includes(jobId))).toHaveLength(2);
    // Another service's discard leaves it alone.
    await resumeQueuedJob({
      service: "tenancy",
      store,
      msg: { tenantId: TENANT, jobId, service: "people", attempt: 1, discard: true },
      run: async () => {
        throw new Error("must not run");
      },
    });
    expect([...m.keys()].filter((key) => key.includes(jobId))).toHaveLength(2);
    await resumeQueuedJob({
      service: "people",
      store,
      msg: { tenantId: TENANT, jobId, service: "people", attempt: 1, discard: true },
      run: async () => {
        throw new Error("a discard never runs the job");
      },
    });
    expect([...m.keys()].filter((key) => key.includes(jobId))).toEqual([]);
  });

  it("an input whose handler this service doesn't have is deleted with the failure", async () => {
    const { port, rows } = fakeJobs();
    const { store, m } = fakeStore();
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Old import",
      total: 1,
      link: null,
      service: "people",
      op: "retiredOp",
      input: {},
      publish: async () => undefined,
    });
    await runQueuedJob({ jobs: port, store, actor, jobId, handlers: {} });
    expect(rows.get(jobId)).toMatchObject({ status: "failed" });
    expect([...m.keys()].filter((key) => key.includes(jobId))).toEqual([]);
  });

  it("a finished job's input and checkpoint leave the stash", async () => {
    const { port, rows } = fakeJobs();
    const { store, m } = fakeStore();
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Team import",
      total: 3,
      link: "/teams",
      service: "tenancy",
      op: "importTeams",
      input: {},
      publish: async () => undefined,
    });
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: { importTeams: importer([], [2, 3, 4]) },
    });
    expect(rows.get(jobId)!.status).toBe("done");
    expect([...m.keys()].filter((k) => k.includes(jobId))).toEqual([]);
  });

  it("two deliveries of the same attempt at once: the lease lets one run, the job finishes done", async () => {
    const { port, rows } = fakeJobs();
    const { store, m } = fakeStore();
    // The durable store's lease (job-inputs.ts): the attempt moves forward in one step.
    const leased = {
      ...store,
      async lease(key: { tenant: string; job: string }, v: JobInputRecord & { attempt: number }) {
        const held = m.get(`${key.tenant}/${key.job}`);
        if (held && (held.attempt ?? 0) >= v.attempt) return false;
        m.set(`${key.tenant}/${key.job}`, structuredClone(v));
        return true;
      },
    } as JobInputStore;
    const jobId = await queueJob({
      jobs: port,
      store: leased,
      actor,
      kind: "import",
      label: "Athlete import",
      total: 30,
      link: "/athletes",
      service: "people",
      op: "importAthletes",
      input: {},
      publish: async () => undefined,
    });
    const lines = Array.from({ length: 30 }, (_, i) => i + 2).filter((l) => l !== 7);
    const written: number[] = [];
    let runs = 0;
    const handler = importer(written, lines);
    const run = () =>
      runQueuedJob({
        jobs: port,
        store: leased,
        actor,
        jobId,
        attempt: 1,
        handlers: {
          importAthletes: (body, progress) => {
            runs += 1;
            return handler(body, progress);
          },
        },
      });
    // The queued message and the worker's direct call both read attempt 0 before either writes.
    await Promise.all([run(), run(), run()]);
    expect(runs).toBe(1);
    expect([...written].sort((a, b) => a - b)).toEqual(lines);
    expect(rows.get(jobId)!.status).toBe("done");
    expect([...m.keys()].filter((k) => k.includes(jobId))).toEqual([]);
  });

  it("an export resumed after its file was stored finishes with that file", async () => {
    const { port, rows } = fakeJobs();
    const { store } = fakeStore();
    let stored = 0;
    const files: ExportFilesPort = {
      async storeGenerated() {
        stored++;
        return { file: { id: `fil_${stored}`, status: "clean" } };
      },
      async fileInfo(req) {
        return { files: req.fileIds.map((id) => ({ id, status: "clean" })) };
      },
    };
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "export",
      label: "Report export",
      total: null,
      link: null,
      service: "reports",
      op: "exportReport",
      input: {},
      publish: async () => undefined,
    });
    let wake!: () => void;
    const asleep = new Promise<void>((r) => (wake = r));
    let dies = true;
    const handler = async (_b: string, progress: JobProgress) => {
      const fileId = await storeExportFile(
        files,
        jobId,
        { filename: "r.csv", contentType: "text/csv", content: "a,b\n" },
        progress,
      );
      if (dies) await asleep; // stops responding before the finish
      return { fileId };
    };
    const first = runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: { exportReport: handler },
    });
    await new Promise((r) => setTimeout(r, 20));
    rows.get(jobId)!.attempts = 2;
    dies = false;
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      attempt: 2,
      handlers: { exportReport: handler },
    });
    expect(stored).toBe(1);
    expect(rows.get(jobId)).toMatchObject({ status: "done", fileId: "fil_1" });
    wake();
    await first; // the old attempt's finish is fenced off
    expect(rows.get(jobId)).toMatchObject({ status: "done", fileId: "fil_1" });
  });

  it("an export where no virus scanner is configured fails in its own words, with no file and no retry (ACA-2223)", async () => {
    const { port, rows } = fakeJobs();
    const { store } = fakeStore();
    let calls = 0;
    const files: ExportFilesPort = {
      async storeGenerated() {
        calls++;
        throw coded.failedPrecondition(
          "files_scanning_unavailable",
          "Uploads aren't available yet. You can carry on without one.",
        );
      },
      async fileInfo() {
        throw new Error("never asked: nothing was stored");
      },
    };
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "export",
      label: "Report export",
      total: null,
      link: null,
      service: "reports",
      op: "exportReport",
      input: {},
      publish: async () => undefined,
    });
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: {
        exportReport: async (_b: string, progress: JobProgress) => ({
          fileId: await storeExportFile(
            files,
            jobId,
            { filename: "r.csv", contentType: "text/csv", content: "a,b\n" },
            progress,
          ),
        }),
      },
    });
    expect(calls).toBe(1);
    expect(rows.get(jobId)).toMatchObject({
      status: "failed",
      fileId: null,
      error: EXPORT_SCANNING_UNAVAILABLE,
    });
    expect(EXPORT_SCANNING_UNAVAILABLE).not.toMatch(/upload/i);
  });

  it("an input that is gone fails the resume without a retry", async () => {
    const { port, rows } = fakeJobs();
    const { store } = fakeStore();
    const { jobId } = await port.startBackgroundJob({
      kind: "import",
      label: "x",
      total: 1,
      link: null,
    });
    rows.get(jobId)!.attempts = 2;
    await runQueuedJob({ jobs: port, store, actor, jobId, attempt: 2, handlers: {} });
    expect(rows.get(jobId)).toMatchObject({ status: "failed" });
  });
});

describe("V3: a refused start", () => {
  it("answers the stable code and, for the member's own job, its id", async () => {
    const { port } = fakeJobs();
    const { store } = fakeStore();
    const input = {
      jobs: port,
      store,
      actor,
      kind: "import" as const,
      label: "Athlete import",
      total: 40,
      link: "/athletes",
      service: "people",
      op: "importAthletes",
      input: {},
      dedupeKey: `importAthletes:${contentKey("same file")}`,
      publish: async () => undefined,
    };
    const first = await queueJob(input);
    const refused = await queueJob(input).then(
      () => null,
      (e: unknown) => e as { code: string; details: unknown },
    );
    if (!refused) throw new Error("the second start was not refused");
    expect(refused.code).toBe("already_exists");
    expect(errorCodeOf(refused.details)).toBe("job_already_running");
    expect((refused.details as { fields: unknown[] }).fields).toContainEqual({
      field: JOB_CONFLICT_FIELD,
      message: first,
    });
  });

  it("a failed queueing lets go of the idempotency key: the retry opens a new job", async () => {
    const { port, rows } = fakeJobs();
    const { store, m } = fakeStore();
    const input = {
      jobs: port,
      store,
      actor,
      kind: "import" as const,
      label: "Athlete import",
      total: 40,
      link: "/athletes",
      service: "people",
      op: "importAthletes",
      input: {},
      idempotencyKey: "client-key-1",
    };
    // The publish fails: nothing will ever run the job, which is closed failed.
    const failed = await queueJob({
      ...input,
      publish: async () => {
        throw new Error("publish down");
      },
    }).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(failed?.message).toBe("publish down");
    const dead = [...rows.keys()][0]!;
    expect(rows.get(dead)).toMatchObject({ status: "failed" });
    // ACA-2467: what was stored for the dead job is deleted with it.
    expect([...m.keys()].filter((key) => key.endsWith(`/${dead}`))).toEqual([]);
    // The client's retry with the same key opens a NEW job, not the dead one.
    const retry = await queueJob({ ...input, publish: async () => undefined });
    expect(retry).not.toBe(dead);
    // And once queued, the same key is the same job again.
    expect(await queueJob({ ...input, publish: async () => undefined })).toBe(retry);
  });

  it("a lock held by someone else names no job", () => {
    const e = jobConflictError({ reason: "locked", jobId: "bgj_9", own: false });
    expect(e.code).toBe("failed_precondition");
    expect((e.details as { fields: { field: string }[] }).fields.map((f) => f.field)).toEqual([
      ERROR_CODE_FIELD,
    ]);
  });

  it("content keys are stable and never carry the content", () => {
    expect(contentKey("a,b\n1,2")).toBe(contentKey("a,b\n1,2"));
    expect(contentKey("a,b\n1,2")).not.toBe(contentKey("a,b\n1,3"));
    expect(contentKey("Layla Hassan")).not.toContain("Layla");
    expect(contentKey("x")).toMatch(/^[0-9a-f]{40}$/);
    expect(() => failOnRunProblems(rowRun({ resumed: null } as JobProgress, 1).run)).not.toThrow();
    expect(new JobFailure("x")).toBeInstanceOf(Error);
  });
});
