#!/usr/bin/env node
/* ACA-2013 + ACA-2101 + ACA-3073: production refuses unless PROD_ENCORE_ENV is production-aws (AWS UAE).
   production-gcp (Google Cloud Doha) is no longer an option (owner, 1 Dec: no GCP rolls). Reads the two workflows, checks the guard job is
   wired in front of the production approval, and runs the guard's own shell with each value. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const load = (name) => parse(readFileSync(join(repo, ".github", "workflows", name), "utf8"));
const bash = spawnSync("bash", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();

for (const name of ["backend.yml", "frontends.yml"]) {
  const wf = load(name);
  const guard = wf.jobs["prod-region-guard"];

  test(`${name}: the guard job runs for production only and gates the approval`, () => {
    assert.ok(guard, "prod-region-guard job exists");
    assert.equal(guard.if, "inputs.env == 'prod'");
    const needs = [].concat(wf.jobs["approve-production"].needs ?? []);
    assert.ok(needs.includes("prod-region-guard"), "approve-production needs the guard");
    assert.equal(guard.steps[0].name, "Production region guard (ACA-2013)");
    assert.equal(guard.steps[0].env.PROD_ENCORE_ENV, "${{ vars.PROD_ENCORE_ENV }}");
  });

  const run = (value) => {
    const env = { PATH: process.env.PATH };
    if (value !== undefined) env.PROD_ENCORE_ENV = value;
    return spawnSync(bash, ["-e", "-c", guard.steps[0].run], { encoding: "utf8", env });
  };

  test(`${name}: refuses when PROD_ENCORE_ENV is unset, prod (Encore Cloud, Ireland) or anything else`, () => {
    for (const v of [
      undefined,
      "",
      "prod",
      "production",
      "production-aws ",
      "production-gcp",
      "production-gcp ",
      "staging-aws",
      "staging-gcp",
    ]) {
      const r = run(v);
      assert.equal(r.status, 1, `value ${JSON.stringify(v)} must refuse`);
      assert.match(r.stdout, /::error::Production refused: PROD_ENCORE_ENV is/);
    }
  });

  test(`${name}: passes for production-aws only (ACA-3073)`, () => {
    const aws = run("production-aws");
    assert.equal(aws.status, 0, aws.stdout + aws.stderr);
    assert.match(aws.stdout, /production targets AWS me-central-1 \(UAE\)/);
    assert.doesNotMatch(guard.steps[0].run, /^\s*production-gcp\)|Google Cloud/m);
  });
}

test("backend.yml: the rollout guard step accepts production-aws only for production (ACA-3073)", () => {
  const text = readFileSync(join(repo, ".github", "workflows", "backend.yml"), "utf8");
  assert.match(text, /case "\$ENCORE_ENV" in\n\s+production-aws\) ;;/);
  assert.doesNotMatch(text, /production-aws\|production-gcp\) ;;/);
  assert.doesNotMatch(text, /prod\|production-aws\) ;;/);
});
