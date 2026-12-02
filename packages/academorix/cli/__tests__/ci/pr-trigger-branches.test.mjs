// CI trim (owner 1 Dec 2026, FIG-88; apps/academorix/docs/src/internal/runbooks/ci.md §0). Pins which workflows a pull
// request starts and where the trimmed ones run instead. box-green runs every suite on a pull request's head on our
// machines before Mergify merges it, so a pull request runs only ci, deploy-plan and security-scans, plus the
// workflows path-filtered to their own folders; the heavy suites run once on the push that lands a change, and each
// keeps a run by hand. Before the trim (CTO, 25 Nov, ACA-2356) this file pinned backend's and e2e's pull_request
// branches. CTO 1 Dec (option b): backend keeps `pull_request` into main only, so a promotion runs "encore tests"
// (required by the ruleset "main", id 27145495, which targets the default branch, development: a pull request into
// development lands through the owner's admin bypass after the box gates). Never on a pull request into development.
// CI trim t5 (owner 1 Dec: "GitHub is for deploying and distribution; all testing is done on our servers"): no test
// workflow runs on a pull request or a push any more (backend's PRs into main included); they run by hand on our
// self-hosted runners, and every deploy needs the box gate (github-deploy-only.test.mjs pins the rest).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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

/** The raw text of one workflow file. @param {string} file */
const text = (file) => readFileSync(join(workflows, file), "utf8");
/** One workflow file, parsed. @param {string} file */
const wf = (file) => parse(text(file));
/** The events a workflow listens to. @param {string} file */
const events = (file) => Object.keys(wf(file).on ?? {});

/**
 * Every workflow a pull request may start, each with whether it must carry a `paths` filter. CI trim t5 (owner 1 Dec:
 * "GitHub is for deploying and distribution; all testing is done on our servers"): only change detection and previews'
 * clean-up on close; github-deploy-only.test.mjs pins that nothing heavy runs on one.
 */
const ON_PULL_REQUESTS = {
  "deploy-plan.yml": false,
  "previews.yml": true,
};

/**
 * The test workflows t5 took off every pull request and push: by hand on our self-hosted runners, plus the nightly
 * schedule where they had one. box-green and the box gate checks test every change on our machines instead.
 */
const BY_HAND = {
  "api-e2e.yml": ["workflow_dispatch"],
  "backend-memory.yml": ["workflow_dispatch"],
  "ci.yml": ["workflow_dispatch"],
  "desktop-e2e.yml": ["workflow_dispatch"],
  "full-checks.yml": ["workflow_dispatch"],
  "infra-platform.yml": ["workflow_dispatch"],
  "plumbing-tests.yml": ["workflow_dispatch"],
  "secrets-doctor.yml": ["schedule", "workflow_dispatch"],
  "security-scans.yml": ["schedule", "workflow_dispatch"],
  "seed-coverage.yml": ["workflow_dispatch"],
  "video-worker.yml": ["workflow_dispatch"],
};

test("a pull request starts only deploy-plan and previews' clean-up (CI trim t5)", () => {
  const onPr = readdirSync(workflows)
    .filter((f) => f.endsWith(".yml"))
    .filter((f) => events(f).includes("pull_request") || events(f).includes("pull_request_target"))
    .sort();
  assert.deepEqual(onPr, Object.keys(ON_PULL_REQUESTS).sort());
  for (const [file, filtered] of Object.entries(ON_PULL_REQUESTS)) {
    const paths = wf(file).on.pull_request?.paths;
    if (filtered)
      assert.ok(Array.isArray(paths) && paths.length > 0, `${file}: pull_request has paths`);
    else assert.equal(paths, undefined, `${file}: every pull request`);
  }
  assert.deepEqual(wf("previews.yml").on.pull_request.types, ["closed"], "previews: clean-up only");
});

test("backend runs on no pull request at all, and a push only where it deploys (CI trim t5)", () => {
  const on = wf("backend.yml").on;
  assert.equal(
    on.pull_request,
    undefined,
    "backend: no pull_request (t2's PRs into main are gone)",
  );
  assert.equal("pull_request_target" in on, false, "backend: no pull_request_target");
  assert.equal("merge_group" in on, false, "backend: no merge_group");
  assert.deepEqual(
    on.push.branches,
    ["main", "integrate/launch"],
    "backend: the deploy branches only",
  );
  assert.ok("workflow_dispatch" in on, "backend: keeps a run by hand");
});

test("no backend deploy can start from a pull request, nor without the box gate", () => {
  const jobs = wf("backend.yml").jobs;
  assert.match(
    jobs.deploy.if,
    /\(github\.event_name == 'workflow_dispatch' \|\|\s*\(github\.event_name == 'push' &&/,
  );
  assert.doesNotMatch(jobs.deploy.if, /pull_request/);
  assert.match(jobs.deploy.if, /needs\.box-gate\.result == 'success'/);
  assert.deepEqual(jobs.deploy.needs, ["box-gate", "approve-production"]);
  assert.match(jobs["approve-production"].if, /github\.event_name == 'workflow_dispatch'/);
  assert.match(jobs["prod-region-guard"].if, /inputs\.env == 'prod'/);
});

test("the test workflows run by hand (and nightly where they were), never on a pull request or a push (t5)", () => {
  for (const [file, want] of Object.entries(BY_HAND)) {
    const on = wf(file).on;
    assert.deepEqual(Object.keys(on).sort(), want, `${file}: ${Object.keys(on).join(", ")}`);
  }
});

// CI trim t3 (CTO 1 Dec, FIG-88): e2e runs by hand (Lukas dispatches it once on the head of a pull request into main
// before the owner merges) and once a week on development. Never on a pull request, never on a push.
test("e2e runs by hand and on exactly one weekly schedule; never on a pull request or a push", () => {
  const on = wf("e2e.yml").on;
  for (const event of ["pull_request", "pull_request_target", "merge_group", "push"])
    assert.equal(event in on, false, `e2e: no ${event}`);
  assert.ok("workflow_dispatch" in on, "e2e: keeps a run by hand");
  assert.deepEqual(Object.keys(on).sort(), ["schedule", "workflow_dispatch"]);
  assert.ok(Array.isArray(on.schedule), "e2e: a schedule list");
  assert.equal(on.schedule.length, 1, "e2e: exactly one schedule");
  const fields = on.schedule[0].cron.trim().split(/\s+/);
  assert.equal(fields.length, 5, "e2e: a five-field cron");
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  assert.match(minute, /^\d+$/, "e2e: one fixed minute");
  assert.match(hour, /^\d+$/, "e2e: one fixed hour");
  assert.equal(dayOfMonth, "*");
  assert.equal(month, "*");
  assert.match(dayOfWeek, /^[0-6]$/, "e2e: one day a week, never daily");
  // The weekly run checks out development in every job; a run by hand keeps the ref it was dispatched on.
  for (const [id, job] of Object.entries(wf("e2e.yml").jobs)) {
    const checkout = job.steps.find((s) => String(s.uses).startsWith("actions/checkout@"));
    assert.equal(
      checkout.with?.ref,
      "${{ github.event_name == 'schedule' && 'development' || '' }}",
      `${id}: the weekly run checks out development`,
    );
  }
  // The runbook and the header say who dispatches e2e on a pull request into main.
  assert.match(text("e2e.yml"), /Lukas dispatches this workflow ONCE on the pull request's head/);
  const runbook = readFileSync(
    join(
      workflows,
      "..",
      "..",
      "apps",
      "academorix",
      "docs",
      "src",
      "internal",
      "runbooks",
      "ci.md",
    ),
    "utf8",
  );
  assert.match(runbook, /Lukas dispatches `e2e` once on the pull request's head/);
});

test("the backend deploy still starts only from a push to main or integrate/launch", () => {
  const deploy = wf("backend.yml").jobs.deploy.if;
  assert.match(
    deploy,
    /github\.event_name == 'push' && \(github\.ref == 'refs\/heads\/main' \|\| github\.ref == 'refs\/heads\/integrate\/launch'\)/,
  );
  assert.doesNotMatch(deploy, /development/);
  const staging = wf("infra-platform.yml").jobs["deploy-staging"].if;
  assert.match(
    staging,
    /github\.ref == 'refs\/heads\/main'/,
    "infra-platform deploys from main only",
  );
  const doctor = wf("secrets-doctor.yml").jobs.staging.if;
  assert.match(doctor, /github\.event_name != 'push'/, "a push answers the manifest job alone");
});

test("the deploy guards keep their triggers", () => {
  assert.deepEqual(events("approve-production.yml"), ["workflow_call"]);
  assert.deepEqual(events("environment-gate-check.yml"), ["workflow_dispatch"]);
  assert.deepEqual(events("deploy-plan.yml"), ["pull_request", "push"]);
});

test("the path filters left watch their own folders; the old pull-request filters are gone with their trigger", () => {
  const paths = (file, event) => wf(file).on[event].paths;
  assert.ok(paths("previews.yml", "pull_request").includes("apps/academorix/console/**"));
  assert.ok(paths("ui-measure.yml", "push").includes("apps/academorix/console/**"));
  assert.ok(paths("landing-touch-targets.yml", "push").includes("apps/academorix/landing/**"));
  for (const f of ["seed-coverage.yml", "plumbing-tests.yml", "video-worker.yml"])
    assert.equal(wf(f).on.pull_request, undefined, `${f}: no pull_request (t5)`);
  for (const f of [
    "seed-coverage.yml",
    "plumbing-tests.yml",
    "video-worker.yml",
    "ui-measure.yml",
    "landing-touch-targets.yml",
  ])
    assert.ok("workflow_dispatch" in wf(f).on, `${f}: keeps a run by hand`);
});

test("infra-gcp and infra-gcp-vision are disabled: by hand only, pointing to ADR 0088", () => {
  for (const file of ["infra-gcp.yml", "infra-gcp-vision.yml"]) {
    assert.deepEqual(events(file), ["workflow_dispatch"], file);
    assert.match(text(file), /ADR 0088/, file);
  }
});

test("machine-fault-retry: at most one retry per run, read from the attempt number", () => {
  const w = wf("machine-fault-retry.yml");
  const job = w.jobs.retry;
  assert.match(job.if, /run_attempt == 1 && github\.event\.workflow_run\.conclusion == 'failure'/);
  assert.match(job.if, /run_attempt == 2/);
  assert.doesNotMatch(job.if, /run_attempt >/, "no open-ended later attempt");
  assert.equal(job.env.MAX_RETRIES, "1");
  assert.equal(
    job.steps[0].with["sparse-checkout"],
    "packages/academorix/cli",
    "the CLI the step runs is checked out",
  );
  assert.ok(
    job.steps.some((s) => /MAX_RETRIES/.test(s.run ?? "")),
    "a guard step reads the cap",
  );
});
