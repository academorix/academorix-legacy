import { describe, expect, it, vi } from "vitest";

import {
  errorShape,
  queueJob,
  runQueuedJob,
  type JobInputRecord,
  type JobInputStore,
  type JobsPort,
} from "../queued-jobs";
import { authAs } from "../testing";

/*
 * ACA-2467: a queued job's input (an import's CSV rows: names, dates of birth, contacts) never
 * reaches a log line or an error the member or an operator sees. The logger is captured here
 * (`vi.mock` is hoisted above the imports) and every way the runner logs is driven with errors
 * whose messages quote the input — a handler's `JSON.parse` error, a store that fails mid-job, a
 * notifications call that fails — then every captured line and every error the job records is
 * searched for it.
 */

const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock("encore.dev/log", () => {
  const capture =
    (level: string) =>
    (...args: unknown[]) => {
      logged.push([level, ...args]);
    };
  return {
    default: { info: capture("info"), warn: capture("warn"), error: capture("error") },
    info: capture("info"),
    warn: capture("warn"),
    error: capture("error"),
    debug: capture("debug"),
    trace: capture("trace"),
  };
});

const TENANT = "ten_00000000000000000000000001";
const actor = { ...authAs({ tenantID: TENANT }), tenantID: TENANT };
/** A row of the input no log or error may ever carry. */
const SECRET = "Mariam Al-Secret,2016-04-09,mariam.secret@example.com";
const CSV = `first_name,date_of_birth,email\n${SECRET}`;

/** notifications in memory; with `failUpdates`, a progress update throws an error quoting the input. */
function fakeJobs(failUpdates = false) {
  const rows = new Map<string, { status: string; attempts: number; error: string | null }>();
  let n = 0;
  const port: JobsPort = {
    async startBackgroundJob() {
      const jobId = `bgj_log${++n}`;
      rows.set(jobId, { status: "running", attempts: 1, error: null });
      return { jobId };
    },
    async updateBackgroundJob(req) {
      if (failUpdates && req.done !== undefined) throw new Error(`update refused: ${SECRET}`);
      const r = rows.get(req.jobId)!;
      if (req.status) r.status = req.status;
      if (req.error !== undefined) r.error = req.error;
      return { attempts: r.attempts };
    },
  };
  return { port, rows };
}

/** A store whose checkpoint writes fail with a driver-style error quoting the statement. */
function fakeStore(failCheckpoints = false) {
  const m = new Map<string, JobInputRecord>();
  const k = (key: { tenant: string; job: string }) => `${key.tenant}/${key.job}`;
  const store: JobInputStore = {
    async get(key) {
      return m.get(k(key));
    },
    async set(key, v) {
      if (failCheckpoints && key.job.endsWith(".checkpoint"))
        throw new Error(`insert into job_inputs values ('${v.body}') - deadlock detected`);
      m.set(k(key), structuredClone(v));
    },
    async delete(...keys) {
      for (const key of keys) m.delete(k(key));
    },
  };
  return { store, m };
}

/** Everything the logger received, as one string. */
const allLogged = () => JSON.stringify(logged);

describe("ACA-2467: no input in a log line or an error", () => {
  it("a handler error that quotes the input is logged by its name only", async () => {
    logged.length = 0;
    const { port, rows } = fakeJobs();
    const { store } = fakeStore();
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Athlete import",
      total: 1,
      link: "/athletes",
      service: "people",
      op: "importAthletes",
      input: { csv: CSV },
      publish: async () => undefined,
    });
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: {
        importAthletes: async (body) => {
          JSON.parse(`${body}${SECRET}`); // a SyntaxError whose message quotes the input
          return {};
        },
      },
    });
    expect(rows.get(jobId)).toMatchObject({ status: "failed" });
    expect(logged.length).toBeGreaterThan(0); // the failure was logged…
    expect(allLogged()).toContain("SyntaxError");
    expect(allLogged()).not.toContain("Mariam"); // …without the input
    expect(rows.get(jobId)!.error).not.toContain("Mariam");
  });

  it("a store or notifications failure mid-job is logged without the input", async () => {
    logged.length = 0;
    const { port, rows } = fakeJobs(true);
    const { store } = fakeStore(true);
    const jobId = await queueJob({
      jobs: port,
      store,
      actor,
      kind: "import",
      label: "Guardian import",
      total: 30,
      link: "/guardians",
      service: "people",
      op: "importGuardians",
      input: { csv: CSV },
      publish: async () => undefined,
    });
    await runQueuedJob({
      jobs: port,
      store,
      actor,
      jobId,
      handlers: {
        importGuardians: async (_body, progress) => {
          await progress.save({ line: 2, row: SECRET }); // the write fails, quoting it
          await progress.report(30, "rows"); // the update fails, quoting it
          return { link: "/guardians" };
        },
      },
    });
    expect(rows.get(jobId)).toMatchObject({ status: "done" });
    expect(allLogged()).toContain("checkpoint not saved");
    expect(allLogged()).toContain("progress not recorded");
    expect(allLogged()).not.toContain("Mariam");
  });

  it("an error's shape carries no message", () => {
    const e = new Error(`bad row ${SECRET}`);
    expect(JSON.stringify(errorShape(e))).not.toContain("Mariam");
    expect(errorShape(Object.assign(e, { code: "23505" }))).toEqual({
      error: "Error",
      code: "23505",
    });
    expect(errorShape(SECRET)).toEqual({ error: "string" });
  });
});
