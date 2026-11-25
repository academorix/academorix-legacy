#!/usr/bin/env node
/* ACA-2121: safety rules of the GlitchTip Terraform root (infra/gcp-ops), read from the files. The root is
   plan-only: no workflow applies it, and nothing may make it public or global by accident. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const root = join(repo, "infra/gcp-ops");
const read = (p) => readFileSync(join(root, p), "utf8");
const stripComments = (t) =>
  t
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
const main = stripComments(read("glitchtip/main.tf"));
const vars = read("variables.tf");

test("the Cloud SQL instance is private, encrypted, backed up in the region and protected", () => {
  const sql = main.slice(
    main.indexOf('resource "google_sql_database_instance"'),
    main.indexOf('resource "google_sql_database" '),
  );
  assert.match(sql, /ipv4_enabled\s*=\s*false/);
  assert.match(sql, /private_network\s*=/);
  assert.match(sql, /ssl_mode\s*=\s*"ENCRYPTED_ONLY"/);
  assert.match(sql, /point_in_time_recovery_enabled\s*=\s*true/);
  assert.match(sql, /location\s*=\s*var\.region/);
  assert.match(sql, /deletion_protection\s*=\s*true/);
  assert.doesNotMatch(sql, /authorized_networks|0\.0\.0\.0\/0/);
});

test("the bucket is private and in the data region; secrets replicate only there", () => {
  const bucket = main.slice(
    main.indexOf('resource "google_storage_bucket" "attachments"'),
    main.indexOf('resource "google_storage_bucket_iam_member"'),
  );
  assert.match(bucket, /public_access_prevention\s*=\s*"enforced"/);
  assert.match(bucket, /location\s*=\s*var\.region/);
  assert.match(bucket, /uniform_bucket_level_access\s*=\s*true/);
  assert.equal((main.match(/user_managed/g) ?? []).length, 2);
  assert.doesNotMatch(main, /automatic\s*=\s*true/);
});

test("allUsers appears exactly once, in a resource that exists only when public_ingestion is true", () => {
  assert.equal((main.match(/allUsers|allAuthenticatedUsers/g) ?? []).length, 1);
  const grant = main.slice(
    main.indexOf('resource "google_cloud_run_v2_service_iam_member" "public_ingestion"'),
  );
  assert.match(grant, /count\s*=\s*var\.public_ingestion \? 1 : 0/);
  assert.match(grant, /member\s*=\s*"allUsers"/);
});

test("the service keeps invoker IAM on, the startup probe fits Cloud Run's 240 s ceiling, the database refuses a console delete", () => {
  assert.match(main, /invoker_iam_disabled\s*=\s*false/);
  assert.match(main, /ingress\s*=\s*"INGRESS_TRAFFIC_ALL"/);
  const probe = main.slice(main.indexOf("startup_probe"));
  const period = Number(probe.match(/period_seconds\s*=\s*(\d+)/)?.[1]);
  const failures = Number(probe.match(/failure_threshold\s*=\s*(\d+)/)?.[1]);
  assert.ok(
    period * failures > 0 && period * failures <= 240,
    `probe window ${period * failures} s`,
  );
  assert.match(main, /deletion_protection_enabled\s*=\s*true/);
});

test("public_ingestion, the image and the database size have no default: nothing is public or applied by accident", () => {
  for (const name of ["public_ingestion", "glitchtip_image", "db_tier", "db_high_availability"]) {
    const block = vars.slice(
      vars.indexOf(`variable "${name}"`),
      vars.indexOf("\n}\n", vars.indexOf(`variable "${name}"`)),
    );
    assert.doesNotMatch(block, /default\s*=/, name);
  }
  for (const f of ["production", "staging"]) {
    const tfvars = read(`envs/${f}.tfvars`);
    assert.doesNotMatch(tfvars, /^\s*public_ingestion\s*=/m, `${f}: the decision is not committed`);
    assert.doesNotMatch(tfvars, /^\s*glitchtip_image\s*=/m, `${f}: no image yet`);
  }
});

test("exactly one instance (all_in_one runs the periodic jobs in the web process), registration off, no secret values in files", () => {
  assert.match(main, /min_instance_count\s*=\s*1/);
  assert.match(main, /max_instance_count\s*=\s*1/);
  assert.match(main, /name\s*=\s*"ENABLE_USER_REGISTRATION"\s*\n\s*value\s*=\s*"false"/);
  assert.match(main, /name\s*=\s*"ENABLE_ORGANIZATION_CREATION"\s*\n\s*value\s*=\s*"false"/);
  for (const f of readdirSync(join(root, "envs")))
    assert.doesNotMatch(read(`envs/${f}`), /password|secret_key|postgres:\/\//i, f);
});

test("project, region and image are tied to the environment by validation, like gcp-app", () => {
  assert.match(vars, /academorix-staging.*academorix-prod/s);
  assert.match(vars, /europe-west1.*me-central1/s);
  assert.match(vars, /academorix-glitchtip\/glitchtip:\[\^@\]\+@sha256:\[0-9a-f\]\{64\}/);
  assert.match(
    vars,
    /endswith\(var\.glitchtip_service_account, "@\$\{var\.project\}\.iam\.gserviceaccount\.com"\)/,
  );
});

test("production and staging use their own state bucket and the gcp-ops prefix; no workflow applies this root yet", () => {
  assert.equal(
    read("envs/production.gcs.tfbackend"),
    'bucket = "academorix-prod-tfstate"\nprefix = "gcp-ops"\n',
  );
  assert.equal(
    read("envs/staging.gcs.tfbackend"),
    'bucket = "academorix-staging-tfstate"\nprefix = "gcp-ops"\n',
  );
  // only the no-cloud test job (fmt + validate) names the root; plan, apply and drift keep [gcp-app]
  const wf = parse(readFileSync(join(repo, ".github/workflows/infra-gcp.yml"), "utf8"));
  assert.deepEqual(wf.jobs.test.strategy.matrix.root, ["gcp-app", "gcp-ops"]);
  for (const id of ["plan", "drift"])
    assert.deepEqual(wf.jobs[id].strategy.matrix.root, ["gcp-app"], id);
  for (const id of ["apply-staging", "apply-production"])
    assert.doesNotMatch(JSON.stringify(wf.jobs[id]), /gcp-ops/, id);
  for (const f of readdirSync(join(repo, ".github/workflows")))
    if (f !== "infra-gcp.yml")
      assert.doesNotMatch(
        readFileSync(join(repo, ".github/workflows", f), "utf8"),
        /infra\/gcp-ops/,
        f,
      );
  assert.ok(existsSync(join(repo, "docs/runbooks/gcp-glitchtip.md")));
});
