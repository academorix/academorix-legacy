// CI trim t5 (owner 1 Dec 2026, via the CTO: "GitHub is for deploying and distribution; all testing is done on our
// servers"; FIG-88; apps/academorix/docs/src/internal/runbooks/ci.md §0). Parses EVERY workflow and pins:
//   - no job that can run on a GitHub-hosted runner runs a test, a lint, a typecheck or a scan: such a job either
//     runs on our self-hosted labels only (vars.CI_TEST_RUNNER || vars.CI_RUNNER, no hosted fallback) or never runs;
//   - every deploy / release job (a job holding a GitHub Environment) needs the box gate (.github/workflows/box-gate.yml:
//     the commit status `box-gate/green` on the exact SHA), except the few listed below with their reason;
//   - no workflow can post its own pass (no `statuses: write`, no `write-all`);
//   - nothing heavy on a pull request: only deploy-plan (change detection) and previews' `closed` clean-up listen;
//   - the box side: box-gate-verdict refuses a success without both halves of the box gate, and writes one line per
//     verdict for the relay (no credential in it); the guard script decides from the newest status only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import {
  BOX_GATE_CONTEXT,
  BOX_GATE_STAGING_FAST_CONTEXT,
  boxGateVerdict,
  boxGateVerdictFor,
  parsePosters,
  parseTarget,
} from "../../src/core/scripts/ci/box-gate-status.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..", "..", "..");
const workflows = join(repo, ".github", "workflows");
const files = readdirSync(workflows)
  .filter((f) => f.endsWith(".yml"))
  .sort();
/** @type {Record<string, any>} */
const wf = Object.fromEntries(
  files.map((f) => [f, parse(readFileSync(join(workflows, f), "utf8"))]),
);
const text = (f) => readFileSync(join(workflows, f), "utf8");
const events = (f) => {
  const on = wf[f].on;
  return typeof on === "string" ? [on] : Array.isArray(on) ? on : Object.keys(on ?? {});
};

/** Our self-hosted runners: backend.yml's labels, with no GitHub-hosted fallback. */
const SELF = "${{ vars.CI_TEST_RUNNER || vars.CI_RUNNER }}";
const BOX_GATE = "./.github/workflows/box-gate.yml";

/** What a test, lint, typecheck or scan looks like in a step's `run`. */
const CHECK_RX = [
  /\bencore test\b/,
  /\bplaywright (test|install)\b/,
  /\bpytest\b/,
  /\bvitest\b/,
  /\bnode --test\b/,
  /\bturbo run\b[^\n]*\b(lint|typecheck|test)\b/,
  /\bpnpm\b[^\n]*\s(test|lint|typecheck)(\s|$|:)/,
  /\bacademorix (test|check)\b/,
  /\bcheck(-| )format\b/,
  /\bosv-scanner\b/,
  /\bactionlint\b/,
  /\bzizmor\b/,
  /\bshellcheck\b/,
  /\bterraform (fmt|validate|test)\b/,
  /\bcdk synth\b/,
  /\.test\.sh\b/,
  /\bfull-checks\.sh\b/,
  /\bdependency-scan\.mjs\b/,
  /\bsecrets manifest --check\b/,
];
/** @param {any} job */
const runsOf = (job) => (job.steps ?? []).map((s) => String(s.run ?? "")).join("\n");
/** @param {any} job */
const checks = (job) => CHECK_RX.filter((rx) => rx.test(runsOf(job))).map(String);

/** A job's `if` as a string ('' when none). */
const ifOf = (job) =>
  job.if === false
    ? "false"
    : String(job.if ?? "")
        .replace(/^\$\{\{\s*|\s*\}\}$/g, "")
        .trim();
const needsOf = (job) => [].concat(job.needs ?? []);

/** Jobs that can never run: `if: false` / `false && ...`, or needing such a job with no always() / !cancelled(). */
function disabledJobs(w) {
  const off = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, job] of Object.entries(w.jobs ?? {})) {
      if (off.has(id)) continue;
      const cond = ifOf(job);
      const own = cond === "false" || /^false\s*&&/.test(cond);
      const forced = /always\(\)|!cancelled\(\)|failure\(\)/.test(cond);
      const viaNeeds = !forced && needsOf(job).some((n) => off.has(n));
      if (own || viaNeeds) {
        off.add(id);
        grew = true;
      }
    }
  }
  return off;
}

/** Does this job run only on our self-hosted runners? */
function selfHostedOnly(file, id, job) {
  const ro = job["runs-on"];
  if (ro === SELF) return true;
  // backend.yml's shards: the planner writes our label into every row (ENCORE_SELF_HOSTED_ONLY, pinned below).
  if (file === "backend.yml" && id === "test" && ro === "${{ matrix.runner }}") return true;
  // A matrix whose every row names our label.
  if (ro === "${{ matrix.runner }}") {
    const rows = job.strategy?.matrix?.include ?? [];
    return rows.length > 0 && rows.every((r) => r.runner === SELF);
  }
  return false;
}

test("no job that can land on a GitHub-hosted runner runs a test, lint, typecheck or scan", () => {
  const offenders = [];
  for (const f of files) {
    const off = disabledJobs(wf[f]);
    for (const [id, job] of Object.entries(wf[f].jobs ?? {})) {
      if (job.uses || off.has(id)) continue;
      const found = checks(job);
      if (found.length > 0 && !selfHostedOnly(f, id, job))
        offenders.push(
          `${f} ${id} (runs-on ${JSON.stringify(job["runs-on"])}): ${found.join(", ")}`,
        );
    }
  }
  assert.deepEqual(offenders, [], offenders.join("\n"));
  // Not vacuous: the patterns do see the suites that moved to our runners.
  for (const [f, id] of [
    ["ci.yml", "verify"],
    ["backend.yml", "test"],
    ["security-scans.yml", "dependencies"],
    ["security-scans.yml", "workflows"],
    ["plumbing-tests.yml", "plumbing"],
    ["e2e.yml", "e2e"],
    ["secrets-doctor.yml", "manifest"],
    ["infra-platform.yml", "test"],
  ])
    assert.ok(checks(wf[f].jobs[id]).length > 0, `${f} ${id} is seen as a check`);
});

test("backend.yml's shards: every row on our runners (ENCORE_SELF_HOSTED_ONLY), only on a run by hand with run-tests", () => {
  const b = wf["backend.yml"];
  const plan = b.jobs.changes.steps.find((s) => s.id === "plan");
  assert.equal(plan.env.ENCORE_SELF_RUNNER, SELF);
  assert.equal(plan.env.ENCORE_SELF_HOSTED_ONLY, "true");
  assert.equal(b.jobs.changes["runs-on"], SELF);
  assert.equal(b.jobs["encore-tests"]["runs-on"], SELF);
  assert.equal(
    ifOf(b.jobs.changes),
    "github.event_name == 'workflow_dispatch' && inputs.run-tests && inputs.sha == ''",
  );
  assert.equal(b.on.workflow_dispatch.inputs["run-tests"].default, false);
  assert.deepEqual(needsOf(b.jobs.test), ["changes"]);
  // The deploy never waits for the suite.
  assert.ok(!needsOf(b.jobs.deploy).includes("encore-tests"));
  assert.doesNotMatch(ifOf(b.jobs.deploy), /encore-tests/);
});

/** Jobs that hold a GitHub Environment but need no box gate, each with why. */
const NO_BOX_GATE = {
  "content-import.yml import": "CMS content into Sanity, no code ships; behind approve-production",
  "environment-gate-check.yml production": "prints the Environment's gate, deploys nothing",
  "environment-gate-check.yml mobile-production": "prints the Environment's gate, deploys nothing",
  "environment-gate-check.yml desktop-production": "prints the Environment's gate, deploys nothing",
  "previews.yml closed": "clean-up when a pull request closes (the EAS branch, the comment)",
  "previews.yml frontends":
    "never runs: previews listens to `closed` only, which its `if` excludes",
  "previews.yml mobile": "never runs: previews listens to `closed` only, which its `if` excludes",
  "secrets-doctor.yml staging":
    "nightly presence check of staging's secrets (names only), deploys nothing",
  "seed-staging.yml seed": "loads the demo world into staging by hand (data, no code)",
};
/** The deploy and release jobs t5 put behind the box gate (the computed set must hold them all). */
const DEPLOYS = [
  "backend.yml deploy",
  "frontends.yml deploy",
  "frontends.yml edge",
  "infra-platform.yml deploy-staging",
  "infra-platform.yml deploy-production",
  "release.yml mobile-build",
  "desktop-release.yml build",
  "desktop-release.yml publish",
];

/** Does `id` need (directly or through its needs) a job calling box-gate.yml, so that it cannot run without it? */
function behindBoxGate(w, id, seen = new Set()) {
  if (seen.has(id)) return false;
  seen.add(id);
  const job = w.jobs[id];
  const cond = ifOf(job);
  const forced = /always\(\)|!cancelled\(\)/.test(cond);
  for (const n of needsOf(job)) {
    const dep = w.jobs[n];
    const held = !forced || cond.includes(`needs.${n}.result == 'success'`);
    if (!held) continue;
    if (dep.uses === BOX_GATE) return true;
    if (behindBoxGate(w, n, seen)) return true;
  }
  return false;
}

test("every deploy and release job needs the box gate on the commit it ships", () => {
  const found = [];
  const missing = [];
  for (const f of files) {
    const off = disabledJobs(wf[f]);
    for (const [id, job] of Object.entries(wf[f].jobs ?? {})) {
      if (!job.environment || off.has(id)) continue;
      const key = `${f} ${id}`;
      if (NO_BOX_GATE[key]) continue;
      found.push(key);
      if (!behindBoxGate(wf[f], id)) missing.push(key);
    }
  }
  assert.deepEqual(missing, [], `deploy jobs without the box gate:\n${missing.join("\n")}`);
  for (const d of DEPLOYS) assert.ok(found.includes(d), `${d} is a deploy job behind the box gate`);
  // previews' build jobs really never run: the only event is `closed`, and their `if` excludes it.
  assert.deepEqual(wf["previews.yml"].on.pull_request.types, ["closed"]);
  for (const id of ["frontends", "mobile", "comment"])
    assert.match(ifOf(wf["previews.yml"].jobs[id]), /github\.event\.action != 'closed'/, id);
});

test("each box-gate caller reads the commit it ships, with statuses: read and nothing more", () => {
  const callers = [];
  for (const f of files)
    for (const [id, job] of Object.entries(wf[f].jobs ?? {}))
      if (job.uses === BOX_GATE) {
        callers.push(`${f} ${id}`);
        assert.equal(id, "box-gate", `${f}: the guard job is named box-gate`);
        assert.deepEqual(job.permissions, { contents: "read", statuses: "read" }, f);
        const sha = job.with?.sha;
        assert.ok(
          sha === "${{ github.sha }}" ||
            (sha === "${{ inputs.sha || github.sha }}" && f === "backend.yml"),
          `${f}: sha ${sha}`,
        );
      }
  assert.deepEqual(callers.sort(), [
    "backend.yml box-gate",
    "desktop-release.yml box-gate",
    "frontends.yml box-gate",
    "infra-platform.yml box-gate",
    "release.yml box-gate",
  ]);
  // The reusable guard: a call only, no secret, reads statuses, runs the one script.
  const g = wf["box-gate.yml"];
  assert.deepEqual(events("box-gate.yml"), ["workflow_call"]);
  assert.equal(g.on.workflow_call.inputs.sha.required, true);
  const job = g.jobs["box-gate"];
  assert.deepEqual(job.permissions, { contents: "read", statuses: "read" });
  assert.doesNotMatch(text("box-gate.yml"), /secrets\./);
  assert.match(runsOf(job), /box-gate-status\.script\.mjs "\$SHA"/);
  assert.equal(job.steps.find((s) => s.run).env.SHA, "${{ inputs.sha }}");
  // Staging only (owner, 3 Dec 2026): the target input defaults to production and reaches the script.
  const target = g.on.workflow_call.inputs.target;
  assert.equal(target.required, false);
  assert.equal(target.default, "production");
  assert.equal(job.steps.find((s) => s.run).env.BOX_GATE_TARGET, "${{ inputs.target }}");
});

test("backend staging refuses a production Encore environment", () => {
  assert.match(
    text("backend.yml"),
    /if \[ "\$DEPLOY_TARGET" = staging \]; then\n\s+case "\$ENCORE_ENV" in\n\s+prod\|prod-\*\|production\|production-\*\)/,
  );
});

test("only frontends and backend may pass target staging, and only when the env is exactly staging", () => {
  const STAGING_ONLY =
    "${{ (inputs.env || (github.ref == 'refs/heads/integrate/launch' && 'dev' || 'staging')) == 'staging' && 'staging' || 'production' }}";
  for (const f of files)
    for (const [id, job] of Object.entries(wf[f].jobs ?? {}))
      if (job.uses === BOX_GATE) {
        const t = job.with?.target;
        if (f === "frontends.yml" || f === "backend.yml")
          assert.equal(t, STAGING_ONLY, `${f} ${id}: target`);
        else assert.equal(t, undefined, `${f} ${id}: no target, so production rules apply`);
      }
});

test("no workflow can post a commit status (so no run can fake box-gate/green)", () => {
  /** Every `permissions` block of a workflow: the top level and each job's. */
  const blocks = (w) => [w.permissions, ...Object.values(w.jobs ?? {}).map((j) => j.permissions)];
  for (const f of files)
    for (const p of blocks(wf[f])) {
      assert.notEqual(p, "write-all", f);
      if (p && typeof p === "object") assert.notEqual(p.statuses, "write", f);
    }
});

test("pull requests start only deploy-plan (change detection) and previews' clean-up; no pull_request_target", () => {
  const onPr = files.filter((f) => events(f).includes("pull_request"));
  assert.deepEqual(onPr, ["deploy-plan.yml", "previews.yml"]);
  for (const f of files) assert.ok(!events(f).includes("pull_request_target"), f);
  for (const [id, job] of Object.entries(wf["deploy-plan.yml"].jobs))
    assert.deepEqual(checks(job), [], `deploy-plan ${id} runs no test`);
  // Dependabot / Renovate pull requests therefore start no test job at all.
  for (const f of files) assert.ok(!events(f).includes("merge_group"), `${f}: no merge_group`);
});

test("every workflow whose tests moved off GitHub-hosted runners keeps a run by hand", () => {
  for (const f of [
    "api-e2e.yml",
    "backend-memory.yml",
    "backend.yml",
    "browser-run.yml",
    "ci.yml",
    "desktop-e2e.yml",
    "e2e.yml",
    "full-checks.yml",
    "infra-platform.yml",
    "landing-touch-targets.yml",
    "mobile-e2e.yml",
    "plumbing-tests.yml",
    "secrets-all-refs.yml",
    "secrets-doctor.yml",
    "security-scans.yml",
    "seed-coverage.yml",
    "sites-smoke.yml",
    "ui-measure.yml",
    "update-snapshots.yml",
    "video-worker.yml",
  ])
    assert.ok(events(f).includes("workflow_dispatch"), f);
});

test("a push starts work only where it deploys, releases, detects changes or measures on our runners", () => {
  const onPush = files.filter((f) => events(f).includes("push")).sort();
  assert.deepEqual(onPush, [
    "backend.yml",
    "deploy-plan.yml",
    "desktop-release.yml",
    "frontends.yml",
    "landing-touch-targets.yml",
    "measure-hosted.yml",
    "release.yml",
    "sites-smoke.yml",
    "ui-measure.yml",
  ]);
  assert.deepEqual(wf["backend.yml"].on.push.branches, ["main", "integrate/launch"]);
});

// --- the guard script ------------------------------------------------------------------------------------------

test("the guard decides from the newest box-gate/green only", () => {
  const s = (state, login = "relay", context = BOX_GATE_CONTEXT, description = "") => ({
    context,
    state,
    description,
    creator: { login },
  });
  assert.equal(BOX_GATE_CONTEXT, "box-gate/green");
  assert.equal(boxGateVerdict([]).ok, false);
  assert.equal(
    boxGateVerdict([s("success", "relay", "box-green")]).ok,
    false,
    "box-green alone is not the gate",
  );
  assert.equal(boxGateVerdict([s("success")]).ok, true);
  assert.equal(boxGateVerdict([s("failure"), s("success")]).ok, false, "the newest is a failure");
  assert.equal(boxGateVerdict([s("pending")]).ok, false);
  assert.equal(boxGateVerdict([s("error")]).ok, false);
  assert.equal(
    boxGateVerdict([s("success"), s("failure")]).ok,
    true,
    "a later pass replaces an older failure",
  );
  assert.equal(boxGateVerdict([s("success", "someone")], { posters: ["relay"] }).ok, false);
  assert.equal(boxGateVerdict([s("success", "relay")], { posters: ["relay"] }).ok, true);
  assert.equal(boxGateVerdict(/** @type {any} */ ({ message: "Not Found" })).ok, false);
  assert.deepEqual(parsePosters(" a, b  c,"), ["a", "b", "c"]);
  assert.deepEqual(parsePosters(undefined), []);
});

test("staging may pass on box-gate/staging-fast; production never does", () => {
  const s = (state, context, login = "relay") => ({
    context,
    state,
    description: "",
    creator: { login },
  });
  const fastOk = [s("success", BOX_GATE_STAGING_FAST_CONTEXT)];
  assert.equal(BOX_GATE_STAGING_FAST_CONTEXT, "box-gate/staging-fast");
  // Production (the default, and any unknown or misspelt target) ignores the fast verdict.
  assert.equal(boxGateVerdictFor(fastOk).ok, false);
  assert.equal(boxGateVerdictFor(fastOk, { target: "production" }).ok, false);
  assert.equal(boxGateVerdictFor(fastOk, { target: "Staging" }).ok, false);
  assert.equal(boxGateVerdictFor(fastOk, { target: "staging-ish" }).ok, false);
  assert.equal(parseTarget(undefined), "production");
  assert.equal(parseTarget(" staging "), "staging");
  // Staging accepts either verdict, newest-wins per context, posters still apply.
  assert.equal(boxGateVerdictFor(fastOk, { target: "staging" }).ok, true);
  assert.equal(boxGateVerdictFor([s("success", BOX_GATE_CONTEXT)], { target: "staging" }).ok, true);
  assert.equal(
    boxGateVerdictFor(
      [s("failure", BOX_GATE_STAGING_FAST_CONTEXT), s("success", BOX_GATE_STAGING_FAST_CONTEXT)],
      {
        target: "staging",
      },
    ).ok,
    false,
    "the newest fast verdict is a failure",
  );
  assert.equal(
    boxGateVerdictFor(fastOk, { target: "staging", posters: ["someone-else"] }).ok,
    false,
  );
  // A red full gate on the commit is never overridden by the fast verdict; a missing or pending one is.
  const fastAnd = (fullState) => [
    s("success", BOX_GATE_STAGING_FAST_CONTEXT),
    s(fullState, BOX_GATE_CONTEXT),
  ];
  assert.equal(boxGateVerdictFor(fastAnd("failure"), { target: "staging" }).ok, false);
  assert.equal(boxGateVerdictFor(fastAnd("error"), { target: "staging" }).ok, false);
  assert.equal(boxGateVerdictFor(fastAnd("pending"), { target: "staging" }).ok, true);
  // The full gate keeps its meaning for production.
  assert.equal(
    boxGateVerdictFor([s("success", BOX_GATE_CONTEXT)], { target: "production" }).ok,
    true,
  );
});

test("the guard script refuses a short sha and a missing token before any call", () => {
  const script = join(
    repo,
    "packages/academorix/cli/src/core/scripts/ci/box-gate-status.script.mjs",
  );
  const short = spawnSync(process.execPath, [script, "abc"], { encoding: "utf8", env: {} });
  assert.equal(short.status, 1);
  assert.match(short.stdout, /full 40-hex/);
  const noToken = spawnSync(process.execPath, [script, "a".repeat(40)], {
    encoding: "utf8",
    env: {},
  });
  assert.equal(noToken.status, 1);
  assert.match(noToken.stdout, /GITHUB_TOKEN and GITHUB_REPOSITORY are required/);
});

// --- the box side ------------------------------------------------------------------------------------------------

const VERDICT = join(repo, "packages/academorix/cli/src/core/scripts/box/box-gate-verdict");
const CHECKS = join(repo, "packages/academorix/cli/src/core/scripts/box/box-gate-checks.sh");
const tmp = mkdtempSync(join(tmpdir(), "box-gate-verdict-test-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** A hub with one commit, and an empty state folder. */
function world() {
  const dir = mkdtempSync(join(tmp, "w-"));
  const hub = join(dir, "hub");
  const who = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid" };
  const env = {
    ...process.env,
    ...who,
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  const git = (...a) => spawnSync("git", a, { cwd: hub, encoding: "utf8", env });
  mkdirSync(hub);
  git("init", "-q");
  writeFileSync(join(hub, "a"), "a\n");
  git("add", "a");
  git("commit", "-q", "-m", "a");
  const sha = git("rev-parse", "HEAD").stdout.trim();
  const state = join(dir, "state");
  mkdirSync(join(state, "box-gate", "checks"), { recursive: true });
  const verdict = (...args) =>
    spawnSync("bash", [VERDICT, ...args], {
      encoding: "utf8",
      env: { ...process.env, BOX_STATE: state, BOX_HUB: join(hub, ".git") },
    });
  const tsv = () => {
    try {
      return readFileSync(join(state, "box-gate-status.tsv"), "utf8");
    } catch {
      return "";
    }
  };
  return { sha, state, verdict, tsv };
}

test("box-gate-verdict: success only with box-green AND the checks green for that exact SHA", () => {
  const w = world();
  assert.match(w.verdict("abc", "success", "x").stderr, /full 40-hex/);
  assert.match(w.verdict("f".repeat(40), "success", "x").stderr, /not a commit in the hub/);
  assert.match(w.verdict(w.sha, "maybe", "x").stderr, /success or failure/);
  // No suite evidence.
  let r = w.verdict(w.sha, "success", "green");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no box-green pass/);
  // The suite passed (box-green.log, the academorix-deploy rule), but no checks record.
  writeFileSync(join(w.state, "box-green.log"), `2026-12-01T00:00Z t ${w.sha} DONE\n`);
  r = w.verdict(w.sha, "success", "green");
  assert.match(r.stderr, /no box gate checks record/);
  // Checks failed.
  writeFileSync(
    join(w.state, "box-gate", "checks", `${w.sha}.log`),
    "PASS  format\nFAIL  lint\nRESULT fail\n",
  );
  r = w.verdict(w.sha, "success", "green");
  assert.match(r.stderr, /did not pass \(RESULT fail\)/);
  assert.equal(w.tsv(), "");
  // Both green: one line, four columns, the description on one line.
  writeFileSync(join(w.state, "box-gate", "checks", `${w.sha}.log`), "PASS  format\nRESULT pass\n");
  r = w.verdict(w.sha, "success", "suite + checks\tgreen\non train 30", "train-30");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.tsv(), `${w.sha}\tsuccess\tsuite + checks green on train 30\ttrain-30\n`);
  // A newest box-green failure in the tsv refuses, whatever the log says.
  writeFileSync(
    join(w.state, "box-green-status.tsv"),
    `${w.sha}\tsuccess\tok\tb1\n${w.sha}\tfailure\t3 new reds\tb2\n`,
  );
  r = w.verdict(w.sha, "success", "green");
  assert.match(r.stderr, /newest verdict for .* is 'failure'/);
  // A failure is always written.
  r = w.verdict(w.sha, "failure", "lint red");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.tsv().trim().split("\n").at(-1), `${w.sha}\tfailure\tlint red\tbox-gate`);
});

test("box-gate-verdict and box-gate-checks.sh hold no credential and call nothing on GitHub", () => {
  for (const f of [VERDICT, CHECKS]) {
    const t = readFileSync(f, "utf8");
    assert.doesNotMatch(t, /\bgh (api|auth)\b|api\.github\.com|GITHUB_TOKEN|GH_TOKEN|curl /, f);
    assert.equal(spawnSync("bash", ["-n", f]).status, 0, `${f} parses`);
  }
  // The checks script covers every job t5 took off GitHub-hosted runners that the box did not run yet.
  const c = readFileSync(CHECKS, "utf8");
  for (const step of [
    "verify",
    "security",
    "plumbing",
    "secrets",
    "video-worker",
    "infra-platform",
    "edge",
  ])
    assert.match(c, new RegExp(`^    ${step}\\)`, "m"), step);
  assert.match(c, /STEPS=\(verify security plumbing secrets video-worker infra-platform edge\)/);
});

test("box-gate-verdict staging-fast: only a green fast gate on the tip, and only the box's own clean merge of it", () => {
  const dir = mkdtempSync(join(tmp, "sf-"));
  const hub = join(dir, "hub");
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  const git = (...a) => spawnSync("git", a, { cwd: hub, encoding: "utf8", env });
  const head = () => git("rev-parse", "HEAD").stdout.trim();
  mkdirSync(hub);
  git("init", "-q", "-b", "development");
  writeFileSync(join(hub, "a"), "a\n");
  git("add", "a");
  git("commit", "-q", "-m", "base");
  const base = head();
  git("checkout", "-q", "-b", "train");
  writeFileSync(join(hub, "t"), "train\n");
  git("add", "t");
  git("commit", "-q", "-m", "train tip");
  const tip = head();
  git("checkout", "-q", "development");
  writeFileSync(join(hub, "d"), "dev moved\n");
  git("add", "d");
  git("commit", "-q", "-m", "dev moved");
  git("merge", "-q", "--no-ff", "-m", "merge train", "train");
  const merge = head();
  // A merge whose tree is NOT the clean merge (an extra file sneaked into the merge commit).
  git("checkout", "-q", "-b", "evil", `${merge}^1`);
  git("merge", "-q", "--no-ff", "--no-commit", "train");
  writeFileSync(join(hub, "x"), "not reviewed\n");
  git("add", "x");
  git("commit", "-q", "-m", "merge train plus x");
  const evil = head();
  const state = join(dir, "state");
  mkdirSync(join(state, "box-gate", "fast"), { recursive: true });
  const run = (...args) =>
    spawnSync("bash", [VERDICT, ...args], {
      encoding: "utf8",
      env: { ...process.env, BOX_STATE: state, BOX_HUB: join(hub, ".git") },
    });
  const out = () => {
    try {
      return readFileSync(join(state, "box-gate-staging-status.tsv"), "utf8");
    } catch {
      return "";
    }
  };
  // No tip argument, no record, a record that is not green: refused, nothing written.
  assert.match(run(merge, "staging-fast", "d", "t1").stderr, /gated train tip as argument 5/);
  assert.match(run(merge, "staging-fast", "d", "t1", tip).stderr, /no fast gate record/);
  writeFileSync(join(state, "box-gate", "fast", `${tip}.log`), `FASTGATE HOLD ${tip}\n`);
  assert.match(run(merge, "staging-fast", "d", "t1", tip).stderr, /did not end green/);
  assert.equal(out(), "");
  writeFileSync(join(state, "box-gate", "fast", `${tip}.log`), `x\nFASTGATE GREEN ${tip}\n`);
  // The base is neither the tip nor a merge of it; the evil merge is not the box's clean merge.
  assert.match(
    run(base, "staging-fast", "d", "t1", tip).stderr,
    /neither the tip nor a merge commit/,
  );
  assert.match(
    run(evil, "staging-fast", "d", "t1", tip).stderr,
    /first parent .* neither in the tip/,
  );
  assert.equal(out(), "");
  // The tip itself passes. The clean merge's first parent ("dev moved") is not in the tip's history and has no gate
  // line of its own, so it is refused; once the box passed that parent, the merge passes. Never box-gate-status.tsv.
  assert.equal(run(tip, "staging-fast", "fast gate green", "t1", tip).status, 0);
  assert.match(
    run(merge, "staging-fast", "d", "t2", tip).stderr,
    /first parent .* neither in the tip's history/,
  );
  const p1 = git("rev-parse", `${merge}^1`).stdout.trim();
  writeFileSync(join(state, "box-gate-staging-status.tsv"), `${out()}${p1}\tsuccess\tprev\tp\n`);
  assert.match(run(evil, "staging-fast", "d", "t1", tip).stderr, /is not the box's clean merge/);
  assert.equal(run(merge, "staging-fast", "fast gate green", "t2", tip).status, 0);
  assert.equal(
    out(),
    `${tip}\tsuccess\tfast gate green\tt1\n${p1}\tsuccess\tprev\tp\n${merge}\tsuccess\tfast gate green\tt2\n`,
  );
  assert.throws(() => readFileSync(join(state, "box-gate-status.tsv"), "utf8"));
  // A full gate that judged the SHA red is never overridden by the fast verdict.
  writeFileSync(join(state, "box-gate-status.tsv"), `${merge}\tfailure\tchecks red\tfull\n`);
  assert.match(run(merge, "staging-fast", "d", "t3", tip).stderr, /judged .* red/);
  assert.doesNotMatch(out(), /\tt3\n/);
});
