// ACA-2112: the e2e jobs (a11y, landing, demo world, journeys, console, mobile-contract) run on GitHub-hosted
// ubuntu-latest, with no deploy credential, no box-only step and no one-row-at-a-time limit; the Encore test shards
// take their runner from the planner's matrix.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { DEPLOY_CREDENTIAL } from "../../src/core/scripts/ci/prod-jobs-hosted.script.mjs";

const workflows = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  ".github",
  "workflows",
);
const read = (f) => parse(readFileSync(join(workflows, f), "utf8"));
const e2e = read("e2e.yml");
const E2E_JOBS = ["e2e", "e2e-world", "e2e-backend"];

test("every e2e job runs on GitHub-hosted ubuntu-latest", () => {
  assert.deepEqual(Object.keys(e2e.jobs).sort(), [...E2E_JOBS].sort());
  for (const id of E2E_JOBS) assert.equal(e2e.jobs[id]["runs-on"], "ubuntu-latest", id);
  const rows = [
    ...e2e.jobs.e2e.strategy.matrix.include,
    ...e2e.jobs["e2e-backend"].strategy.matrix.include,
  ].map((r) => r.id);
  for (const id of [
    "a11y",
    "landing-1",
    "landing-2",
    "journeys-1",
    "journeys-2",
    "mobile-contract",
  ])
    assert.ok(rows.includes(id), id);
  for (const n of [1, 2, 3, 4]) assert.ok(rows.includes(`console-${n}`), `console-${n}`);
  assert.equal(e2e.jobs["e2e-world"].name, "e2e demo world");
});

test("no deploy credential, no runner variable, no box-only step", () => {
  for (const id of E2E_JOBS) {
    const text = JSON.stringify(e2e.jobs[id]);
    assert.equal(DEPLOY_CREDENTIAL.exec(text), null, `${id} holds a deploy credential`);
    assert.doesNotMatch(text, /vars\.(CI_RUNNER|CI_TEST_RUNNER|RUN_JOBS_RUNNER)\b/, id);
    assert.doesNotMatch(
      text,
      /runner\.environment|flock|academorix-ci-apt|PLAYWRIGHT_BROWSERS_PATH/,
      id,
    );
    assert.equal(e2e.jobs[id].strategy?.["max-parallel"], undefined, `${id} limits its rows`);
    // The only secrets: the HeroUI / Uniwind Pro licence tokens, under ci.yml's names.
    const secrets = [...new Set(text.match(/secrets\.[A-Z0-9_]+/g) ?? [])].sort();
    assert.deepEqual(secrets, ["secrets.HEROUI_AUTH_TOKEN", "secrets.UNIWIND_AUTH_TOKEN"], id);
  }
});

test("browser rows install Chromium with its system libraries; failures keep their traces and reports", () => {
  for (const id of ["e2e", "e2e-backend"]) {
    const steps = e2e.jobs[id].steps;
    const chromium = steps.find((s) => s.name === "Chromium");
    assert.equal(
      chromium.run.trim(),
      "pnpm --filter @academorix/journeys exec playwright install --with-deps chromium",
    );
    const upload = steps.find((s) => String(s.uses).startsWith("actions/upload-artifact@"));
    assert.match(upload.with.path, /apps\/e2e\/playwright-report/);
    assert.match(upload.with.path, /apps\/e2e\/test-results/);
  }
  // The backend rows and the demo world install the Encore CLI with the shared action (its hosted branch).
  for (const id of ["e2e-world", "e2e-backend"])
    assert.ok(
      e2e.jobs[id].steps.some((s) => s.uses === "./.github/actions/encore-cli"),
      id,
    );
});

test("encore test shards: the runner comes from the planner's matrix", () => {
  const job = read("backend.yml").jobs.test;
  assert.equal(job["runs-on"], "${{ matrix.runner }}");
  assert.equal(job.strategy.matrix, "${{ fromJSON(needs.changes.outputs.matrix) }}");
  assert.equal(DEPLOY_CREDENTIAL.exec(JSON.stringify(job)), null);
});
