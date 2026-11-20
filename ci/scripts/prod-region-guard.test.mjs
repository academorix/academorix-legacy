#!/usr/bin/env node
/* ACA-2013: production refuses unless PROD_ENCORE_ENV is prod-aws. Reads the two workflows, checks the guard job is
   wired in front of the production approval, and runs the guard's own shell with each value. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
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
    for (const v of [undefined, "", "prod", "production", "prod-aws ", "staging-aws"]) {
      const r = run(v);
      assert.equal(r.status, 1, `value ${JSON.stringify(v)} must refuse`);
      assert.match(r.stdout, /::error::Production refused: PROD_ENCORE_ENV is/);
    }
  });

  test(`${name}: passes only for prod-aws`, () => {
    const r = run("prod-aws");
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /production targets the UAE environment/);
  });
}

test("backend.yml: the rollout guard step accepts prod-aws only for production", () => {
  const text = readFileSync(join(repo, ".github", "workflows", "backend.yml"), "utf8");
  assert.match(text, /case "\$ENCORE_ENV" in\n\s+prod-aws\) ;;/);
  assert.doesNotMatch(text, /prod\|prod-aws\) ;;/);
});
