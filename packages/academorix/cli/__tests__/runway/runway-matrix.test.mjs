#!/usr/bin/env node
/* Tests for packages/academorix/cli/src/core/runway/src/functions/matrix.function.mjs (node:test; temp git trees with version 2 fixtures, the CLI through spawnSync). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  computeMatrix,
  renderMarkdown,
  renderText,
  UsageError,
} from "../../src/core/runway/src/functions/matrix.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(
  here,
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "academorix",
  "cli",
  "src",
  "core",
  "runway",
  "src",
  "functions",
  "matrix.function.mjs",
);

// ---------------------------------------------------------------------------------------------
// Fixtures

const ROOT = [
  "version: 2",
  "project: fixture",
  "drivers:",
  "  cloudflare-worker: wrangler",
  "  expo-app: eas",
  "",
].join("\n");

const env = (target, trigger = "push to main or workflow_dispatch (frontends.yml)") => ({
  trigger,
  target,
  region: "edge",
  data: "none",
  approval: "none",
});

/** A version 2 unit document; `over.legacyDeploy` replaces keys of legacy.deploy, `over.environments` the whole map. */
const unit = (key, over = {}) => ({
  version: 2,
  unit: key,
  kind: "cloudflare-worker",
  owner: { lane: "l" },
  paths: { own: [`apps/${key}`] },
  environments: over.environments ?? {
    dev: env(`${key}-dev`, "push to integrate/launch (frontends.yml)"),
    preview: env(`${key}-preview`, "pull request (previews.yml)"),
    staging: env(`${key}-staging`),
    production: env(key, "workflow_dispatch env=prod (frontends.yml)"),
  },
  legacy: {
    deploy: {
      by: "workflow",
      workflows: ["frontends.yml"],
      script: "tools/deploy.sh",
      target: key,
      fanOut: true,
      ...over.legacyDeploy,
    },
  },
});

/** Three frontends: a (order 1, also previews.yml), b (order 2, also previews.yml), c (order 3, no dev, no preview). */
const frontends = () => ({
  a: unit("a", { legacyDeploy: { order: 1, workflows: ["frontends.yml", "previews.yml"] } }),
  b: unit("b", { legacyDeploy: { order: 2, workflows: ["frontends.yml", "previews.yml"] } }),
  c: unit("c", {
    legacyDeploy: { order: 3 },
    environments: {
      staging: env("c-staging"),
      production: env("c", "workflow_dispatch env=prod, target=sites only"),
    },
  }),
});

const yamlOf = (doc) => `${JSON.stringify(doc, null, 2)}\n`; // JSON is YAML

const git = (cwd, ...args) => {
  const r = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

/**
 * A git tree: the root file, one runway.yaml per unit (apps/<key>), a first commit, then a second one that writes
 * `change` (path -> body). `extra` adds files to the first commit (path -> body).
 */
const repo = ({ units = frontends(), change = {}, extra = {}, root = ROOT } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "runway-matrix-"));
  const put = (p, body) => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  };
  if (root !== null) put("runway.yaml", root);
  for (const [key, doc] of Object.entries(units)) {
    put(`apps/${key}/runway.yaml`, typeof doc === "string" ? doc : yamlOf(doc));
    put(`apps/${key}/seed.txt`, "0");
  }
  put("README.md", "0");
  for (const [p, body] of Object.entries(extra)) put(p, body);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "one");
  for (const [p, body] of Object.entries(change)) put(p, body);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "two", "--allow-empty");
  return dir;
};

const run = (dir, ...args) => {
  const r = spawnSync(process.execPath, [script, "--root", dir, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const diff = ["--base", "HEAD~1", "--head", "HEAD"];
const json = (r) => JSON.parse(r.out);

// ---------------------------------------------------------------------------------------------
// push

test("push to main reaching two of three frontends: their targets in order, the third not mentioned", () => {
  const dir = repo({ change: { "apps/a/x.ts": "1", "apps/c/x.ts": "1" } });
  const r = run(dir, "--workflow", "frontends.yml", "--event", "push", "--ref", "main", ...diff);
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.deepEqual(m.targets, ["a", "c"]);
  assert.deepEqual(m.units, ["a", "c"]);
  assert.equal(m.any, "true");
  assert.equal(m.count, 2);
  assert.equal(m.env, "staging");
  assert.deepEqual(m.matrix.include, [
    { unit: "a", target: "a", env: "staging", driver: "wrangler", order: 1 },
    { unit: "c", target: "c", env: "staging", driver: "wrangler", order: 3 },
  ]);
  assert.equal(m.summary, "a (staging), c (staging)");
  assert.deepEqual(m.skipped, []);
  assert.match(m.reason, /2 changed file\(s\) reach 2 of 3 unit\(s\) of frontends\.yml/);
});

test("push to integrate/launch is dev: a unit with no dev environment is left out with its reason", () => {
  const dir = repo({ change: { "apps/a/x.ts": "1", "apps/c/x.ts": "1" } });
  const r = run(
    dir,
    "--workflow",
    "frontends.yml",
    "--event",
    "push",
    "--ref",
    "integrate/launch",
    ...diff,
  );
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.deepEqual(m.targets, ["a"]);
  assert.equal(m.env, "dev");
  assert.deepEqual(m.skipped, [{ unit: "c", why: "no dev environment" }]);
});

test("push to another ref deploys nothing: empty matrix, exit 0, the reason names the ref", () => {
  const dir = repo({ change: { "apps/a/x.ts": "1" } });
  const r = run(dir, "--workflow", "frontends.yml", "--event", "push", "--ref", "feat/x", ...diff);
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.equal(m.any, "false");
  assert.equal(m.count, 0);
  assert.equal(m.env, null);
  assert.match(m.reason, /no deploy for ref feat\/x/);
  assert.deepEqual(m.skipped, [{ unit: "a", why: "no deploy for this ref: checks only" }]);
});

test("an environment a push does not start (it starts by hand) is left out, not run", () => {
  const units = frontends();
  units.a.environments.staging.trigger = "workflow_dispatch env=staging only (frontends.yml)";
  const dir = repo({ units, change: { "apps/a/x.ts": "1", "apps/b/x.ts": "1" } });
  const m = json(
    run(dir, "--workflow", "frontends.yml", "--event", "push", "--ref", "main", ...diff),
  );
  assert.deepEqual(m.targets, ["b"]);
  assert.match(m.skipped[0].why, /staging is not started by a push/);
});

test("a change no unit of the workflow reaches is an empty matrix with any=false and exit 0", () => {
  const dir = repo({ change: { "README.md": "1" } });
  const r = run(dir, "--workflow", "frontends.yml", "--event", "push", "--ref", "main", ...diff);
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.equal(m.any, "false");
  assert.equal(m.count, 0);
  assert.deepEqual(m.matrix, { include: [] });
  assert.deepEqual(m.targets, []);
  assert.deepEqual(m.units, []);
  assert.equal(m.summary, "none");
  assert.match(m.reason, /0 changed file\(s\)|1 changed file\(s\) reach 0 of 3/);
});

test("an odd path means every unit of the workflow, and the reason says why", () => {
  const dir = repo({ change: { "docs/odd name.txt": "1" } });
  const m = json(
    run(dir, "--workflow", "frontends.yml", "--event", "push", "--ref", "main", ...diff),
  );
  assert.deepEqual(m.targets, ["a", "b", "c"]);
  assert.match(
    m.reason,
    /every unit of frontends\.yml is considered: 1 changed path\(s\) with unusual characters/,
  );
});

test("an unreadable diff means every unit of the workflow, exit 0", () => {
  const dir = repo();
  const r = run(
    dir,
    "--workflow",
    "frontends.yml",
    "--event",
    "push",
    "--ref",
    "main",
    "--base",
    "nope",
    "--head",
    "HEAD",
  );
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.deepEqual(m.targets, ["a", "b", "c"]);
  assert.match(m.reason, /the diff could not be read/);
});

// ---------------------------------------------------------------------------------------------
// pull_request

test("pull_request for previews.yml: only units that list previews.yml, environment preview", () => {
  const dir = repo({ change: { "apps/a/x.ts": "1", "apps/b/x.ts": "1", "apps/c/x.ts": "1" } });
  const r = run(dir, "--workflow", "previews.yml", "--event", "pull_request", ...diff);
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.deepEqual(m.targets, ["a", "b"]);
  assert.equal(m.env, "preview");
  assert.deepEqual(
    m.matrix.include.map((row) => row.env),
    ["preview", "preview"],
  );
});

test("pull_request: a unit with no preview environment is left out with its reason", () => {
  const units = frontends();
  units.b.environments = { staging: env("b-staging") };
  const dir = repo({ units, change: { "apps/a/x.ts": "1", "apps/b/x.ts": "1" } });
  const m = json(run(dir, "--workflow", "previews.yml", "--event", "pull_request", ...diff));
  assert.deepEqual(m.targets, ["a"]);
  assert.deepEqual(m.skipped, [{ unit: "b", why: "no preview environment: checks only" }]);
});

// ---------------------------------------------------------------------------------------------
// workflow_dispatch

const dispatch = (dir, ...args) =>
  run(dir, "--workflow", "frontends.yml", "--event", "workflow_dispatch", ...args);

test("dispatch staging, target all: every unit of the workflow that has the environment, no diff needed", () => {
  const dir = repo();
  const r = dispatch(dir, "--env", "staging", "--target", "all");
  assert.equal(r.code, 0, r.err);
  const m = json(r);
  assert.deepEqual(m.targets, ["a", "b", "c"]);
  assert.equal(m.env, "staging");
  assert.match(m.reason, /manual run of frontends\.yml: env staging, target all/);
});

test("dispatch with no --target means all; dev leaves out a unit without dev and lists it", () => {
  const dir = repo();
  const m = json(dispatch(dir, "--env", "dev"));
  assert.deepEqual(m.targets, ["a", "b"]);
  assert.deepEqual(m.skipped, [{ unit: "c", why: "no dev environment" }]);
});

test("dispatch with one target word: exactly that unit", () => {
  const dir = repo();
  const m = json(dispatch(dir, "--env", "staging", "--target", "b"));
  assert.deepEqual(m.units, ["b"]);
  assert.deepEqual(m.matrix.include, [
    { unit: "b", target: "b", env: "staging", driver: "wrangler", order: 2 },
  ]);
  assert.deepEqual(m.skipped, []);
});

test("dispatch with an unknown target word is a usage error (exit 2) naming the known words", () => {
  const r = dispatch(repo(), "--env", "staging", "--target", "nope");
  assert.equal(r.code, 2);
  assert.match(r.err, /unknown target nope for frontends\.yml \(known: a, b, c\)/);
});

test("dispatch for a target whose unit has no such environment is a usage error naming the reason", () => {
  const r = dispatch(repo(), "--env", "dev", "--target", "c");
  assert.equal(r.code, 2);
  assert.match(r.err, /target c cannot run on dev: no dev environment/);
});

test("dispatch accepts prod as production; production all reports availability and encodes no sites policy", () => {
  const dir = repo();
  const m = json(dispatch(dir, "--env", "prod", "--target", "all"));
  assert.equal(m.env, "production");
  assert.deepEqual(m.targets, ["a", "b", "c"]);
  assert.deepEqual(json(dispatch(dir, "--env", "production", "--target", "c")).units, ["c"]);
});

test("dispatch needs --env, and refuses preview and unknown words (exit 2)", () => {
  const dir = repo();
  assert.equal(dispatch(dir).code, 2);
  assert.equal(dispatch(dir, "--env", "preview").code, 2);
  assert.equal(dispatch(dir, "--env", "qa").code, 2);
});

test("--target is for workflow_dispatch only; push and pull_request need --base and --head", () => {
  const dir = repo();
  assert.equal(
    run(
      dir,
      "--workflow",
      "frontends.yml",
      "--event",
      "push",
      "--ref",
      "main",
      ...diff,
      "--target",
      "a",
    ).code,
    2,
  );
  assert.equal(run(dir, "--workflow", "frontends.yml", "--event", "push", "--ref", "main").code, 2);
  assert.equal(run(dir, "--workflow", "previews.yml", "--event", "pull_request").code, 2);
});

// ---------------------------------------------------------------------------------------------
// ordering, kinds of unit, failures

test("order: legacy.deploy.order ascending, a missing order last, ties by unit key", () => {
  const units = [
    unit("z", { legacyDeploy: { order: 1 } }),
    unit("m", { legacyDeploy: { order: 0 } }),
    unit("b"),
    unit("a"),
  ];
  const m = computeMatrix({
    units,
    project: { doc: { version: 2, drivers: { "cloudflare-worker": "wrangler" } } },
    workflow: "frontends.yml",
    event: "workflow_dispatch",
    env: "staging",
  });
  assert.deepEqual(m.units, ["m", "z", "a", "b"]);
  assert.deepEqual(
    m.matrix.include.map((r) => r.order),
    [0, 1, null, null],
  );
});

test("a unit that deploys by hand, or whose workflow list does not name the file, never reaches the matrix", () => {
  const units = frontends();
  units.manual = unit("manual", {
    legacyDeploy: { by: "manual", manual: "cd x && pnpm deploy", workflows: ["frontends.yml"] },
  });
  units.other = unit("other", { legacyDeploy: { workflows: ["backend.yml"] } });
  const dir = repo({ units });
  const m = json(dispatch(dir, "--env", "staging"));
  assert.deepEqual(m.targets, ["a", "b", "c"]);
  assert.deepEqual(m.skipped, [{ unit: "manual", why: "deploys by hand: no workflow starts it" }]);
});

test("version 1 units are ignored; a unit with no legacy.deploy.target has the empty target, left out of targets", () => {
  const units = frontends();
  units.old = "version: 1\nunit: old\nkind: cloudflare-worker-vite\n";
  units.app = unit("app", {
    legacyDeploy: { by: "eas", target: undefined, workflows: ["frontends.yml"], order: 9 },
  });
  const dir = repo({ units });
  const m = json(dispatch(dir, "--env", "staging"));
  assert.deepEqual(m.units, ["a", "b", "c", "app"]);
  assert.deepEqual(m.targets, ["a", "b", "c"]);
  assert.equal(m.matrix.include.at(-1).target, "");
});

test("a workflow no version 2 unit lists is a usage error, not a silent empty matrix", () => {
  const r = run(
    repo(),
    "--workflow",
    "typo.yml",
    "--event",
    "workflow_dispatch",
    "--env",
    "staging",
  );
  assert.equal(r.code, 2);
  assert.match(r.err, /no version 2 unit lists typo\.yml/);
});

test("an unreadable runway file or a missing root file is an internal error: exit 1 with the message on stderr", () => {
  const units = frontends();
  units.c = "version: 2\nunit: [unclosed\n";
  const bad = dispatch(repo({ units }), "--env", "staging");
  assert.equal(bad.code, 1);
  assert.match(bad.err, /apps\/c\/runway\.yaml: unreadable/);

  const noRoot = dispatch(repo({ root: null }), "--env", "staging");
  assert.equal(noRoot.code, 1);
  assert.match(noRoot.err, /root runway\.yaml is missing/);
});

test("computeMatrix throws UsageError for a bad event or a dispatch without env", () => {
  const args = { units: [unit("a")], project: { doc: { version: 2 } }, workflow: "frontends.yml" };
  assert.throws(() => computeMatrix({ ...args, event: "schedule" }), UsageError);
  assert.throws(() => computeMatrix({ ...args, event: "workflow_dispatch" }), UsageError);
});

// ---------------------------------------------------------------------------------------------
// output forms

test("--github-output writes the keys, one line each; the matrix value is the JSON of the include list", () => {
  const dir = repo({ change: { "apps/a/x.ts": "1" } });
  const file = join(dir, "gh-output.txt");
  const r = spawnSync(
    process.execPath,
    [
      script,
      "--root",
      dir,
      "--workflow",
      "frontends.yml",
      "--event",
      "push",
      "--ref",
      "main",
      ...diff,
      "--github-output",
    ],
    { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: file } },
  );
  assert.equal(r.status, 0, r.stderr);
  const text = readFileSync(file, "utf8");
  const value = (name) => new RegExp(`${name}<<(EOF_\\w+)\\n([^\\n]*)\\n\\1\\n`).exec(text)?.[2];
  assert.deepEqual(
    JSON.parse(value("matrix")).include.map((row) => row.unit),
    ["a"],
  );
  assert.deepEqual(JSON.parse(value("targets")), ["a"]);
  assert.deepEqual(JSON.parse(value("units")), ["a"]);
  assert.equal(value("any"), "true");
  assert.equal(value("count"), "1");
  assert.equal(value("summary"), "a (staging)");
  assert.deepEqual(JSON.parse(value("skipped")), []);
  assert.ok(value("reason"));
});

test("text and markdown render the table and the skipped units", () => {
  const dir = repo();
  const text = run(
    dir,
    "--workflow",
    "frontends.yml",
    "--event",
    "workflow_dispatch",
    "--env",
    "dev",
    "--format",
    "text",
  ).out;
  assert.match(text, /unit\s+target\s+env\s+driver\s+order/);
  assert.match(text, /skipped: c: no dev environment/);
  const md = run(
    dir,
    "--workflow",
    "frontends.yml",
    "--event",
    "workflow_dispatch",
    "--env",
    "dev",
    "--format",
    "markdown",
  ).out;
  assert.match(md, /^## Deploy matrix/);
  assert.match(md, /\| `a` \| a \| dev \| wrangler \| 1 \|/);
  assert.match(md, /- `c`: no dev environment/);
});

test("renderers accept an empty matrix", () => {
  const m = computeMatrix({
    units: [unit("a")],
    project: { doc: { version: 2 } },
    workflow: "frontends.yml",
    event: "push",
    ref: "main",
    changed: ["README.md"],
  });
  assert.match(renderText(m), /matrix: empty \(any=false\)/);
  assert.match(renderMarkdown(m), /The matrix is empty/);
});

// ---------------------------------------------------------------------------------------------
// reached: the change reached at least one unit of the workflow, with or without an environment for the ref

const pushOn = (dir, ref, workflow = "frontends.yml") =>
  json(run(dir, "--workflow", workflow, "--event", "push", "--ref", ref, ...diff));

test("reached is true when a unit is reached and has an environment (any is true too)", () => {
  const m = pushOn(repo({ change: { "apps/a/x.ts": "1" } }), "main");
  assert.equal(m.reached, "true");
  assert.equal(m.any, "true");
});

test("reached is false when the change reaches no unit of the workflow (empty skipped)", () => {
  const m = pushOn(repo({ change: { "README.md": "1" } }), "main");
  assert.equal(m.reached, "false");
  assert.equal(m.any, "false");
  assert.deepEqual(m.skipped, []);
});

test("reached is true on a push to an integrate/** branch with no environment, where any is false", () => {
  const m = pushOn(repo({ change: { "apps/a/x.ts": "1" } }), "integrate/other");
  assert.equal(m.any, "false");
  assert.equal(m.env, null);
  assert.notDeepEqual(m.skipped, []);
  assert.equal(m.reached, "true");
});

test("reached is false on a push to a branch with no environment when nothing is reached", () => {
  const m = pushOn(repo({ change: { "README.md": "1" } }), "integrate/other");
  assert.equal(m.reached, "false");
});

test("reached is true when the only reached unit is left out for lack of the environment", () => {
  const m = pushOn(repo({ change: { "apps/c/x.ts": "1" } }), "integrate/launch");
  assert.equal(m.any, "false");
  assert.deepEqual(m.skipped, [{ unit: "c", why: "no dev environment" }]);
  assert.equal(m.reached, "true");
});

test("reached equals any == true or skipped != [] across the cases above", () => {
  const cases = [
    [{ "apps/a/x.ts": "1" }, "main"],
    [{ "README.md": "1" }, "main"],
    [{ "apps/a/x.ts": "1" }, "feat/x"],
    [{ "apps/c/x.ts": "1" }, "integrate/launch"],
  ];
  for (const [change, ref] of cases) {
    const m = pushOn(repo({ change }), ref);
    assert.equal(m.reached, m.any === "true" || m.skipped.length > 0 ? "true" : "false", ref);
  }
});

test("a manual run is always reached, with target all or one target word", () => {
  const dir = repo();
  assert.equal(json(dispatch(dir, "--env", "staging")).reached, "true");
  assert.equal(json(dispatch(dir, "--env", "dev", "--target", "b")).reached, "true");
});

test("a pull_request that reaches a unit of previews.yml has reached true; one that reaches none, false", () => {
  const hit = json(
    run(
      repo({ change: { "apps/a/x.ts": "1" } }),
      "--workflow",
      "previews.yml",
      "--event",
      "pull_request",
      ...diff,
    ),
  );
  assert.equal(hit.reached, "true");
  const miss = json(
    run(
      repo({ change: { "README.md": "1" } }),
      "--workflow",
      "previews.yml",
      "--event",
      "pull_request",
      ...diff,
    ),
  );
  assert.equal(miss.reached, "false");
});

test("computeMatrix returns reached, and the renderers print it", () => {
  const args = { units: [unit("a")], project: { doc: { version: 2 } }, workflow: "frontends.yml" };
  const yes = computeMatrix({ ...args, event: "push", ref: "main", changed: ["apps/a/x.ts"] });
  const no = computeMatrix({ ...args, event: "push", ref: "main", changed: ["README.md"] });
  assert.equal(yes.reached, "true");
  assert.equal(no.reached, "false");
  assert.match(renderMarkdown(yes), /Reached: true\./);
  assert.match(renderMarkdown(no), /Reached: false\./);
  assert.match(renderText(yes), /^reached: true$/m);
  assert.match(renderText(no), /^reached: false$/m);
});

test("--github-output writes reached next to any, and keeps every earlier key", () => {
  const dir = repo({ change: { "apps/a/x.ts": "1" } });
  const file = join(dir, "gh-output-reached.txt");
  const r = spawnSync(
    process.execPath,
    [
      script,
      "--root",
      dir,
      "--workflow",
      "frontends.yml",
      "--event",
      "push",
      "--ref",
      "integrate/other",
      ...diff,
      "--github-output",
    ],
    { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: file } },
  );
  assert.equal(r.status, 0, r.stderr);
  const text = readFileSync(file, "utf8");
  const value = (name) => new RegExp(`${name}<<(EOF_\\w+)\\n([^\\n]*)\\n\\1\\n`).exec(text)?.[2];
  assert.equal(value("any"), "false");
  assert.equal(value("reached"), "true");
  for (const key of ["matrix", "targets", "units", "count", "summary", "reason", "skipped"])
    assert.notEqual(value(key), undefined, key);
});
