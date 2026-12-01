#!/usr/bin/env node
/*
 * ACA-2112: how many GitHub-hosted runner minutes a workflow run (or every run of one commit) used.
 *
 * GitHub bills each hosted job on its own, rounded UP to the whole minute, from the moment it starts on the runner
 * to its end (queueing is free), times the OS multiplier of a private repository (Linux 1, Windows 2, macOS 10).
 * Jobs on our own runners (self-hosted, any label of ours) are free and listed apart. Every attempt of a run counts:
 * a re-run is billed again.
 *
 *   node packages/academorix/cli/bin/academorix.mjs ci hosted-minutes --run <run id> [--run <run id> ...]   one or more workflow runs
 *   node packages/academorix/cli/bin/academorix.mjs ci hosted-minutes --sha <commit sha>                     every workflow run of that head commit
 *   node packages/academorix/cli/bin/academorix.mjs ci hosted-minutes --pr <number>                          every run of the pull request's head
 *   options: --repo <owner/name> (default $GITHUB_REPOSITORY, else the gh default), --json (machine-readable)
 *
 * Read-only: it only calls `gh api` GETs. Locally `gh auth login` is enough; in a workflow set GH_TOKEN to
 * ${{ github.token }} with `actions: read` (and `pull-requests: read` for --pr).
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The labels GitHub's own runners answer to (the same pattern as prod-jobs-hosted.mjs). */
export const HOSTED_LABEL = /^(ubuntu|macos|windows)-[A-Za-z0-9.-]+$/;
/** Billing multipliers of a private repository's standard hosted runners. */
export const MULTIPLIER = { linux: 1, windows: 2, macos: 10 };

/**
 * Whether a job (an item of the jobs API) ran on a GitHub-hosted runner: GitHub's own runner group, or (for a job
 * without a group yet) only hosted labels and no self-hosted label.
 * @param {{ labels?: string[], runner_group_name?: string | null, runner_name?: string | null }} job
 */
export function isHosted(job) {
  const labels = job.labels ?? [];
  if (labels.includes("self-hosted")) return false;
  if (job.runner_group_name) return job.runner_group_name === "GitHub Actions";
  if (job.runner_name && /^GitHub Actions \d+$/.test(job.runner_name)) return true;
  return labels.length > 0 && labels.every((l) => HOSTED_LABEL.test(l));
}

/** The job's OS for the multiplier, from its labels. */
export function jobOs(job) {
  const l = (job.labels ?? []).join(" ").toLowerCase();
  if (/\bmacos\b|macos-/.test(l)) return "macos";
  if (/\bwindows\b|windows-/.test(l)) return "windows";
  return "linux";
}

/** Billed minutes of one job: started to completed, rounded up to the whole minute; 0 when it never ran. */
export function jobMinutes(job) {
  if (!job.started_at || !job.completed_at) return 0;
  const ms = Date.parse(job.completed_at) - Date.parse(job.started_at);
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.ceil(ms / 60_000);
}

/**
 * Sum the hosted minutes of `jobs` (each may carry `run_id` and `run_attempt`).
 * @returns {{ hosted: { name: string, os: string, minutes: number, billed: number }[], selfHosted: number,
 *   minutes: number, billed: number, byOs: Record<string, number> }}
 */
export function summarize(jobs) {
  const hosted = [];
  let selfHosted = 0;
  for (const job of jobs) {
    if (job.conclusion === "skipped") continue;
    if (!isHosted(job)) {
      if (jobMinutes(job) > 0) selfHosted++;
      continue;
    }
    const minutes = jobMinutes(job);
    if (minutes === 0) continue;
    const os = jobOs(job);
    hosted.push({
      name: job.name,
      run: job.run_id,
      attempt: job.run_attempt,
      os,
      minutes,
      billed: minutes * MULTIPLIER[os],
    });
  }
  const byOs = {};
  for (const j of hosted) byOs[j.os] = (byOs[j.os] ?? 0) + j.minutes;
  return {
    hosted,
    selfHosted,
    minutes: hosted.reduce((s, j) => s + j.minutes, 0),
    billed: hosted.reduce((s, j) => s + j.billed, 0),
    byOs,
  };
}

/** `gh api` as a function of its arguments (replaced in the tests). Returns stdout. */
export const ghApi = (args) =>
  execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** Every job of every attempt of a run. */
export function runJobs(repo, runId, gh = ghApi) {
  if (!/^\d+$/.test(String(runId))) throw new Error(`not a run id: ${runId}`);
  const out = gh([
    "--paginate",
    `repos/${repo}/actions/runs/${runId}/jobs?filter=all&per_page=100`,
    "--jq",
    ".jobs[] | tojson",
  ]);
  return out
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

/** The ids of every workflow run of a head commit. */
export function runsOfSha(repo, sha, gh = ghApi) {
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error(`not a commit sha: ${sha}`);
  return gh([
    "--paginate",
    `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`,
    "--jq",
    ".workflow_runs[].id",
  ])
    .split("\n")
    .filter(Boolean);
}

export function prHead(repo, number, gh = ghApi) {
  if (!/^\d+$/.test(String(number))) throw new Error(`not a pull request number: ${number}`);
  return gh([`repos/${repo}/pulls/${number}`, "--jq", ".head.sha"]).trim();
}

function parseArgs(argv) {
  const o = { runs: [], sha: undefined, pr: undefined, repo: undefined, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--run") o.runs.push(argv[++i]);
    else if (a === "--sha") o.sha = argv[++i];
    else if (a === "--pr") o.pr = argv[++i];
    else if (a === "--repo") o.repo = argv[++i];
    else if (a === "--json") o.json = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!o.runs.length && !o.sha && !o.pr)
    throw new Error("give --run <id>, --sha <sha> or --pr <number>");
  return o;
}

/** The whole report for parsed arguments (exported for the tests). */
export function report(argv, gh = ghApi, env = process.env) {
  const o = parseArgs(argv);
  const repo =
    o.repo ?? env.GITHUB_REPOSITORY ?? gh(["repos/{owner}/{repo}", "--jq", ".full_name"]).trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`not a repository: ${repo}`);
  const sha = o.sha ?? (o.pr ? prHead(repo, o.pr, gh) : undefined);
  const runs = [...o.runs, ...(sha ? runsOfSha(repo, sha, gh) : [])];
  const jobs = runs.flatMap((r) => runJobs(repo, r, gh));
  return { repo, sha, runs, ...summarize(jobs) };
}

function main() {
  let r;
  try {
    r = report(process.argv.slice(2));
  } catch (e) {
    console.error(`hosted-minutes: ${e.message}`);
    process.exit(2);
  }
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(r, null, 2));
    return;
  }
  for (const j of [...r.hosted].sort((a, b) => b.billed - a.billed))
    console.log(
      `${String(j.billed).padStart(5)}  ${j.name} (run ${j.run}, attempt ${j.attempt}, ${j.os})`,
    );
  const os = Object.entries(r.byOs)
    .map(([k, v]) => `${k} ${v}`)
    .join(", ");
  console.log(
    `hosted: ${r.hosted.length} jobs, ${r.minutes} min (${os || "none"}), billed ${r.billed} min; ` +
      `${r.selfHosted} jobs on our own runners (free); ${r.runs.length} run(s) of ${r.repo}${r.sha ? ` at ${r.sha}` : ""}`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
