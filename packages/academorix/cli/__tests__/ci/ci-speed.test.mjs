// ACA-2356 step 3 (CI speed): the shape of the test jobs the pull request and merge workflows run.
//
//   - backend.yml's `test` job takes each row's own file list and Vitest shard from the planner's matrix (one job per
//     service for an affected selection, encore-affected.mjs testMatrix), keeps its runner from the matrix, and keeps
//     the full-suite names "encore test (n/N)" that the push-to-main proof counts;
//   - ci.yml verifies every merge into development in full (pull requests are narrowed to the affected workspaces);
//   - nothing here moved a deploy: backend.yml's deploy job starts from the same branches. CI trim t5 (owner 1 Dec,
//     FIG-88: "all testing is done on our servers") took the suite off pushes (backend.yml pushes only to main and
//     integrate/launch, where it deploys) and the deploy now needs the box gate instead of "encore tests"
//     (github-deploy-only.test.mjs); ci.yml runs by hand only, on our self-hosted runners.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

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
const text = (file) => readFileSync(join(workflows, file), "utf8");
const read = (file) => parse(text(file));

test("backend.yml test job: each row's files and Vitest shard come from the planner's matrix", () => {
  const job = read("backend.yml").jobs.test;
  assert.equal(job["runs-on"], "${{ matrix.runner }}");
  assert.equal(job.strategy.matrix, "${{ fromJSON(needs.changes.outputs.matrix) }}");
  assert.equal(job.strategy["fail-fast"], false);
  const step = job.steps.find((s) => String(s.name).startsWith("encore test ("));
  assert.ok(step, "the job has its encore test step");
  assert.equal(
    step.env.VITEST_SHARD,
    "${{ matrix.part || format('{0}/{1}', matrix.shard, strategy.job-total) }}",
  );
  assert.equal(step.env.ENCORE_TEST_FILES, "${{ matrix.files || needs.changes.outputs.files }}");
});

test("backend.yml test job: full-suite rows keep the name the push-to-main proof counts", () => {
  const job = read("backend.yml").jobs.test;
  // A full-mode row has no label, so the name is "encore test (n/N)"; the proof greps exactly that.
  assert.equal(
    job.name,
    "encore test ${{ needs.changes.outputs.mode == 'affected' && 'affected ' || '' }}(${{ matrix.shard }}/${{ strategy.job-total }})${{ matrix.label && format(' {0}', matrix.label) || '' }}",
  );
  assert.ok(
    text("backend.yml").includes(String.raw`s/^encore test \\(([0-9]+)\\/$full\\)`),
    "the push-to-main proof still counts the full-suite shard names",
  );
  // The one gate check keeps its name and still waits for the shards.
  const gate = read("backend.yml").jobs["encore-tests"];
  assert.equal(gate.name, "encore tests");
  assert.deepEqual(gate.needs, ["changes", "test"]);
});

test("backend.yml: no deploy moved (it pushes to the deploy branches only; the box gate replaced encore tests, t5)", () => {
  const wf = read("backend.yml");
  assert.deepEqual(wf.on.push.branches, ["main", "integrate/launch"]);
  assert.deepEqual(wf.jobs.deploy.needs, ["box-gate", "approve-production"]);
});

test("ci.yml: by hand only, on our self-hosted runners (t5); the box gate checks verify every change", () => {
  const wf = read("ci.yml");
  assert.deepEqual(Object.keys(wf.on), ["workflow_dispatch"]);
  assert.equal(wf.jobs.verify["runs-on"], "${{ vars.CI_TEST_RUNNER || vars.CI_RUNNER }}");
  // ci.yml deploys nothing: no job of it names an environment.
  for (const [id, job] of Object.entries(wf.jobs))
    assert.equal(job.environment, undefined, `${id} names an environment`);
  // verify keeps its name (Mergify's queue condition `check-success = verify`).
  assert.equal(wf.jobs.verify.name, "verify");
});
