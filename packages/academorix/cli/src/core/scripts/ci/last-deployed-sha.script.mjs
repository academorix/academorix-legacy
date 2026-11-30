#!/usr/bin/env node
/*
 * The base a push should diff from: the head SHA of the last run of ONE workflow on ONE branch that really deployed.
 *
 * Why (cbc6fc6270:docs/plans/runway-switches-spec-2026-11-17.md section 0.1, "H1"): `github.event.before` is the previous tip of
 * the branch, not the previous DEPLOY. With affected-only deploys a pending run that a newer run replaced, or a run
 * whose web / docs leg failed, would lose work that "deploy every unit" used to make up. Diffing from the last
 * fully deployed SHA re-reaches whatever was lost, so the plan only ever WIDENS.
 *
 *   node packages/academorix/cli/bin/academorix.mjs ci last-deployed-sha --workflow <file.yml> --ref <branch> --head <sha> --fallback <rev>
 *        [--job-prefix "deploy "] [--limit 30] [--github-output]
 *
 * A run counts when it is a completed push run of the workflow on the branch, did not end cancelled or failed,
 * and has at least one job whose name starts with the prefix, every such job having concluded `success`
 * (so a run whose deploy jobs were all skipped, or any of them failed, cancelled or skipped, never counts).
 * Newest first, the first counting run wins; its SHA is used only when it is an ancestor of --head.
 *
 * Stdout: the chosen SHA and nothing else. Step outputs (--github-output): `base` and `source`
 * (`last-deployed` or `fallback`). Stderr: one short line, never a token or an API body.
 * It uses the `gh` CLI (GH_TOKEN and GITHUB_REPOSITORY from the environment) and NEVER exits non-zero because of an
 * API problem: any failure, no counting run, or a SHA that is not an ancestor gives --fallback with source
 * `fallback`. Exit 2 is for a wrong command line only.
 *
 * Exports `pickBase` (pure) and `findBase` / `main` (the runner and the ancestry check are injectable).
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { writeGithubOutputs } from "./changed-files.script.mjs";

const DEFAULT_PREFIX = "deploy ";
const DEFAULT_LIMIT = 30;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/i;

/** True when the run is one that deployed everything it set out to. */
function deployedFully(run, jobs, prefix) {
  if (typeof run.conclusion === "string" && run.conclusion !== "" && run.conclusion !== "success")
    return false;
  const mine = (jobs ?? []).filter((j) => String(j?.name ?? "").startsWith(prefix));
  return mine.length > 0 && mine.every((j) => j.conclusion === "success");
}

/**
 * Choose the base. Pure.
 * @param {object} p
 * @param {Array<{ id: number|string, head_sha: string, conclusion?: string|null }>} p.runs completed push runs, newest first
 * @param {Record<string, Array<{ name: string, conclusion: string|null }>> | Map | ((id) => Array)} p.jobsByRun
 *   run id -> jobs (an object, a Map, or a function that may fetch lazily and throw)
 * @param {(sha: string) => boolean} p.isAncestor whether the SHA is an ancestor of the head being planned
 * @param {string} p.fallback used when nothing counts
 * @param {string} [p.jobPrefix] deploy jobs are the ones whose name starts with this
 * @returns {{ base: string, source: "last-deployed"|"fallback" }}
 */
export function pickBase({
  runs = [],
  jobsByRun = {},
  isAncestor,
  fallback,
  jobPrefix = DEFAULT_PREFIX,
} = {}) {
  const jobsOf =
    typeof jobsByRun === "function"
      ? jobsByRun
      : jobsByRun instanceof Map
        ? (id) => jobsByRun.get(id) ?? jobsByRun.get(String(id))
        : (id) => jobsByRun[id];
  for (const run of runs ?? []) {
    if (!run || !SHA.test(String(run.head_sha ?? ""))) continue;
    if (!deployedFully(run, jobsOf(run.id), jobPrefix)) continue;
    // The newest run that deployed is the one that counts; if it is not behind the head, do not look further.
    return isAncestor(run.head_sha)
      ? { base: run.head_sha, source: "last-deployed" }
      : { base: fallback, source: "fallback" };
  }
  return { base: fallback, source: "fallback" };
}

// ---------------------------------------------------------------------------------------------
// The gh CLI and git, behind small injectable functions

/** Run `gh <args>` and return its parsed JSON; throws a short message (never the body) on any failure. */
export function ghJson(args, runner) {
  const r = runner(args);
  if (!r || r.status !== 0) throw new Error(`gh api failed (exit ${r?.status ?? "none"})`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Error("gh api answered something that is not JSON");
  }
}

/** The real runner: spawnSync of gh with the caller's environment (GH_TOKEN). */
export const spawnGh = (args) =>
  spawnSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: process.env });

/** The real ancestry check: `git merge-base --is-ancestor <sha> <head>` (exit 0 = yes; anything else = no). */
export const gitIsAncestor = (head, cwd = process.cwd()) => {
  const check = (sha) =>
    spawnSync("git", ["merge-base", "--is-ancestor", sha, head], { cwd, encoding: "utf8" })
      .status === 0;
  return check;
};

/**
 * Find the base for one workflow, branch and head. Never throws: any problem is the fallback.
 * @returns {{ base: string, source: "last-deployed"|"fallback", note: string }}
 */
export function findBase({
  workflow,
  ref,
  head,
  fallback,
  jobPrefix = DEFAULT_PREFIX,
  limit = DEFAULT_LIMIT,
  repo,
  runner = spawnGh,
  isAncestor = gitIsAncestor(head),
}) {
  const fall = (note) => ({ base: fallback, source: "fallback", note });
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return fall("GITHUB_REPOSITORY is not set");
  try {
    const runsUrl =
      `repos/${repo}/actions/workflows/${workflow}/runs` +
      `?branch=${encodeURIComponent(ref)}&event=push&status=completed&per_page=${limit}`;
    const runs = ghJson(["api", runsUrl], runner)?.workflow_runs;
    if (!Array.isArray(runs) || runs.length === 0) return fall("no completed run found");
    const cache = new Map();
    const jobsOf = (id) => {
      if (!cache.has(id))
        cache.set(
          id,
          ghJson(["api", `repos/${repo}/actions/runs/${id}/jobs?per_page=100`], runner)?.jobs ?? [],
        );
      return cache.get(id);
    };
    const picked = pickBase({ runs, jobsByRun: jobsOf, isAncestor, fallback, jobPrefix });
    return {
      ...picked,
      note:
        picked.source === "last-deployed"
          ? "the last fully deployed run"
          : "no usable deployed run that is behind the head",
    };
  } catch (e) {
    return fall(String(e?.message ?? e).split("\n")[0]);
  }
}

// ---------------------------------------------------------------------------------------------
// CLI

const USAGE =
  'usage: last-deployed-sha.mjs --workflow <file.yml> --ref <branch> --head <sha> --fallback <rev> [--job-prefix "deploy "] [--limit 30] [--github-output]';

/**
 * The command line. Returns the exit code; writes the SHA (only) with `out`.
 * @param {string[]} argv
 * @param {object} [io] injectable pieces for the tests
 */
export function main(
  argv,
  {
    runner = spawnGh,
    isAncestor,
    env = process.env,
    out = (s) => process.stdout.write(s),
    err = (s) => process.stderr.write(s),
    writeOutputs = writeGithubOutputs,
  } = {},
) {
  const usage = (message) => {
    err(`${message}\n${USAGE}\n`);
    return 2;
  };
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        workflow: { type: "string" },
        ref: { type: "string" },
        head: { type: "string" },
        fallback: { type: "string" },
        "job-prefix": { type: "string" },
        limit: { type: "string" },
        "github-output": { type: "boolean" },
      },
      strict: true,
    }));
  } catch (e) {
    return usage(String(e.message));
  }
  const workflow = (values.workflow ?? "").replace(/^\.github\/workflows\//, "");
  if (!/^[\w.-]+\.ya?ml$/.test(workflow)) return usage("--workflow must be a workflow file name");
  if (!values.ref) return usage("--ref is required");
  if (!values.head || values.head.startsWith("-")) return usage("--head must be a revision");
  if (!values.fallback || values.fallback.startsWith("-"))
    return usage("--fallback must be a revision");
  const limit = values.limit === undefined ? DEFAULT_LIMIT : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return usage("--limit must be a whole number from 1 to 100");

  const found = findBase({
    workflow,
    ref: values.ref,
    head: values.head,
    fallback: values.fallback,
    jobPrefix: values["job-prefix"] ?? DEFAULT_PREFIX,
    limit,
    repo: env.GITHUB_REPOSITORY,
    runner,
    isAncestor: isAncestor ?? gitIsAncestor(values.head),
  });
  out(`${found.base}\n`);
  err(`last-deployed-sha: ${found.source} (${found.note})\n`);
  if (values["github-output"]) {
    try {
      writeOutputs({ base: found.base, source: found.source });
    } catch (e) {
      // A value the outputs file refuses (a control character in --fallback) is a caller mistake.
      return usage(`cannot write the step outputs: ${String(e.message).split("\n")[0]}`);
    }
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
