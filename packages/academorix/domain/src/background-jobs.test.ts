import { describe, expect, it } from "vitest";

import {
  applyJobPatch,
  importRowsSummary,
  isStaleJob,
  JOB_STALE_MS,
  jobPercent,
} from "./background-jobs";
import { deepLinkFor } from "./notifications";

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
