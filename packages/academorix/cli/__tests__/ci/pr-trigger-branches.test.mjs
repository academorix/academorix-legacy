// CI trim (owner 1 Dec 2026, FIG-88; apps/academorix/docs/src/internal/runbooks/ci.md §0). Pins which workflows a pull
// request starts and where the trimmed ones run instead. box-green runs every suite on a pull request's head on our
// machines before Mergify merges it, so a pull request runs only ci, deploy-plan and security-scans, plus the
// workflows path-filtered to their own folders; the heavy suites run once on the push that lands a change, and each
// keeps a run by hand. Before the trim (CTO, 25 Nov, ACA-2356) this file pinned backend's and e2e's pull_request
// branches. CTO 1 Dec (option b): backend keeps `pull_request` into main only, so a promotion runs "encore tests"
// (required by the ruleset "main", id 27145495, which targets the default branch, development: a pull request into
// development lands through the owner's admin bypass after the box gates). Never on a pull request into development.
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

/** Every workflow a pull request may start, each with whether it must carry a `paths` filter. */
const ON_PULL_REQUESTS = {
  "backend.yml": false,
  "ci.yml": false,
  "deploy-plan.yml": false,
  "security-scans.yml": true,
  "previews.yml": true,
  "seed-coverage.yml": true,
  "plumbing-tests.yml": true,
  "video-worker.yml": true,
};

/** The workflows moved off pull requests: the push branches each runs on now. */
const MOVED_TO_PUSH = {
  "backend.yml": ["main", "development", "integrate/**", "!integrate/train-*"],
  "e2e.yml": ["main", "development"],
  "backend-memory.yml": ["main", "development"],
  "desktop-e2e.yml": ["main", "development"],
  "secrets-doctor.yml": ["main", "development"],
  "infra-platform.yml": ["development"],
};

test("a pull request starts only ci, deploy-plan, security-scans and the workflows filtered to their own folders", () => {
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
});

test("backend runs on pull requests into main only, never on a pull request into development", () => {
  const on = wf("backend.yml").on;
  assert.deepEqual(
    on.pull_request,
    { branches: ["main"] },
    "backend: pull requests into main, no paths",
  );
  assert.ok(
    !on.pull_request.branches.includes("development"),
    "backend: never on a PR into development",
  );
  assert.equal("pull_request_target" in on, false, "backend: no pull_request_target");
  // A pull request into main always plans the full suite (notes only: nothing).
  assert.match(
    text("backend.yml"),
    /elif \[ "\$BASE_REF" = main \]; then plan --full-unless-notes "pull request into main"/,
  );
});

test("no backend deploy can start from a pull request", () => {
  const jobs = wf("backend.yml").jobs;
  assert.match(
    jobs.deploy.if,
    /\(github\.event_name == 'workflow_dispatch' \|\|\s*\(github\.event_name == 'push' &&/,
  );
  assert.doesNotMatch(jobs.deploy.if, /pull_request/);
  assert.match(jobs["approve-production"].if, /github\.event_name == 'workflow_dispatch'/);
  assert.match(jobs["prod-region-guard"].if, /inputs\.env == 'prod'/);
});

test("backend, e2e, backend memory, desktop-e2e, secrets-doctor and infra-platform run on the push; only backend also on a PR into main", () => {
  for (const [file, branches] of Object.entries(MOVED_TO_PUSH)) {
    const on = wf(file).on;
    if (file === "backend.yml")
      assert.deepEqual(
        on.pull_request?.branches,
        ["main"],
        `${file}: pull requests into main only`,
      );
    else assert.equal(on.pull_request, undefined, `${file}: no pull_request`);
    assert.equal("merge_group" in on, false, `${file}: no merge_group`);
    assert.deepEqual(on.push.branches, branches, `${file}: push branches`);
    assert.ok("workflow_dispatch" in on, `${file}: keeps a run by hand`);
  }
  assert.deepEqual(
    events("api-e2e.yml"),
    ["workflow_dispatch"],
    "api-e2e: by hand only, as before",
  );
});

test("the backend deploy still starts only from a push to main or integrate/launch (a push to development tests only)", () => {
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
    "infra-platform's development push never deploys",
  );
  const doctor = wf("secrets-doctor.yml").jobs.staging.if;
  assert.match(doctor, /github\.event_name != 'push'/, "a push answers the manifest job alone");
});

test("the deploy guards keep their triggers", () => {
  assert.deepEqual(events("approve-production.yml"), ["workflow_call"]);
  assert.deepEqual(events("environment-gate-check.yml"), ["workflow_dispatch"]);
  assert.deepEqual(events("deploy-plan.yml"), ["pull_request", "push"]);
});

test("the six path-filtered workflows watch their own folders", () => {
  const paths = (file, event) => wf(file).on[event].paths;
  assert.ok(
    paths("seed-coverage.yml", "pull_request").includes("services/platform/service-kit/seed/**"),
  );
  assert.ok(
    !paths("seed-coverage.yml", "pull_request").includes("services/**"),
    "seed coverage: not every service change",
  );
  assert.ok(paths("previews.yml", "pull_request").includes("apps/academorix/console/**"));
  assert.ok(paths("plumbing-tests.yml", "pull_request").includes(".github/actions/**"));
  assert.ok(paths("video-worker.yml", "pull_request").includes("workers/vision/video-analysis/**"));
  assert.ok(paths("ui-measure.yml", "push").includes("apps/academorix/console/**"));
  assert.ok(paths("landing-touch-targets.yml", "push").includes("apps/academorix/landing/**"));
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
