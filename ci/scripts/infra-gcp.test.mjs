#!/usr/bin/env node
/* ACA-2103 piece 2: the shape rules of .github/workflows/infra-gcp.yml (GCP Terraform): hosted
   runners only, SHA-pinned actions, id-token only where Google auth happens, no JSON keys, and
   production applied only after approve-production inside Environment `production`. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const text = readFileSync(join(repo, ".github", "workflows", "infra-gcp.yml"), "utf8");
const wf = parse(text);
const steps = (job) => job.steps ?? [];
const usesAuth = (job) =>
  steps(job).some((s) => String(s.uses ?? "").startsWith("google-github-actions/auth@"));

test("every job runs on ubuntu-latest (or is the reusable approval)", () => {
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) {
      assert.equal(job.uses, "./.github/workflows/approve-production.yml", id);
      continue;
    }
    assert.equal(job["runs-on"], "ubuntu-latest", id);
  }
});

test("every action is pinned to a commit SHA", () => {
  for (const [id, job] of Object.entries(wf.jobs))
    for (const s of steps(job))
      if (s.uses) assert.match(s.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${id}: ${s.uses}`);
});

test("id-token: write exactly on the jobs that authenticate to Google; workflow default is read-only", () => {
  assert.deepEqual(wf.permissions, { contents: "read" });
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) continue;
    assert.equal(job.permissions?.["id-token"] === "write", usesAuth(job), id);
  }
});

test("Google auth is Workload Identity Federation only (no JSON keys)", () => {
  assert.doesNotMatch(text, /credentials_json|GOOGLE_APPLICATION_CREDENTIALS|secrets\.GCP/);
  for (const job of Object.values(wf.jobs))
    for (const s of steps(job))
      if (String(s.uses ?? "").startsWith("google-github-actions/auth@")) {
        assert.ok(s.with.workload_identity_provider);
        assert.ok(s.with.service_account);
      }
});

test("production applies only after approve-production, in Environment production, from main via staging", () => {
  const prod = wf.jobs["apply-production"];
  assert.deepEqual([].concat(prod.needs), ["approve-production"]);
  assert.equal(prod.environment, "production");
  assert.equal(prod.if, undefined, "no always(): a refused or expired approval stops it");
  assert.deepEqual([].concat(wf.jobs["approve-production"].needs), ["apply-staging"]);
  const staging = wf.jobs["apply-staging"];
  assert.equal(staging.environment, "staging");
  assert.match(staging.if, /github\.ref == 'refs\/heads\/main'/);
  for (const [id, job] of Object.entries(wf.jobs))
    if (!job.uses && steps(job).some((s) => /ci\.sh apply production/.test(s.run ?? "")))
      assert.equal(id, "apply-production");
});

test("pull requests and drift use the read-only plan identity, never the deploy one", () => {
  for (const id of ["plan", "drift"]) {
    const auth = steps(wf.jobs[id]).find((s) =>
      String(s.uses ?? "").startsWith("google-github-actions/auth@"),
    );
    assert.match(auth.with.service_account, /PLAN_SA/, id);
    assert.equal(wf.jobs[id].environment, undefined, id);
  }
});
