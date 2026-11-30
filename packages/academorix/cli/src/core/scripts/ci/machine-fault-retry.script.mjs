#!/usr/bin/env node
/*
 * One automatic retry of a job that failed with a LISTED machine fault (owner, 18 Nov 2026: "factory OK").
 * Called by .github/workflows/machine-fault-retry.yml when a ci, backend or e2e run completes.
 *
 *   node packages/academorix/cli/bin/academorix.mjs ci machine-fault-retry <run-id>
 *
 * On a first attempt that failed: if at least one failed job's log matches a fault in packages/academorix/cli/src/config/ci/machine-faults.json, the
 * run's failed jobs are re-run ONCE with a single call (POST /actions/runs/{id}/rerun-failed-jobs). GitHub starts one
 * new attempt for all of them; per-job re-runs cannot be stacked (the second call is refused while the first attempt
 * runs), so one call is the only way every machine-fault job gets its retry. A real failure in the same run runs
 * again with them, is named as real in the summary, and its second result is final. A run whose failures match no
 * listed fault is never re-run. On a later attempt nothing is re-run; the results are logged. Every decision goes to
 * the job summary (GITHUB_STEP_SUMMARY) with the job, the fault and the result.
 * Needs GITHUB_TOKEN (actions: write) and GITHUB_REPOSITORY. DRY_RUN=1 logs without re-running.
 */
import { readFileSync, appendFileSync } from "node:fs";

/** The fault list, with each pattern compiled. */
export function loadFaults(
  path = new URL("../../../config/ci/machine-faults.json", import.meta.url),
) {
  const { faults } = JSON.parse(readFileSync(path, "utf8"));
  return faults.map((f) => ({
    ...f,
    re: new RegExp(f.pattern),
    unlessRe: f.unless ? new RegExp(f.unless) : null,
  }));
}

/** The first listed fault the log shows, or null. A fault whose `unless` also matches (a test failed) does not count. */
export function matchFault(log, faults) {
  for (const f of faults) if (f.re.test(log) && !f.unlessRe?.test(log)) return f;
  return null;
}

/**
 * What to do with one completed run. Pure: takes the run's attempt and its failed jobs (with their logs), returns
 * the decisions. Only attempt 1 is ever retried, so a job is retried at most once.
 */
export function decide(attempt, failedJobs, faults) {
  return failedJobs.map((j) => {
    const fault = matchFault(j.log ?? "", faults);
    if (attempt > 1) return { job: j, fault, action: "log-result" };
    return { job: j, fault, action: fault ? "retry" : "real-failure" };
  });
}

async function ghFetch(path, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      ...init.headers,
    },
  });
  if (!res.ok && res.status !== 302)
    throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${await res.text()}`);
  return res;
}

/**
 * One completed run: decide, re-run at most once (one call for the whole run), and return the summary lines.
 * `gh(path, init)` is the GitHub API call (stubbed in the tests).
 */
/** Every job of one attempt, page by page (a page holds at most 100). */
async function attemptJobs(gh, runId, attempt) {
  const all = [];
  for (let page = 1; ; page++) {
    const { jobs } = await (
      await gh(`/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100&page=${page}`)
    ).json();
    all.push(...jobs);
    if (jobs.length < 100) return all;
  }
}

export async function retryRun(runId, { gh, faults, dryRun = false }) {
  const run = await (await gh(`/actions/runs/${runId}`)).json();
  const jobs = await attemptJobs(gh, runId, run.run_attempt);
  const failed = jobs.filter((j) => j.conclusion === "failure");
  for (const j of failed) j.log = await (await gh(`/actions/jobs/${j.id}/logs`)).text();
  const decisions = decide(run.run_attempt, failed, faults);
  const lines = [
    `### Machine-fault retry: ${run.name} #${run.run_number}, attempt ${run.run_attempt} (${run.html_url})`,
    "",
  ];
  if (!decisions.length) lines.push("No failed job.");
  const faultJobs = decisions.filter((d) => d.action === "retry");
  if (faultJobs.length) {
    if (!dryRun) await gh(`/actions/runs/${runId}/rerun-failed-jobs`, { method: "POST" });
    lines.push(
      `Re-ran the run's failed jobs once (one call), because ${faultJobs.length} failed with a listed machine fault:`,
    );
  }
  for (const d of decisions) {
    const what = d.fault ? `${d.fault.id} (${d.fault.what})` : "no listed machine fault";
    if (d.action === "retry") {
      lines.push(`- machine fault, retried once: \`${d.job.name}\` (job ${d.job.id}): ${what}`);
    } else if (d.action === "real-failure") {
      lines.push(
        faultJobs.length
          ? `- REAL failure, ran again with them; its second result is final: \`${d.job.name}\` (job ${d.job.id})`
          : `- REAL failure, not retried: \`${d.job.name}\` (job ${d.job.id})`,
      );
    } else {
      lines.push(
        `- result after the retry: \`${d.job.name}\` failed again (job ${d.job.id}): ${what}. A second failure is real.`,
      );
    }
  }
  let red = false;
  if (run.run_attempt > 1) {
    const ok = jobs
      .filter((j) => j.conclusion === "success" && j.run_attempt === run.run_attempt)
      .map((j) => `\`${j.name}\``);
    if (ok.length) lines.push(`- result after the retry: passed: ${ok.join(", ")}`);
    // A job that failed on the first attempt with NO listed fault and passed now is flaky: say so and end red,
    // so a pass on the second run never hides a real failure.
    const before = (await attemptJobs(gh, runId, run.run_attempt - 1)).filter(
      (j) => j.conclusion === "failure",
    );
    for (const b of before) {
      const now = jobs.find((j) => j.name === b.name);
      if (!now || now.conclusion !== "success") continue;
      const log = await (await gh(`/actions/jobs/${b.id}/logs`)).text();
      if (matchFault(log, faults)) continue;
      lines.push(
        `- passed only on its second run, no machine fault: flaky: \`${b.name}\` (job ${b.id})`,
      );
      red = true;
    }
  }
  return { lines, red };
}

async function main() {
  const runId = process.argv[2];
  if (!runId || !process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY)
    throw new Error(
      "usage: GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo machine-fault-retry.mjs <run-id>",
    );
  const { lines, red } = await retryRun(runId, {
    gh: ghFetch,
    faults: loadFaults(),
    dryRun: process.env.DRY_RUN === "1",
  });
  const out = lines.join("\n") + "\n";
  process.stdout.write(out);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
  if (red) {
    console.error("A job passed only on its second run without a listed machine fault: flaky.");
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
