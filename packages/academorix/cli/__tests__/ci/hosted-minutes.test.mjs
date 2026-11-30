// ACA-2112: hosted-minutes.mjs sums GitHub-hosted job minutes, each job rounded up, self-hosted jobs apart.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isHosted,
  jobMinutes,
  jobOs,
  report,
  summarize,
} from "../../src/core/scripts/ci/hosted-minutes.script.mjs";

const at = (m, s = 0) => new Date(Date.UTC(2026, 10, 23, 11, m, s)).toISOString();
const job = (name, from, to, extra = {}) => ({
  name,
  conclusion: "success",
  started_at: from,
  completed_at: to,
  labels: ["ubuntu-latest"],
  runner_group_name: "GitHub Actions",
  runner_name: "GitHub Actions 12",
  run_id: 1,
  run_attempt: 1,
  ...extra,
});
const ours = {
  labels: ["academorix-ci"],
  runner_group_name: "Default",
  runner_name: "academorix-ci-b2-1",
};

test("a job is billed from start to end, rounded up to the whole minute", () => {
  assert.equal(jobMinutes(job("a", at(0), at(0, 1))), 1);
  assert.equal(jobMinutes(job("a", at(0), at(1))), 1);
  assert.equal(jobMinutes(job("a", at(0), at(1, 1))), 2);
  assert.equal(jobMinutes(job("a", at(0), at(12, 56))), 13);
  assert.equal(jobMinutes(job("a", null, null)), 0);
  assert.equal(jobMinutes(job("a", at(5), at(5))), 0);
});

test("hosted: GitHub's runner group or hosted labels only; ours never", () => {
  assert.equal(isHosted(job("a", at(0), at(1))), true);
  assert.equal(isHosted(job("a", at(0), at(1), ours)), false);
  assert.equal(isHosted({ labels: ["self-hosted", "ubuntu-latest"] }), false);
  assert.equal(isHosted({ labels: ["ubuntu-24.04"] }), true);
  assert.equal(isHosted({ labels: ["academorix-ci"] }), false);
  assert.equal(isHosted({ labels: [], runner_name: "GitHub Actions 3" }), true);
  assert.equal(jobOs({ labels: ["macos-15"] }), "macos");
  assert.equal(jobOs({ labels: ["windows-latest"] }), "windows");
  assert.equal(jobOs({ labels: ["ubuntu-latest"] }), "linux");
});

test("summarize: hosted minutes with OS multipliers; skipped and self-hosted jobs not billed", () => {
  const s = summarize([
    job("e2e console (1/4)", at(0), at(8, 30)), // 9
    job("e2e a11y", at(0), at(3, 33)), // 4
    job("desktop", at(0), at(2), { labels: ["macos-15"] }), // 2 x 10
    job("encore test (1/9)", at(0), at(10), ours), // free
    job("deploy", null, null, { conclusion: "skipped" }),
  ]);
  assert.equal(s.minutes, 15);
  assert.equal(s.billed, 9 + 4 + 20);
  assert.deepEqual(s.byOs, { linux: 13, macos: 2 });
  assert.equal(s.selfHosted, 1);
  assert.deepEqual(
    s.hosted.map((j) => j.name),
    ["e2e console (1/4)", "e2e a11y", "desktop"],
  );
});

test("report: --sha reads every run of the commit, every attempt, with read-only gh api calls", () => {
  const calls = [];
  const gh = (args) => {
    calls.push(args.join(" "));
    const path = args.find((a) => a.startsWith("repos/"));
    if (path.startsWith("repos/o/r/actions/runs?head_sha=")) return "11\n22\n";
    if (path === "repos/o/r/actions/runs/11/jobs?filter=all&per_page=100")
      return `${JSON.stringify(job("x", at(0), at(4, 1), { run_id: 11 }))}\n`;
    if (path === "repos/o/r/actions/runs/22/jobs?filter=all&per_page=100")
      return [
        JSON.stringify(job("y", at(0), at(1), { run_id: 22 })),
        JSON.stringify(job("y", at(0), at(2), { run_id: 22, run_attempt: 2 })),
        JSON.stringify(job("z", at(0), at(9), { ...ours, run_id: 22 })),
      ].join("\n");
    throw new Error(`unexpected ${path}`);
  };
  const r = report(["--sha", "8da6229bfb598993222d6a92e6e7c6e6e00c0c19", "--repo", "o/r"], gh, {});
  assert.deepEqual(r.runs, ["11", "22"]);
  assert.equal(r.minutes, 5 + 1 + 2);
  assert.equal(r.selfHosted, 1);
  // Only GETs: no -X / --method / -f anywhere.
  for (const c of calls)
    assert.doesNotMatch(c, /(^|\s)(-X|--method|-f|-F|--field|--raw-field)(\s|$)/);
});

test("report: --pr reads the head sha; --run takes ids only; the repository comes from GITHUB_REPOSITORY", () => {
  const gh = (args) => {
    const path = args.find((a) => a.startsWith("repos/"));
    if (path === "repos/o/r/pulls/1009") return "abc1234\n";
    if (path.startsWith("repos/o/r/actions/runs?head_sha=abc1234")) return "";
    if (path === "repos/o/r/actions/runs/5/jobs?filter=all&per_page=100") return "";
    throw new Error(`unexpected ${path}`);
  };
  assert.equal(report(["--pr", "1009"], gh, { GITHUB_REPOSITORY: "o/r" }).sha, "abc1234");
  assert.equal(report(["--run", "5"], gh, { GITHUB_REPOSITORY: "o/r" }).minutes, 0);
  assert.throws(() => report(["--run", "5;rm"], gh, { GITHUB_REPOSITORY: "o/r" }), /not a run id/);
  assert.throws(() => report([], gh, { GITHUB_REPOSITORY: "o/r" }), /give --run/);
});
