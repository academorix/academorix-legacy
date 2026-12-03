#!/usr/bin/env node
/*
 * The deploy runner (CI trim t5c, FIG-88; CTO security ruling and land order option 3, 1 Dec 2026;
 * apps/academorix/docs/src/internal/runbooks/ci.md §0 "The deploy runner").
 *
 * Every deploy job runs on ONE runner, named on ONE line: the `deploy-runner` output of the box gate
 * (.github/workflows/box-gate.yml, job `box-gate`, `outputs.deploy-runner`). A deploy job says
 * `runs-on: ${{ needs.box-gate.outputs.deploy-runner }}` and needs the `box-gate` job directly.
 *
 * The line has two states, and only two:
 *   - `ubuntu-latest`: GitHub-hosted, as before t5c (the state this land ships);
 *   - `acx-deploy`: the dedicated, ephemeral deploy runner on box 2 (`--ephemeral`, one job per
 *     registration, its own service user, no sudo). The switch is a separate one-line pull request,
 *     landed after the owner registered the runner and a dry dispatch showed it picks a job up.
 *
 * In BOTH states, this module refuses:
 *   - a deploy job (DEPLOY_RUNNER_JOBS) that doesn't take the line, doesn't need box-gate directly, or
 *     binds no GitHub Environment (deploy secrets come only from the development / staging /
 *     production Environments, so only a job bound to one gets them);
 *   - any OTHER job that takes the line or names `acx-deploy` anywhere in its runs-on (a label, a
 *     group, a matrix value): no test, e2e, scan, pull-request or Dependabot job may reach it;
 *   - a workflow holding a deploy job that a pull request, a merge queue, a chained run or a comment
 *     can start (pull_request, pull_request_target, merge_group, workflow_run, workflow_call, issue_comment, …), or
 *     whose push branches could match a Dependabot / Renovate branch (a glob, branches-ignore, or a
 *     `dependabot/` / `renovate/` name).
 *
 * Usage: node packages/academorix/cli/src/core/scripts/ci/deploy-runner.script.mjs
 *        (exit 1 and one line per violation)
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** The dedicated, ephemeral deploy runner's only label (registered with --no-default-labels). */
export const DEPLOY_LABEL = "acx-deploy";
/** The line's two states: GitHub-hosted today, the dedicated runner after the switch pull request. */
export const DEPLOY_RUNNER_STATES = Object.freeze(["ubuntu-latest", DEPLOY_LABEL]);
/** The state this land ships (the switch pull request changes the line in box-gate.yml and this pin). */
export const DEPLOY_RUNNER_TODAY = "ubuntu-latest";
/** What a deploy job writes as its runs-on. */
export const DEPLOY_RUNNER_EXPR = "${{ needs.box-gate.outputs.deploy-runner }}";
/** The box gate's reusable workflow, which holds the line. */
export const BOX_GATE_FILE = "box-gate.yml";
const BOX_GATE_USES = `./.github/workflows/${BOX_GATE_FILE}`;

/**
 * The jobs that take the line, as "<file> <job>": every deploy and release job that holds a deploy
 * credential, except the desktop builds (they sign on macOS and Windows, so they stay GitHub-hosted).
 */
export const DEPLOY_RUNNER_JOBS = Object.freeze([
  "backend.yml deploy",
  "desktop-release.yml publish",
  "frontends.yml deploy",
  "frontends.yml edge",
  "infra-platform.yml deploy-production",
  "infra-platform.yml deploy-staging",
  "release.yml mobile-build",
  "selfhost-release.yml release",
]);

/** The GitHub Environments a deploy job may bind (where the deploy secrets live). */
export const DEPLOY_ENVIRONMENTS = Object.freeze([
  "dev",
  "staging",
  "production",
  "mobile-production",
  "desktop-staging",
  "desktop-production",
]);

/** Events that can start a run without a human choosing the ref on a protected branch. */
const UNSAFE_EVENTS = [
  "pull_request",
  "pull_request_target",
  "pull_request_review",
  "pull_request_review_comment",
  "merge_group",
  "workflow_run",
  "issue_comment",
  "issues",
  "discussion",
  "discussion_comment",
  "repository_dispatch",
  "workflow_call",
];

const LINE_RX = /^\$\{\{\s*needs\.([A-Za-z0-9_-]+)\.outputs\.deploy-runner\s*\}\}$/;

/** The workflow's events, whatever form `on` takes. */
export function eventsOf(wf) {
  const on = wf?.on ?? wf?.true; // `on:` can parse as the boolean key true
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  return Object.keys(on ?? {});
}

/** Every workflow in `dir`, parsed, as [file, workflow] sorted by file. */
export function loadWorkflows(dir) {
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => [f, parse(readFileSync(join(dir, f), "utf8")) ?? {}]);
}

/** The line's value in box-gate.yml, and what is wrong with how it is exposed (empty when fine). */
export function readDeployRunner(workflows) {
  const problems = [];
  const g = workflows.find(([f]) => f === BOX_GATE_FILE)?.[1];
  if (!g) return { value: null, problems: [`${BOX_GATE_FILE} is missing`] };
  const exposed = g.on?.workflow_call?.outputs?.["deploy-runner"]?.value;
  if (String(exposed ?? "").replace(/\s+/g, "") !== "${{jobs.box-gate.outputs.deploy-runner}}")
    problems.push(
      `${BOX_GATE_FILE}: on.workflow_call.outputs.deploy-runner.value must be \${{ jobs.box-gate.outputs.deploy-runner }}`,
    );
  const value = g.jobs?.["box-gate"]?.outputs?.["deploy-runner"];
  if (typeof value !== "string" || !DEPLOY_RUNNER_STATES.includes(value))
    problems.push(
      `${BOX_GATE_FILE}: jobs.box-gate.outputs.deploy-runner is ${JSON.stringify(value)}, not one literal of ${DEPLOY_RUNNER_STATES.join(" / ")}`,
    );
  return { value: typeof value === "string" ? value : null, problems };
}

/** Does this job take the deploy runner line (through a box-gate job it needs directly)? */
export function takesLine(wf, job) {
  const m = LINE_RX.exec(String(job?.["runs-on"] ?? "").trim());
  if (!m) return false;
  const gate = wf.jobs?.[m[1]];
  return gate?.uses === BOX_GATE_USES && [].concat(job.needs ?? []).includes(m[1]);
}

/** Everything a runs-on can name: labels, a group, matrix values. */
function runnerText(job) {
  return JSON.stringify({
    runsOn: job?.["runs-on"] ?? null,
    matrix: job?.strategy?.matrix ?? null,
  });
}

/** The literal environment names an `environment:` can resolve to; null when one isn't a literal. */
export function environmentNames(env) {
  const name = env && typeof env === "object" ? env.name : env;
  if (name == null) return [];
  const s = String(name).trim();
  if (!s) return [];
  if (!s.includes("${{")) return [s];
  const inner = /^\$\{\{([\s\S]*)\}\}$/.exec(s.trim());
  if (!inner) return null;
  // Every value of `a && 'x' || (b) == 'y' && 'z' || 'w'`: the literals that are a branch's result.
  const results = [...inner[1].matchAll(/&&\s*'([^']*)'|\|\|\s*'([^']*)'/g)].map(
    (m) => m[1] ?? m[2],
  );
  return results.length ? [...new Set(results)] : null;
}

/**
 * Every violation, as "<file> job <id>: <why>" (or "<file>: <why>"). `value` simulates the line's
 * state (default: the value in box-gate.yml), so a test can check both states.
 */
export function checkDeployRunner(workflows, { value } = {}) {
  const out = [];
  const read = readDeployRunner(workflows);
  out.push(...read.problems);
  const state = value ?? read.value;
  if (!DEPLOY_RUNNER_STATES.includes(state))
    out.push(
      `deploy runner state ${JSON.stringify(state)} is not one of ${DEPLOY_RUNNER_STATES.join(" / ")}`,
    );
  const taking = [];
  for (const [file, wf] of workflows)
    for (const [id, job] of Object.entries(wf.jobs ?? {})) {
      if (!job || typeof job !== "object") continue;
      const key = `${file} ${id}`;
      const listed = DEPLOY_RUNNER_JOBS.includes(key);
      if (takesLine(wf, job)) taking.push(key);
      if (listed) {
        if (String(job["runs-on"] ?? "").trim() !== DEPLOY_RUNNER_EXPR)
          out.push(`${file} job ${id}: a deploy job must say runs-on: ${DEPLOY_RUNNER_EXPR}`);
        else if (!takesLine(wf, job))
          out.push(`${file} job ${id}: needs the box-gate job (calling ${BOX_GATE_USES}) directly`);
        const names = environmentNames(job.environment);
        if (!names?.length)
          out.push(
            `${file} job ${id}: binds no GitHub Environment (its secrets come only from one)`,
          );
        else {
          const bad = names.filter((n) => !DEPLOY_ENVIRONMENTS.includes(n));
          if (bad.length)
            out.push(
              `${file} job ${id}: environment ${JSON.stringify(bad)} is not a deploy Environment`,
            );
        }
      } else {
        const t = runnerText(job);
        if (t.includes("deploy-runner"))
          out.push(`${file} job ${id}: takes the deploy runner line but is not a deploy job`);
        if (t.includes(DEPLOY_LABEL))
          out.push(`${file} job ${id}: names ${DEPLOY_LABEL} but is not a deploy job`);
      }
    }
  const all = new Set(
    workflows.flatMap(([f, wf]) => Object.keys(wf.jobs ?? {}).map((j) => `${f} ${j}`)),
  );
  for (const key of DEPLOY_RUNNER_JOBS)
    if (!all.has(key)) out.push(`${key}: the deploy job is missing`);

  // No pull request, merge queue, chained run or Dependabot / Renovate branch reaches a deploy job's workflow.
  const files = [...new Set(DEPLOY_RUNNER_JOBS.map((k) => k.split(" ")[0]))];
  for (const file of files) {
    const wf = workflows.find(([f]) => f === file)?.[1];
    if (!wf) continue;
    const on = wf.on ?? wf.true;
    for (const e of eventsOf(wf))
      if (UNSAFE_EVENTS.includes(e)) out.push(`${file}: on ${e} could start a deploy job`);
    const push = on && typeof on === "object" && !Array.isArray(on) ? on.push : undefined;
    if (eventsOf(wf).includes("push")) {
      if (push == null || (push.branches == null && push.tags == null))
        out.push(`${file}: on push with no branch or tag list (any branch, a Dependabot one too)`);
      if (push?.["branches-ignore"] != null)
        out.push(`${file}: on push branches-ignore (any other branch)`);
      for (const b of [].concat(push?.branches ?? []))
        if (/[*?[!]/.test(String(b)) || /^(dependabot|renovate)\//.test(String(b)))
          out.push(
            `${file}: push branch ${JSON.stringify(b)} could match a Dependabot / Renovate branch`,
          );
    }
  }

  // The simulated state: only the listed deploy jobs resolve to the dedicated runner.
  if (state === DEPLOY_LABEL)
    for (const key of taking)
      if (!DEPLOY_RUNNER_JOBS.includes(key)) out.push(`${key}: would run on ${DEPLOY_LABEL}`);
  return out;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(here, "..", "..", "..", "..", "..", "..", "..", ".github", "workflows");
  const v = checkDeployRunner(loadWorkflows(dir));
  for (const line of v) console.error(`::error::deploy runner (t5c): ${line}`);
  if (v.length) process.exit(1);
  console.log(
    `deploy-runner: ${DEPLOY_RUNNER_JOBS.length} deploy jobs on the one line; no other job reaches ${DEPLOY_LABEL}`,
  );
}
