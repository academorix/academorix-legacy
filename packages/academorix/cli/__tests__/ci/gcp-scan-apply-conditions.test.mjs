#!/usr/bin/env node
/* ACA-2149: the hard conditions of a GCP scanner APPLY (infra/stacks/academorix/app/scripts/ci.sh ready-apply) and that
   the production apply job uses them. Runs the real script against throwaway copies of the env files. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

const GOOD = {
  production: `environment = "production"
project = "academorix-prod"
region = "me-central1"
encore_service_account = "encore-47f7290a@academorix-prod.iam.gserviceaccount.com"
scan_min_instances = 1
scan_max_instances = 3
care_files_bucket = "academorix-prod-care-files-ab12"
`,
  staging: `environment = "staging"
project = "academorix-staging"
region = "europe-west1"
encore_service_account = "encore-1234@academorix-staging.iam.gserviceaccount.com"
scan_min_instances = 0
scan_max_instances = 1
care_files_bucket = "academorix-staging-care-files-cd34"
`,
};

/** Run `ci.sh <cmd> <env>` in a copy whose env file is `tfvars`; returns { status, out }. */
function run(cmd, env, tfvars, vars = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gcp-ready-"));
  try {
    cpSync(
      join(repo, "infra/stacks/academorix/app/scripts"),
      join(dir, "infra/stacks/academorix/app/scripts"),
      {
        recursive: true,
      },
    );
    cpSync(
      join(repo, "infra/stacks/academorix/app/envs"),
      join(dir, "infra/stacks/academorix/app/envs"),
      { recursive: true },
    );
    writeFileSync(join(dir, "infra/stacks/academorix/app/envs", `${env}.tfvars`), tfvars);
    const r = spawnSync(
      "bash",
      [join(dir, "infra/stacks/academorix/app/scripts/ci.sh"), cmd, env],
      {
        encoding: "utf8",
        env: { PATH: process.env.PATH, ...vars },
      },
    );
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const OK = { GCP_PRODUCTION_SCAN_APPLY_OK: "true" };

test("production is ready to apply only with every value, the hold lifted and the right shape", () => {
  const r = run("ready-apply", "production", GOOD.production, OK);
  assert.equal(r.status, 0, r.out);
});

test("the hold: unset, empty or anything but 'true' refuses, and says who lifts it", () => {
  for (const v of [undefined, "", "TRUE", "1", "yes", "false"]) {
    const r = run(
      "ready-apply",
      "production",
      GOOD.production,
      v === undefined ? {} : { GCP_PRODUCTION_SCAN_APPLY_OK: v },
    );
    assert.equal(r.status, 1, String(v));
    assert.match(r.out, /held \(ACA-2149\).*CTO: ready.*GCP_PRODUCTION_SCAN_APPLY_OK/);
  }
});

test("a missing bucket is reported by the plain readiness check, and the hold still shows in the same run", () => {
  const noBucket = GOOD.production.replace(/care_files_bucket.*\n/, "");
  const r = run("ready-apply", "production", noBucket);
  assert.equal(r.status, 1);
  assert.match(r.out, /does not set: care_files_bucket/);
  assert.match(r.out, /held \(ACA-2149\)/);
  assert.doesNotMatch(
    r.out,
    /is not an Encore-managed care-files bucket/,
    "no noise about an unset bucket",
  );
  assert.equal(run("ready-apply", "production", noBucket, OK).status, 1);
});

test("the bucket must be an Encore care-files bucket, never the dry-run placeholder", () => {
  for (const b of ["example-bucket", "some-other-bucket", "academorix-prod-uploads"]) {
    const r = run(
      "ready-apply",
      "production",
      GOOD.production.replace(/care_files_bucket.*/, `care_files_bucket = "${b}"`),
      OK,
    );
    assert.equal(r.status, 1, b);
    assert.match(r.out, /care-files/, b);
  }
});

test("production must be the Doha region of academorix-prod, with at least one warm scanner", () => {
  const bad = [
    [/region = .*/, 'region = "europe-west1"', /me-central1 \(Doha\)/],
    [/project = .*/, 'project = "academorix-staging"', /academorix-prod/],
    [/scan_min_instances = .*/, "scan_min_instances = 0", /at least 1/],
    [/scan_max_instances = .*/, "scan_max_instances = 0", /not below scan_min_instances/],
  ];
  for (const [from, to, why] of bad) {
    const r = run("ready-apply", "production", GOOD.production.replace(from, to), OK);
    assert.equal(r.status, 1, to);
    assert.match(r.out, why, to);
  }
});

test("the Encore service account must belong to the environment's own project", () => {
  const r = run(
    "ready-apply",
    "production",
    GOOD.production.replace(
      /encore_service_account = .*/,
      'encore_service_account = "encore-1@academorix-staging.iam.gserviceaccount.com"',
    ),
    OK,
  );
  assert.equal(r.status, 1);
  assert.match(r.out, /not a service account of academorix-prod/);
});

test("all reasons are printed in one run", () => {
  const r = run(
    "ready-apply",
    "production",
    GOOD.production
      .replace(/scan_min_instances = .*/, "scan_min_instances = 0")
      .replace(/care_files_bucket.*/, 'care_files_bucket = "x"'),
  );
  assert.equal(r.status, 1);
  for (const re of [/care-files/, /at least 1/, /held \(ACA-2149\)/]) assert.match(r.out, re);
});

test("staging keeps the shape checks but not the production-only ones (no hold, zero warm scanners allowed)", () => {
  assert.equal(run("ready-apply", "staging", GOOD.staging).status, 0);
  const r = run(
    "ready-apply",
    "staging",
    GOOD.staging.replace(/care_files_bucket.*/, 'care_files_bucket = "example-bucket"'),
  );
  assert.equal(r.status, 1);
});

test("the committed production file is not applyable yet (bucket unset) and the plain check says why", () => {
  const tfvars = readFileSync(
    join(repo, "infra/stacks/academorix/app/envs/production.tfvars"),
    "utf8",
  );
  const r = run("ready-apply", "production", tfvars, OK);
  assert.equal(r.status, 1);
  assert.match(r.out, /care_files_bucket/);
});

test("the production apply job runs ready-apply with the hold variable; plan and drift keep the plain check", () => {
  const text = readFileSync(join(repo, ".github/workflows/infra-gcp.yml"), "utf8");
  const wf = parse(text);
  const job = wf.jobs["apply-production"];
  assert.equal(job.env.GCP_PRODUCTION_SCAN_APPLY_OK, "${{ vars.GCP_PRODUCTION_SCAN_APPLY_OK }}");
  const ready = job.steps.find((s) => s.id === "ready");
  assert.match(ready.run, /ci\.sh ready-apply production/);
  for (const id of ["plan", "apply-staging", "drift"])
    for (const s of wf.jobs[id].steps ?? [])
      assert.doesNotMatch(s.run ?? "", /ready-apply/, `${id} must not need the hold`);
  // the hold variable appears only as that env key and its vars reference (nothing else reads or sets it)
  assert.equal((text.match(/GCP_PRODUCTION_SCAN_APPLY_OK/g) ?? []).length, 2);
});
