// CI trim t5c (FIG-88; CTO security ruling and land order option 3, 1 Dec 2026; apps/academorix/docs/src/internal/runbooks/ci.md
// §0 "The deploy runner"). Pins, over the real workflows and small synthetic ones:
//   - every deploy job takes the ONE deploy runner line (box-gate.yml `outputs.deploy-runner`), needs box-gate directly
//     and binds a GitHub Environment (where its secrets live);
//   - the line holds one of its two states: `ubuntu-latest` today, `acx-deploy` after the switch pull request; BOTH states
//     pass the deploy-runner check and the production-hosted guard (ACA-2115) over the real workflows;
//   - no non-deploy job takes the line or names `acx-deploy`, and no pull request, merge queue, chained run or Dependabot
//     branch can start a workflow holding a deploy job;
//   - the runbook's setup keeps the runner ephemeral, dedicated and label-only, and the token out of every file.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkDeployRunner,
  DEPLOY_LABEL,
  DEPLOY_RUNNER_EXPR,
  DEPLOY_RUNNER_JOBS,
  DEPLOY_RUNNER_STATES,
  DEPLOY_RUNNER_TODAY,
  environmentNames,
  loadWorkflows,
  readDeployRunner,
  takesLine,
} from "../../src/core/scripts/ci/deploy-runner.script.mjs";
import { check as prodHosted } from "../../src/core/scripts/ci/prod-jobs-hosted.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..", "..", "..");
const dir = join(repo, ".github", "workflows");
const real = loadWorkflows(dir);
const wf = Object.fromEntries(real);

test("the line: one literal in box-gate.yml, exposed as the workflow's output, GitHub-hosted in this land", () => {
  assert.deepEqual(DEPLOY_RUNNER_STATES, ["ubuntu-latest", "acx-deploy"]);
  const { value, problems } = readDeployRunner(real);
  assert.deepEqual(problems, []);
  // The switch pull request (after the owner registered acx-deploy and a dry dispatch picked a job up) changes the
  // line in box-gate.yml and DEPLOY_RUNNER_TODAY together; nothing else.
  assert.equal(value, DEPLOY_RUNNER_TODAY);
  assert.equal(DEPLOY_RUNNER_TODAY, "ubuntu-latest");
  // Exactly one line in the file names a runner for deploys.
  const text = readFileSync(join(dir, "box-gate.yml"), "utf8");
  assert.equal(text.match(/^\s+deploy-runner: (ubuntu-latest|acx-deploy)\b/gm)?.length, 1);
});

for (const state of DEPLOY_RUNNER_STATES)
  test(`state ${state}: every deploy job on the line, no other job reaches ${DEPLOY_LABEL}, the ACA-2115 guard passes`, () => {
    assert.deepEqual(checkDeployRunner(real, { value: state }), []);
    assert.deepEqual(prodHosted(dir, undefined, { deployRunner: state }), []);
  });

test("any other state of the line is refused by both checks", () => {
  for (const bad of ["academorix-ci", "self-hosted", "${{ vars.CI_RUNNER }}", ""]) {
    assert.notDeepEqual(checkDeployRunner(real, { value: bad }), [], bad);
    const v = prodHosted(dir, undefined, { deployRunner: bad });
    // Every deploy job holding a credential or reaching production is named.
    for (const key of DEPLOY_RUNNER_JOBS) {
      const [file, id] = key.split(" ");
      assert.ok(
        v.some((l) => l.startsWith(`${file} job ${id}:`)),
        `${bad}: ${key} refused`,
      );
    }
  }
});

test("the deploy jobs: exactly the listed ones take the line, each needs box-gate and binds a deploy Environment", () => {
  const taking = [];
  for (const [f, w] of real)
    for (const [id, job] of Object.entries(w.jobs ?? {}))
      if (takesLine(w, job)) taking.push(`${f} ${id}`);
  assert.deepEqual(taking.sort(), [...DEPLOY_RUNNER_JOBS].sort());
  for (const key of DEPLOY_RUNNER_JOBS) {
    const [f, id] = key.split(" ");
    const job = wf[f].jobs[id];
    assert.equal(job["runs-on"], DEPLOY_RUNNER_EXPR, key);
    assert.ok([].concat(job.needs).includes("box-gate"), `${key} needs box-gate`);
    assert.equal(wf[f].jobs["box-gate"].uses, "./.github/workflows/box-gate.yml", key);
    assert.ok(environmentNames(job.environment)?.length, `${key} binds an Environment`);
  }
  // The desktop signing builds stay GitHub-hosted (macOS, Windows): the only hosted builds after the switch.
  const build = wf["desktop-release.yml"].jobs.build;
  assert.equal(build["runs-on"], "${{ matrix.os }}");
  const oses = build.strategy.matrix.include.map((r) => r.os);
  assert.ok(oses.includes("macos-latest") && oses.includes("windows-latest"));
});

test("no pull request, merge queue or Dependabot branch starts a workflow holding a deploy job", () => {
  for (const f of new Set(DEPLOY_RUNNER_JOBS.map((k) => k.split(" ")[0]))) {
    const on = wf[f].on;
    const events = Object.keys(on);
    for (const e of [
      "pull_request",
      "pull_request_target",
      "merge_group",
      "workflow_run",
      "workflow_call",
    ])
      assert.ok(!events.includes(e), `${f}: no ${e}`);
    for (const b of on.push?.branches ?? [])
      assert.match(b, /^(main|integrate\/launch)$/, `${f}: push ${b}`);
  }
});

// --- synthetic workflows --------------------------------------------------------------------------------------

const tmp = mkdtempSync(join(tmpdir(), "deploy-runner-test-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const BOX_GATE = `name: box gate
on:
  workflow_call:
    inputs:
      sha: { type: string, required: true }
    outputs:
      deploy-runner:
        value: \${{ jobs.box-gate.outputs.deploy-runner }}
permissions: {}
jobs:
  box-gate:
    runs-on: ubuntu-latest
    permissions: { contents: read, statuses: read }
    outputs:
      deploy-runner: LINE
    steps:
      - run: echo
`;

/** A folder with box-gate.yml (its line set to `line`) and `files`; the deploy-runner violations for it. */
function run(files, line = "ubuntu-latest") {
  const d = mkdtempSync(join(tmp, "w-"));
  mkdirSync(join(d, "workflows"));
  writeFileSync(join(d, "workflows", "box-gate.yml"), BOX_GATE.replace("LINE", line));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(d, "workflows", name), text);
  return { dir: join(d, "workflows"), v: checkDeployRunner(loadWorkflows(join(d, "workflows"))) };
}

/** backend.yml with a deploy job; `extra` adds jobs, `on` replaces the triggers. */
const backend = ({
  on = "  push:\n    branches: [main]\n  workflow_dispatch:",
  deploy = {},
  extra = "",
} = {}) => `on:
${on}
jobs:
  box-gate:
    uses: ./.github/workflows/box-gate.yml
    permissions: { contents: read, statuses: read }
    with:
      sha: \${{ github.sha }}
  deploy:
    needs: ${deploy.needs ?? "[box-gate]"}
    runs-on: ${deploy.runsOn ?? DEPLOY_RUNNER_EXPR}
    environment: ${deploy.environment ?? "staging"}
    steps:
      - run: echo \${{ secrets.ENCORE_CLIENT_SECRET }}
${extra}`;

/** Only backend.yml's deploy is listed in the synthetic folder: the others are reported missing; keep the rest. */
const own = (v) => v.filter((l) => !l.endsWith(": the deploy job is missing"));

test("synthetic: a correct deploy job passes in both states", () => {
  for (const line of DEPLOY_RUNNER_STATES)
    assert.deepEqual(own(run({ "backend.yml": backend() }, line).v), []);
});

test("synthetic: a deploy job off the line, without box-gate, or without an Environment is refused", () => {
  assert.match(
    own(run({ "backend.yml": backend({ deploy: { runsOn: "ubuntu-latest" } }) }).v).join("\n"),
    /must say runs-on/,
  );
  assert.match(
    own(run({ "backend.yml": backend({ deploy: { needs: "[]" } }) }).v).join("\n"),
    /needs the box-gate job/,
  );
  assert.match(
    own(run({ "backend.yml": backend({ deploy: { environment: "preview" } }) }).v).join("\n"),
    /not a deploy Environment/,
  );
  assert.match(
    own(run({ "backend.yml": backend({ deploy: { environment: "''" } }) }).v).join("\n"),
    /binds no GitHub Environment/,
  );
});

test("synthetic: a test job naming acx-deploy or taking the line is refused, a label, a matrix or a group alike", () => {
  for (const runsOn of [
    "acx-deploy",
    "[self-hosted, acx-deploy]",
    "{ group: deploys, labels: [acx-deploy] }",
    "${{ matrix.r }}\n    strategy:\n      matrix:\n        r: [ubuntu-latest, acx-deploy]",
    "${{ github.event_name == 'push' && 'acx-deploy' || 'ubuntu-latest' }}",
    DEPLOY_RUNNER_EXPR + "\n    needs: [box-gate]",
  ]) {
    const extra = `  test:\n    runs-on: ${runsOn}\n    steps:\n      - run: pnpm test\n`;
    const v = own(run({ "backend.yml": backend({ extra }) }).v);
    assert.ok(
      v.some((l) =>
        /backend\.yml job test: (names acx-deploy|takes the deploy runner line)/.test(l),
      ),
      runsOn,
    );
  }
  // A test job in another workflow too.
  const v = own(
    run({
      "backend.yml": backend(),
      "ci.yml":
        "on: [push]\njobs:\n  t:\n    runs-on: acx-deploy\n    steps:\n      - run: pnpm test\n",
    }).v,
  );
  assert.deepEqual(v, ["ci.yml job t: names acx-deploy but is not a deploy job"]);
});

test("synthetic: a pull request, a chained run, a merge queue or a Dependabot branch reaching a deploy workflow is refused", () => {
  const cases = {
    "  pull_request:": /on pull_request could start/,
    "  pull_request_target:": /on pull_request_target could start/,
    "  merge_group:": /on merge_group could start/,
    "  workflow_run:\n    workflows: [ci]": /on workflow_run could start/,
    "  workflow_call:": /on workflow_call could start/,
    "  push:": /no branch or tag list/,
    "  push:\n    branches-ignore: [x]": /branches-ignore/,
    "  push:\n    branches: ['**']": /could match a Dependabot/,
    "  push:\n    branches: [dependabot/npm]": /could match a Dependabot/,
  };
  for (const [on, rx] of Object.entries(cases))
    assert.match(own(run({ "backend.yml": backend({ on }) }).v).join("\n"), rx, on);
  // A tag push (desktop-release) and a schedule are fine.
  assert.deepEqual(
    own(
      run({
        "backend.yml": backend({
          on: "  push:\n    tags: ['desktop-v*']\n  schedule:\n    - cron: '0 1 * * *'",
        }),
      }).v,
    ),
    [],
  );
});

test("synthetic: the line itself: only the two states, exposed as the workflow output", () => {
  assert.match(
    run({ "backend.yml": backend() }, "academorix-ci").v.join("\n"),
    /not one literal of ubuntu-latest \/ acx-deploy/,
  );
  const d = run({ "backend.yml": backend() });
  writeFileSync(
    join(d.dir, "box-gate.yml"),
    BOX_GATE.replace("LINE", "ubuntu-latest").replace(
      "value: ${{ jobs.box-gate.outputs.deploy-runner }}",
      "value: ubuntu-latest",
    ),
  );
  assert.match(
    checkDeployRunner(loadWorkflows(d.dir)).join("\n"),
    /on\.workflow_call\.outputs\.deploy-runner\.value must be/,
  );
});

test("synthetic: the ACA-2115 guard takes acx-deploy only for an Environment-bound job on the line", () => {
  const ok = run({ "backend.yml": backend() }, DEPLOY_LABEL);
  assert.deepEqual(prodHosted(ok.dir), []);
  const noEnv = run({ "backend.yml": backend({ deploy: { environment: "''" } }) }, DEPLOY_LABEL);
  assert.match(
    prodHosted(noEnv.dir).join("\n"),
    /backend\.yml job deploy: runs-on acx-deploy without a GitHub Environment/,
  );
  // Not through the line (no box-gate in needs): the literal label is refused as before.
  const literal = run({ "backend.yml": backend({ deploy: { runsOn: "acx-deploy" } }) });
  assert.match(prodHosted(literal.dir).join("\n"), /backend\.yml job deploy: runs-on "acx-deploy"/);
  const other = run({ "backend.yml": backend() }, "academorix-ci");
  assert.match(prodHosted(other.dir).join("\n"), /neither GitHub-hosted nor acx-deploy/);
});

test("the runbook: dedicated user, ephemeral, label only, token never in a file, never created by an agent", () => {
  const md = readFileSync(join(repo, "apps/academorix/docs/src/internal/runbooks/ci.md"), "utf8");
  const start = md.indexOf("### The deploy runner");
  assert.ok(start > 0, "the runbook has the deploy runner section");
  const rest = md.slice(start + 4);
  const s = rest.slice(0, rest.search(/\n#{2,3} /));
  assert.ok(s.length > 1000, "the runbook has the deploy runner section");
  assert.match(s, /--ephemeral/);
  assert.match(s, /--labels acx-deploy/);
  assert.match(s, /--no-default-labels/);
  assert.match(s, /box 2/);
  assert.match(s, /no sudo/i);
  assert.match(s, /owner creates the registration token/i);
  assert.match(s, /never create/i);
  assert.match(s, /GitHub Environments/);
  // The unit and the scripts read the token from a file; no token-shaped value is ever written in the runbook.
  assert.doesNotMatch(s, /--token [A-Z0-9]{20,}/);
});

test("t5d: the frontends deploy, which builds the help centre, checks out the whole history on either state of the line", () => {
  // The help centre's review gate (ACA-2696; CTO ruling 29 Nov 2026) proves each excused page on main's history, so a
  // shallow clone would refuse every excuse. The job takes the deploy line, so the acx-deploy switch moves it as is.
  const job = wf["frontends.yml"].jobs.deploy;
  assert.equal(job["runs-on"], DEPLOY_RUNNER_EXPR);
  const checkouts = job.steps.filter((st) => String(st.uses ?? "").startsWith("actions/checkout@"));
  assert.equal(checkouts.length, 1);
  assert.equal(checkouts[0].with?.["fetch-depth"], 0);
  const md = readFileSync(join(repo, "apps/academorix/docs/src/internal/runbooks/ci.md"), "utf8");
  assert.match(md, /The help centre deploy \(t5d, ACA-2696\)/);
});
