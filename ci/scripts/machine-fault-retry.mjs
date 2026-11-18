#!/usr/bin/env node
/*
 * One automatic retry of a job that failed with a LISTED machine fault (owner, 18 Nov 2026: "factory OK").
 * Called by .github/workflows/machine-fault-retry.yml when a ci, backend or e2e run completes.
 *
 *   node ci/scripts/machine-fault-retry.mjs <run-id>
 *
 * On a first attempt that failed: every failed job whose log matches a fault in ci/machine-faults.json is re-run
 * once (POST /actions/jobs/{id}/rerun); a failed job that matches nothing is left alone (it is a real failure).
 * On a later attempt: nothing is re-run; the result of the retried jobs is logged. Every decision goes to the job
 * summary (GITHUB_STEP_SUMMARY) with the job, the fault and the result.
 * Needs GITHUB_TOKEN (actions: write) and GITHUB_REPOSITORY. DRY_RUN=1 logs without re-running.
 */
import { readFileSync, appendFileSync } from "node:fs";

/** The fault list, with each pattern compiled. */
export function loadFaults(path = new URL("../machine-faults.json", import.meta.url)) {
  const { faults } = JSON.parse(readFileSync(path, "utf8"));
  return faults.map((f) => ({ ...f, re: new RegExp(f.pattern) }));
}

/** The first listed fault the log shows, or null. */
export function matchFault(log, faults) {
  for (const f of faults) if (f.re.test(log)) return f;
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

async function gh(path, init = {}) {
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

async function main() {
  const runId = process.argv[2];
  if (!runId || !process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY)
    throw new Error(
      "usage: GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo machine-fault-retry.mjs <run-id>",
    );
  const run = await (await gh(`/actions/runs/${runId}`)).json();
  const jobs = (
    await (await gh(`/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`)).json()
  ).jobs;
  const failed = jobs.filter((j) => j.conclusion === "failure");
  for (const j of failed) j.log = await (await gh(`/actions/jobs/${j.id}/logs`)).text();
  const decisions = decide(run.run_attempt, failed, loadFaults());
  const lines = [
    `### Machine-fault retry: ${run.name} #${run.run_number}, attempt ${run.run_attempt} (${run.html_url})`,
    "",
  ];
  if (!decisions.length) lines.push("No failed job.");
  for (const d of decisions) {
    const what = d.fault ? `${d.fault.id} (${d.fault.what})` : "no listed machine fault";
    if (d.action === "retry") {
      if (process.env.DRY_RUN !== "1")
        await gh(`/actions/jobs/${d.job.id}/rerun`, { method: "POST" });
      lines.push(`- RETRIED once: \`${d.job.name}\` (job ${d.job.id}): ${what}`);
    } else if (d.action === "real-failure") {
      lines.push(`- not retried, a real failure: \`${d.job.name}\` (job ${d.job.id}): ${what}`);
    } else {
      lines.push(
        `- result after the retry: \`${d.job.name}\` failed again (job ${d.job.id}): ${what}. A second failure is real.`,
      );
    }
  }
  if (run.run_attempt > 1) {
    const ok = jobs
      .filter((j) => j.conclusion === "success" && j.run_attempt === run.run_attempt)
      .map((j) => `\`${j.name}\``);
    if (ok.length) lines.push(`- result after the retry: passed: ${ok.join(", ")}`);
  }
  const out = lines.join("\n") + "\n";
  process.stdout.write(out);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
