// The e2e jobs' runners (the file's name is from ACA-2112, when every e2e job ran on GitHub-hosted ubuntu-latest).
// CI trim t4 (CTO 1 Dec, FIG-88): every e2e job (a11y, landing, demo world, journeys, console, mobile-contract) runs on
// OUR self-hosted runners by default, on the labels backend.yml's `encore test` shards already use
// (vars.CI_TEST_RUNNER || vars.CI_RUNNER); GitHub-hosted ubuntu-latest only when a run is dispatched with
// runner=hosted. The weekly schedule has no inputs, so it is always self-hosted. On our shared machines the backend
// rows run one at a time and Chromium installs under the machine-wide apt lock. No deploy credential anywhere; the
// Encore test shards take their runner from the planner's matrix.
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

/** Our runners: the labels backend.yml's `encore test` shards run on (its ENCORE_SELF_RUNNER, minus the hosted tail). */
const SELF_HOSTED = "vars.CI_TEST_RUNNER || vars.CI_RUNNER";
/** Every e2e job's runs-on: hosted only when the dispatch input says so. */
const RUNS_ON = `\${{ inputs.runner == 'hosted' && 'ubuntu-latest' || ${SELF_HOSTED} }}`;

/**
 * What RUNS_ON resolves to, written out in JavaScript with GitHub's `&&` / `||` semantics (an empty string is falsy).
 * @param {string | undefined} runner the dispatch input (undefined on the weekly schedule)
 * @param {{ CI_TEST_RUNNER?: string, CI_RUNNER?: string }} vars
 */
const resolve = (runner, vars) =>
  (runner === "hosted" && "ubuntu-latest") || vars.CI_TEST_RUNNER || vars.CI_RUNNER || "";

test("every e2e job runs on our self-hosted labels by default; GitHub-hosted only via the runner input", () => {
  assert.deepEqual(Object.keys(e2e.jobs).sort(), [...E2E_JOBS].sort());
  for (const id of E2E_JOBS) assert.equal(e2e.jobs[id]["runs-on"], RUNS_ON, id);
  // The self-hosted labels are backend.yml's: its shards' runner variable starts with the same two.
  const plan = read("backend.yml").jobs.changes.steps.find((s) => s.id === "plan");
  assert.ok(
    plan.env.ENCORE_SELF_RUNNER.startsWith(`\${{ ${SELF_HOSTED} `),
    plan.env.ENCORE_SELF_RUNNER,
  );
  // The input: a choice, self-hosted by default; nothing else to pick.
  const input = e2e.on.workflow_dispatch.inputs.runner;
  assert.deepEqual(Object.keys(e2e.on.workflow_dispatch.inputs), ["runner"]);
  assert.equal(input.type, "choice");
  assert.deepEqual(input.options, ["self-hosted", "hosted"]);
  assert.equal(input.default, "self-hosted");
  // Resolved: the default and the weekly schedule (no input) land on our runners; hosted only when asked; with no
  // runner variable set the label is empty (the run fails at start) instead of a silent hosted fallback.
  const vars = { CI_TEST_RUNNER: "academorix-test", CI_RUNNER: "academorix-ci" };
  assert.equal(resolve("self-hosted", vars), "academorix-test");
  assert.equal(resolve(undefined, vars), "academorix-test");
  assert.equal(resolve(undefined, { CI_RUNNER: "academorix-ci" }), "academorix-ci");
  assert.equal(resolve("hosted", vars), "ubuntu-latest");
  assert.equal(resolve(undefined, {}), "");
  // `ubuntu-latest` appears in a job only behind the hosted input.
  for (const id of E2E_JOBS) {
    const text = JSON.stringify(e2e.jobs[id]);
    assert.equal(
      text.split("ubuntu-latest").length - 1,
      1,
      `${id}: ubuntu-latest once, in runs-on`,
    );
    assert.doesNotMatch(text, /vars\.RUN_JOBS_RUNNER\b/, id);
  }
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

test("the backend rows run one at a time on our machines, all at once on hosted VMs", () => {
  const backend = e2e.jobs["e2e-backend"];
  const rows = backend.strategy.matrix.include.length;
  assert.equal(rows, 7);
  assert.equal(
    backend.strategy["max-parallel"],
    `\${{ inputs.runner == 'hosted' && ${rows} || 1 }}`,
  );
  // The rows without a backend have their own ports and need no cap; the demo world is one job.
  assert.equal(e2e.jobs.e2e.strategy["max-parallel"], undefined);
  assert.equal(e2e.jobs["e2e-world"].strategy, undefined);
});

test("no deploy credential; the only secrets are the licence tokens", () => {
  for (const id of E2E_JOBS) {
    const text = JSON.stringify(e2e.jobs[id]);
    assert.equal(DEPLOY_CREDENTIAL.exec(text), null, `${id} holds a deploy credential`);
    // The only secrets: the HeroUI / Uniwind Pro licence tokens, under ci.yml's names.
    const secrets = [...new Set(text.match(/secrets\.[A-Z0-9_]+/g) ?? [])].sort();
    assert.deepEqual(secrets, ["secrets.HEROUI_AUTH_TOKEN", "secrets.UNIWIND_AUTH_TOKEN"], id);
  }
});

test("browser rows install Chromium per runner kind; failures keep their traces and reports", () => {
  for (const id of ["e2e", "e2e-backend"]) {
    const steps = e2e.jobs[id].steps;
    const chromium = steps.find((s) => s.name === "Chromium");
    assert.equal(chromium.shell, "bash", id);
    const run = chromium.run;
    // Our runners: the system libraries under the machine-wide apt lock, the browser in the runner's own temp folder.
    assert.match(run, /if \[ "\$\{\{ runner\.environment \}\}" = "self-hosted" \]; then/, id);
    assert.match(run, /PLAYWRIGHT_BROWSERS_PATH=\$\{\{ runner\.temp \}\}\/ms-playwright/, id);
    assert.match(
      run,
      /flock -w 900 \/tmp\/academorix-ci-apt\.lock pnpm --filter @academorix\/e2e exec playwright install-deps chromium/,
      id,
    );
    // A hosted VM: the plain install with its system libraries.
    assert.match(
      run,
      /else\n\s+pnpm --filter @academorix\/e2e exec playwright install --with-deps chromium\n\s*fi/,
      id,
    );
    const upload = steps.find((s) => String(s.uses).startsWith("actions/upload-artifact@"));
    assert.match(upload.with.path, /apps\/e2e\/playwright-report/);
    assert.match(upload.with.path, /apps\/e2e\/test-results/);
  }
  // The backend rows and the demo world install the Encore CLI with the shared action (it has both runner branches).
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
