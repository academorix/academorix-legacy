#!/usr/bin/env node
/**
 * ACA-3968 (CTO ruling HIGH, 3 Dec): a production deploy never runs on a re-run.
 *
 * "Re-run failed jobs" keeps the earlier jobs' results, the owner's approval among them, so before this change a
 * failed production deploy in backend, frontends, desktop-release, infra-platform or release could run again on the
 * earlier /approve. Now, as selfhost-release.yml does (k1-release r4): every production deploy job starts with a step
 * that refuses any github.run_attempt but 1, and each caller passes `first-attempt-only: true` to
 * approve-production.yml, whose jobs refuse a re-run too. The texts tell people to start a NEW run.
 *
 * This file pins, per workflow: the approval input, the first step of every production deploy job (and that no
 * production job is missing it), the step's behaviour run in bash, the actions those jobs use pinned by full commit
 * SHA, and the caller texts.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..", "..", "..");
const read = (rel) => readFileSync(join(repo, rel), "utf8");
const workflow = (f) => parse(read(`.github/workflows/${f}`));

/**
 * The production deploy jobs per workflow, and what the guard step's PRODUCTION reads (null: the job only ever
 * deploys production, so the step has no PRODUCTION and refuses every attempt but 1).
 */
const CASES = [
  { file: "backend.yml", jobs: ["deploy"], production: "${{ inputs.env == 'prod' }}" },
  { file: "frontends.yml", jobs: ["deploy", "edge"], production: "${{ inputs.env == 'prod' }}" },
  {
    file: "desktop-release.yml",
    jobs: ["build", "publish"],
    production: "${{ (inputs.channel || 'production') == 'production' }}",
  },
  { file: "infra-platform.yml", jobs: ["deploy-production"], production: null },
  { file: "release.yml", jobs: ["mobile-build"], production: null },
];

/** Run a step's script in bash with only PATH and the given variables. */
const runStep = (script, env) =>
  spawnSync("bash", ["-c", script], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });

const BAD_ATTEMPTS = ["2", "3", "10", "", "1 ", " 1", "01", "x"];

test("every caller passes first-attempt-only: true to approve-production.yml", () => {
  for (const { file } of CASES) {
    const job = workflow(file).jobs["approve-production"];
    assert.ok(job, `${file}: an approve-production job`);
    assert.equal(job.uses, "./.github/workflows/approve-production.yml", file);
    assert.equal(job.with?.["first-attempt-only"], true, `${file}: first-attempt-only`);
  }
});

test("approve-production.yml: the opt-in input, and both waiting jobs refuse a re-run first", () => {
  const approve = workflow("approve-production.yml");
  const input = approve.on.workflow_call.inputs["first-attempt-only"];
  assert.equal(input.type, "boolean");
  assert.equal(input.default, false);
  for (const id of ["request", "wait-1"]) {
    const first = approve.jobs[id].steps[0];
    assert.equal(first.if, "inputs.first-attempt-only", id);
    assert.equal(first.env?.ATTEMPT, "${{ github.run_attempt }}", id);
    assert.equal(first["continue-on-error"], undefined, id);
    assert.equal(runStep(first.run, { ATTEMPT: "1" }).status, 0, id);
    for (const bad of BAD_ATTEMPTS) {
      const r = runStep(first.run, { ATTEMPT: bad });
      assert.equal(r.status, 1, `${id}: attempt '${bad}'`);
      assert.match(
        r.stdout,
        /::error::this is attempt .* of the run: a re-run never reuses or re-asks/,
        id,
      );
    }
  }
});

test("the first step of every production deploy job refuses any attempt but 1", () => {
  for (const { file, jobs, production } of CASES) {
    const wf = workflow(file);
    for (const id of jobs) {
      const where = `${file} ${id}`;
      const job = wf.jobs[id];
      assert.ok(job, where);
      assert.ok(
        [].concat(job.needs ?? []).includes("approve-production"),
        `${where}: needs approve-production`,
      );
      const first = job.steps[0];
      assert.equal(first.id, "first-attempt", `${where}: the guard is the FIRST step`);
      assert.equal(first.shell, "bash", where);
      assert.equal(first.if, undefined, `${where}: no condition can skip it`);
      assert.equal(first["continue-on-error"], undefined, where);
      assert.equal(first.env?.ATTEMPT, "${{ github.run_attempt }}", where);
      assert.equal(first.env?.PRODUCTION, production ?? undefined, `${where}: PRODUCTION`);
      // The first attempt always passes.
      for (const PRODUCTION of ["true", "false"])
        assert.equal(
          runStep(first.run, { ATTEMPT: "1", PRODUCTION }).status,
          0,
          `${where}: attempt 1`,
        );
      // A production re-run is refused, naming a new run as the way out.
      for (const bad of BAD_ATTEMPTS) {
        const r = runStep(first.run, { ATTEMPT: bad, PRODUCTION: "true" });
        assert.equal(r.status, 1, `${where}: attempt '${bad}'`);
        assert.match(
          r.stdout,
          /::error::this is attempt .* of a production run: a re-run never reuses the owner's approval; start a new .* run/,
          where,
        );
      }
      if (production === null) {
        // A production-only job: no variable can open it.
        for (const PRODUCTION of ["false", "", "true"])
          assert.equal(
            runStep(first.run, { ATTEMPT: "2", PRODUCTION }).status,
            1,
            `${where}: PRODUCTION '${PRODUCTION}'`,
          );
      } else {
        // Staging / dev may still be re-run; anything but exactly "false" counts as production (fail closed).
        assert.equal(
          runStep(first.run, { ATTEMPT: "2", PRODUCTION: "false" }).status,
          0,
          `${where}: staging re-run`,
        );
        for (const PRODUCTION of ["", "TRUE", "False", "0", "no"])
          assert.equal(
            runStep(first.run, { ATTEMPT: "2", PRODUCTION }).status,
            1,
            `${where}: PRODUCTION '${PRODUCTION}'`,
          );
        assert.equal(runStep(first.run, { ATTEMPT: "2" }).status, 1, `${where}: PRODUCTION unset`);
      }
    }
  }
});

test("no job that can bind a production GitHub Environment is missing from the list above", () => {
  for (const { file, jobs } of CASES) {
    const wf = workflow(file);
    for (const [id, job] of Object.entries(wf.jobs)) {
      const env = typeof job.environment === "object" ? job.environment?.name : job.environment;
      if (/production/.test(String(env ?? "")))
        assert.ok(
          jobs.includes(id),
          `${file} ${id} binds '${env}' but has no first-attempt guard listed`,
        );
    }
  }
});

test("the production deploy jobs use actions pinned by full commit SHA, each with its version comment", () => {
  for (const { file, jobs } of CASES) {
    const raw = read(`.github/workflows/${file}`);
    const wf = workflow(file);
    for (const id of jobs) {
      for (const step of wf.jobs[id].steps) {
        if (!step.uses || step.uses.startsWith("./")) continue;
        assert.match(step.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${file} ${id}: ${step.uses}`);
        assert.ok(
          new RegExp(`uses: ${step.uses.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} # \\S+`).test(raw),
          `${file} ${id}: ${step.uses} has a '# <version>' comment`,
        );
      }
    }
  }
});

test("caller texts: a production run is repeated by starting a new run, never a re-run", () => {
  for (const { file } of CASES) {
    const raw = read(`.github/workflows/${file}`);
    assert.match(raw, /ACA-3968/, file);
    assert.match(raw, /start(ing)? a NEW run/, `${file}: the header names a new run`);
  }
  const status = read("packages/academorix/cli/src/core/scripts/ci/box-gate-status.script.mjs");
  assert.match(status, /Once the box posts it, start a new run/);
  assert.doesNotMatch(status, /gh run rerun/);
  const runbook = read("apps/academorix/docs/src/internal/runbooks/ci.md");
  assert.doesNotMatch(runbook, /reuses the approval of that run/);
  assert.match(runbook, /No re-run in production \(ACA-3968\)/);
  assert.match(runbook, /production-first-attempt\.test\.mjs/);
});
