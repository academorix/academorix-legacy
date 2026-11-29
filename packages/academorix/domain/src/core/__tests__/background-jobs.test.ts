import { describe, expect, it } from "vitest";

import {
  applyJobPatch,
  importRowsSummary,
  isRetryableJob,
  isStaleJob,
  JOB_MAX_ATTEMPTS,
  JOB_RESUME_AFTER_MS,
  JOB_RETRY_WINDOW_MS,
  JOB_STALE_MS,
  jobPercent,
  parseRowCheckpoint,
  ROW_PROBLEMS_KEPT,
  RowRun,
  sweepAction,
} from "../background-jobs";
import { deepLinkFor } from "../../comms/notifications";

const running = { status: "running" as const, done: 2, total: 10, error: null };

describe("applyJobPatch", () => {
  it("moves progress forward, never back or past total", () => {
    expect(applyJobPatch(running, { done: 5 })).toMatchObject({ done: 5, finished: false });
    expect(applyJobPatch(running, { done: 1 }).done).toBe(2);
    expect(applyJobPatch(running, { done: 40 }).done).toBe(10);
  });

  it("finishing fills the bar and reports the transition once", () => {
    const done = applyJobPatch(running, { status: "done" });
    expect(done).toMatchObject({ status: "done", done: 10, finished: true, error: null });
    expect(applyJobPatch({ ...running, ...done }, { status: "failed" })).toMatchObject({
      status: "done",
      finished: false,
    });
  });

  it("a failure keeps a bounded reason", () => {
    const f = applyJobPatch(running, { status: "failed", error: "x".repeat(500) });
    expect(f.status).toBe("failed");
    expect(f.error).toHaveLength(300);
    expect(applyJobPatch(running, { status: "failed" }).error).toBe("failed");
  });

  it("carries the step: set, kept when not reported, bounded", () => {
    expect(applyJobPatch(running, { step: "athletes" }).step).toBe("athletes");
    expect(applyJobPatch({ ...running, step: "athletes" }, { done: 3 }).step).toBe("athletes");
    expect(applyJobPatch(running, { step: "x".repeat(99) }).step).toHaveLength(40);
    expect(applyJobPatch(running, { done: 3 }).step).toBeNull();
  });

  it("an indeterminate job can learn its total", () => {
    expect(applyJobPatch({ ...running, total: null }, { total: 4, done: 9 }).done).toBe(4);
  });
});

describe("isStaleJob / jobPercent", () => {
  it("only a quiet running job is stale", () => {
    const now = new Date("2026-10-17T12:00:00Z");
    const old = new Date(now.getTime() - JOB_STALE_MS - 1);
    expect(isStaleJob({ status: "running", updatedAt: old }, now)).toBe(true);
    expect(isStaleJob({ status: "done", updatedAt: old }, now)).toBe(false);
    expect(isStaleJob({ status: "running", updatedAt: now }, now)).toBe(false);
  });

  it("percent is null when indeterminate, 100 when done", () => {
    expect(jobPercent({ status: "running", done: 3, total: 12 })).toBe(25);
    expect(jobPercent({ status: "running", done: 3, total: null })).toBeNull();
    expect(jobPercent({ status: "done", done: 0, total: null })).toBe(100);
  });
});

describe("job notification links", () => {
  it("open the job's own console path; anything else falls back home", () => {
    const link = (l: unknown) =>
      deepLinkFor({ category: "account", kind: "job_finished", data: { link: l } })?.console;
    expect(link("/athletes")).toBe("/athletes");
    expect(link("https://evil.example")).toBe("/");
    expect(link("//evil.example")).toBe("/");
    expect(link(null)).toBe("/");
  });
});

describe("importRowsSummary", () => {
  it("names each row that was not imported", () => {
    expect(
      importRowsSummary({
        done: 38,
        total: 40,
        problems: [
          { line: 14, reason: "This email is already invited." },
          { line: 20, reason: "Pick a team" },
        ],
      }),
    ).toBe(
      "38 of 40 rows were imported. Line 14: This email is already invited. Line 20: Pick a team.",
    );
  });

  it("stays within 300 characters and counts the rows that don't fit", () => {
    const problems = Array.from({ length: 30 }, (_, i) => ({
      line: i + 2,
      reason: "Something went wrong on our side. Run the import again to retry this row.",
    }));
    const s = importRowsSummary({ done: 10, total: 40, problems });
    expect(s.length).toBeLessThanOrEqual(300);
    expect(s).toMatch(/^10 of 40 rows were imported\. Line 2: /);
    expect(s).toMatch(/ and \d+ more rows\.$/);
  });
});

describe("importRowsSummary with rows beyond those kept", () => {
  it("counts the rows a resumed import no longer names", () => {
    expect(
      importRowsSummary({
        done: 5,
        total: 9,
        problems: [{ line: 3, reason: "Pick a team" }],
        more: 3,
      }),
    ).toBe("5 of 9 rows were imported. Line 3: Pick a team and 3 more rows.");
  });
});

describe("sweepAction (V2)", () => {
  const now = new Date("2026-11-12T10:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const job = (over: Partial<Parameters<typeof sweepAction>[0]> = {}) => ({
    status: "running",
    updatedAt: ago(0),
    resumable: true,
    attempts: 1,
    ...over,
  });

  it("leaves a job that was heard from recently", () => {
    expect(sweepAction(job({ updatedAt: ago(JOB_RESUME_AFTER_MS - 1) }), now)).toBeNull();
  });
  it("resumes a silent queued job while it has attempts left", () => {
    expect(sweepAction(job({ updatedAt: ago(JOB_RESUME_AFTER_MS + 1) }), now)).toBe("resume");
  });
  it("fails a silent queued job that ran out of attempts", () => {
    const out = sweepAction(
      job({ updatedAt: ago(JOB_RESUME_AFTER_MS + 1), attempts: JOB_MAX_ATTEMPTS }),
      now,
    );
    expect(out).toBe("fail");
  });
  it("fails an in-request job only once it is stale (nothing can resume it)", () => {
    const r = { resumable: false };
    expect(sweepAction(job({ ...r, updatedAt: ago(JOB_RESUME_AFTER_MS + 1) }), now)).toBeNull();
    expect(sweepAction(job({ ...r, updatedAt: ago(JOB_STALE_MS + 1) }), now)).toBe("fail");
  });
  it("never touches a finished job", () => {
    expect(
      sweepAction(job({ status: "failed", updatedAt: ago(JOB_STALE_MS * 4) }), now),
    ).toBeNull();
  });
});

describe("isRetryableJob (V2)", () => {
  const now = new Date("2026-11-12T10:00:00Z");
  const failed = {
    status: "failed",
    resumable: true,
    attempts: 1,
    finishedAt: new Date(now.getTime() - 60_000),
  };
  it("a failed queued job is retryable while its input is kept", () => {
    expect(isRetryableJob(failed, now)).toBe(true);
    const old = new Date(now.getTime() - JOB_RETRY_WINDOW_MS - 1);
    expect(isRetryableJob({ ...failed, finishedAt: old }, now)).toBe(false);
  });
  it("not when it ran in a request, has no attempts left, or did not fail", () => {
    expect(isRetryableJob({ ...failed, resumable: false }, now)).toBe(false);
    expect(isRetryableJob({ ...failed, attempts: JOB_MAX_ATTEMPTS }, now)).toBe(false);
    expect(isRetryableJob({ ...failed, status: "done" }, now)).toBe(false);
    expect(isRetryableJob({ ...failed, status: "running", finishedAt: null }, now)).toBe(false);
  });
});

describe("parseRowCheckpoint (V2)", () => {
  it("reads a saved checkpoint and refuses anything else", () => {
    const cp = { total: 4, line: 3, done: 1, failed: 1, problems: [], more: 0, inFlight: null };
    expect(parseRowCheckpoint(cp)).toEqual(cp);
    expect(parseRowCheckpoint(null)).toBeNull();
    expect(parseRowCheckpoint({ fileId: "fil_1" })).toBeNull();
    expect(parseRowCheckpoint({ ...cp, line: -1 })).toBeNull();
  });
  it("keeps only the first rows' reasons and counts the rest", () => {
    const problems = Array.from({ length: ROW_PROBLEMS_KEPT + 4 }, (_, i) => ({
      line: i + 2,
      reason: "x",
    }));
    const cp = parseRowCheckpoint({
      total: 99,
      line: 50,
      done: 0,
      failed: problems.length,
      problems,
      more: 1,
      inFlight: null,
    });
    expect(cp?.problems).toHaveLength(ROW_PROBLEMS_KEPT);
    expect(cp?.more).toBe(5);
  });
});

describe("RowRun (V2: a per-row import that resumes from its checkpoint)", () => {
  const rows = [
    { line: 2, valid: true },
    { line: 3, valid: true },
    { line: 4, valid: false },
    { line: 5, valid: true },
    { line: 6, valid: true },
  ];

  /** Runs the loop the importers run; `stopAt` simulates the worker dying while writing a row. */
  function drive(run: RowRun, valid: (line: number) => boolean, stopAt?: number) {
    let cp = run.checkpoint();
    const written: number[] = [];
    for (const r of rows) {
      if (run.finishedEarlier(r.line, valid(r.line))) continue;
      if (!valid(r.line)) continue;
      cp = run.begin(r.line);
      written.push(r.line);
      if (r.line === stopAt) return { cp, written, stopped: true };
      if (r.line === 5) cp = run.problem(r.line, "Pick a team");
      else cp = run.imported(r.line);
    }
    return { cp, written, stopped: false };
  }

  it("a fresh run counts what it did", () => {
    const run = new RowRun(4);
    const { cp, written } = drive(run, (l) => rows.find((r) => r.line === l)!.valid);
    expect(written).toEqual([2, 3, 5, 6]);
    expect(cp).toMatchObject({ total: 4, line: 6, done: 3, failed: 1, inFlight: null });
    expect(run.finished).toBe(4);
    expect(run.resumed).toBe(false);
  });

  it("a resume skips the finished rows and counts the row in flight once it reads as a duplicate", () => {
    const original = (l: number) => rows.find((r) => r.line === l)!.valid;
    const first = drive(new RowRun(4), original, 3);
    expect(first.stopped).toBe(true);
    expect(first.cp).toMatchObject({ line: 2, done: 1, inFlight: 3 });
    // Row 3 was written before the worker died: it now reads as a duplicate (invalid).
    const created = new Set([2, 3]);
    const afterCrash = (l: number) => original(l) && !created.has(l);
    const run = new RowRun(2, parseRowCheckpoint(JSON.parse(JSON.stringify(first.cp))));
    expect(run.resumed).toBe(true);
    const second = drive(run, afterCrash);
    expect(second.written).toEqual([5, 6]);
    expect(second.cp).toMatchObject({ total: 4, line: 6, done: 3, failed: 1, inFlight: null });
  });

  it("a row in flight that was never written runs again", () => {
    const original = (l: number) => rows.find((r) => r.line === l)!.valid;
    const first = drive(new RowRun(4), original, 3);
    const run = new RowRun(4, parseRowCheckpoint(first.cp));
    const second = drive(run, (l) => original(l) && l !== 2);
    expect(second.written).toEqual([3, 5, 6]);
    expect(second.cp).toMatchObject({ done: 3, failed: 1 });
  });

  it("keeps a bounded list of problems", () => {
    const run = new RowRun(100);
    for (let i = 0; i < ROW_PROBLEMS_KEPT + 3; i++) run.problem(i + 2, "bad");
    expect(run.problems).toHaveLength(ROW_PROBLEMS_KEPT);
    expect(run.more).toBe(3);
    expect(run.failed).toBe(ROW_PROBLEMS_KEPT + 3);
  });
});
