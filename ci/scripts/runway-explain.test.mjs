#!/usr/bin/env node
/* Tests for tools/runway/src/explain.mjs and its drivers (node:test; temp-directory trees, the CLI through spawnSync, and the real repository files). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";

import { loadUnits } from "./runway-lib.mjs";
import { runExplain } from "../../tools/runway/src/explain.mjs";
import {
  checkEvidence,
  fromTemplate,
  squish,
  substitute,
} from "../../tools/runway/src/drivers/common.mjs";
import * as cdk from "../../tools/runway/src/drivers/cdk.mjs";
import * as eas from "../../tools/runway/src/drivers/eas.mjs";
import * as encore from "../../tools/runway/src/drivers/encore.mjs";
import * as none from "../../tools/runway/src/drivers/none.mjs";
import * as wrangler from "../../tools/runway/src/drivers/wrangler.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const cli = join(repo, "tools", "runway", "src", "explain.mjs");

const run = (args) => {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

const read = (file) => readFileSync(join(repo, file), "utf8");
const write = (dir, files) => {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
};

/** The root file of a fixture tree: the real rules in miniature. */
const rootFile = stringify({
  version: 2,
  project: "fixture",
  accounts: {
    ks: { provider: "aws", id: "393764321955", status: "confirmed" },
    figentra: { provider: "aws", status: "owner-to-confirm" },
    cloudflare: { provider: "cloudflare", status: "confirmed" },
    expo: { provider: "expo", status: "confirmed" },
    "encore-cloud": { provider: "encore", status: "confirmed" },
  },
  environments: {
    dev: { aws: ["figentra"] },
    preview: { aws: ["figentra"] },
    staging: { aws: ["ks"] },
    production: { aws: ["ks"] },
  },
  drivers: {
    "encore-service-group": "encore",
    "cloudflare-worker": "wrangler",
    "expo-app": "eas",
    "cdk-app": "cdk",
    container: "cdk",
    external: "none",
    "mystery-kind": "nowhere",
  },
});

const consoleUnit = stringify({
  version: 2,
  unit: "console",
  kind: "cloudflare-worker",
  runtime: "vite",
  paths: { own: ["apps/console"] },
  environments: {
    preview: { target: "academorix-console-preview" },
    staging: { target: "academorix-console-staging" },
    "staging-aws": { target: "academorix-console-staging-aws" },
    production: { target: "academorix-console" },
  },
  legacy: {
    deploy: {
      by: "workflow",
      workflows: ["frontends.yml", "previews.yml"],
      script: "tools/scripts/deploy-frontends.sh",
      target: "console",
    },
  },
});

/** A fixture tree holding the real frontends workflows and script plus a minimal root and console unit. */
const frontendTree = (edit = {}) => {
  const files = {
    "runway.yaml": rootFile,
    "apps/console/runway.yaml": consoleUnit,
    "apps/console/wrangler.jsonc": read("apps/console/wrangler.jsonc"),
    ".github/workflows/frontends.yml": read(".github/workflows/frontends.yml"),
    ".github/workflows/previews.yml": read(".github/workflows/previews.yml"),
    "tools/scripts/deploy-frontends.sh": read("tools/scripts/deploy-frontends.sh"),
  };
  for (const [p, f] of Object.entries(edit)) files[p] = f(files[p]);
  return write(mkdtempSync(join(tmpdir(), "runway-explain-")), files);
};

test("usage errors exit 2: no unit, no env, a bad env, a bad format, a bad pr", () => {
  assert.equal(run([]).code, 2);
  assert.equal(run(["console"]).code, 2);
  assert.equal(run(["console", "--env", "nowhere"]).code, 2);
  assert.equal(run(["console", "--env", "staging", "--format", "xml"]).code, 2);
  assert.equal(run(["console", "--env", "preview", "--pr", "x"]).code, 2);
  assert.equal(
    run(["--root", frontendTree(), "console", "--env", "preview"]).code,
    2,
    "a preview needs --pr",
  );
});

test("a Worker unit explains staging, staging-aws, production and preview with the script's own environment words", () => {
  const root = frontendTree();
  const cmd = (env, extra = []) => {
    const r = run(["--root", root, "console", "--env", env, "--format", "json", ...extra]);
    assert.equal(r.code, 0, r.out + r.err);
    return JSON.parse(r.out);
  };
  assert.deepEqual(cmd("staging").commands, [
    "bash tools/scripts/deploy-frontends.sh staging console",
  ]);
  assert.deepEqual(cmd("staging-aws").commands, [
    "bash tools/scripts/deploy-frontends.sh staging-aws console",
  ]);
  assert.deepEqual(cmd("production").commands, [
    "bash tools/scripts/deploy-frontends.sh prod console",
  ]);
  assert.deepEqual(cmd("preview", ["--pr", "7"]).commands, [
    "bash tools/scripts/deploy-frontends.sh preview console --pr 7",
  ]);
  assert.deepEqual(cmd("staging", ["--target", "all"]).commands, [
    "bash tools/scripts/deploy-frontends.sh staging all",
  ]);
  const staging = cmd("staging");
  assert.equal(staging.driver, "wrangler");
  assert.equal(staging.equivalence.ok, true);
  assert.ok(
    staging.notes.some((n) => /inside tools\/scripts\/deploy-frontends\.sh \(console\)/.test(n)),
  );
});

test("text output lists the commands, the notes, the equivalent files and the verdict", () => {
  const r = run(["--root", frontendTree(), "console", "--env", "staging"]);
  assert.equal(r.code, 0, r.err);
  assert.match(
    r.out,
    /commands \(nothing is run\):\n {2}1\. bash tools\/scripts\/deploy-frontends\.sh staging console/,
  );
  assert.match(r.out, /equivalent to:/);
  assert.match(r.out, /equivalence: ok/);
});

test("drift: a workflow that no longer runs the script the way the driver prints it fails the equivalence (exit 1)", () => {
  const root = frontendTree({
    ".github/workflows/frontends.yml": (t) =>
      t.replace(
        'bash tools/scripts/deploy-frontends.sh "$SCRIPT_ENV" "$TARGET_APPS"',
        "bash tools/scripts/deploy-frontends.sh staging all",
      ),
  });
  const r = run(["--root", root, "console", "--env", "staging"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /equivalence: FAILED/);
  assert.match(r.out, /frontends\.yml: .* not found/);
});

test("drift: the script losing an environment branch fails the equivalence", () => {
  const root = frontendTree({
    "tools/scripts/deploy-frontends.sh": (t) => t.replaceAll("staging-aws)", "staging_aws)"),
  });
  const r = run(["--root", root, "console", "--env", "staging-aws"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /no environment branch for staging-aws/);
});

test("an unknown unit, an environment the unit lacks and a kind with no driver exit 1", () => {
  const root = frontendTree();
  write(root, {
    "apps/odd/runway.yaml": stringify({
      version: 2,
      unit: "odd",
      kind: "mystery-kind",
      environments: { staging: {} },
    }),
  });
  let r = run(["--root", root, "nope", "--env", "staging"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /unknown unit nope/);
  r = run(["--root", root, "console", "--env", "dev"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /has no environment dev/);
  r = run(["--root", root, "odd", "--env", "staging"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /has no module/);
  r = run(["--root", join(root, "apps")]);
  assert.equal(r.code, 2);
});

test("an AWS environment whose account breaks the root file's rule is refused (exit 1) and prints no command", () => {
  const root = frontendTree();
  write(root, {
    "infra/x/runway.yaml": stringify({
      version: 2,
      unit: "infra-x",
      kind: "cdk-app",
      paths: { own: ["infra/x"] },
      environments: {
        staging: { target: "stack A-staging", account: "figentra", region: "me-central-1" },
        production: { target: "stack A-production", account: "ks", region: "me-central-1" },
      },
      legacy: { deploy: { by: "workflow", workflows: ["infra-platform.yml"] } },
    }),
  });
  const r = run(["--root", root, "infra-x", "--env", "staging"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /refused: account figentra is not allowed for staging/);
  assert.equal(r.out, "");
});

test("a manual Worker prints its recorded command; another environment's command only when its own trigger writes it", async () => {
  const root = write(mkdtempSync(join(tmpdir(), "runway-explain-")), {
    "runway.yaml": rootFile,
    "apps/pitch/runway.yaml": stringify({
      version: 2,
      unit: "pitch",
      kind: "cloudflare-worker",
      paths: { own: ["apps/pitch"] },
      environments: {
        demo: { target: "academorix-pitch-demo", trigger: "manual" },
        dev: {
          target: "academorix-pitch-dev",
          trigger: "manual, a person runs wrangler deploy --env dev",
        },
        preview: { target: "academorix-pitch-preview", trigger: "manual" },
      },
      legacy: {
        deploy: { by: "manual", manual: "cd apps/pitch && pnpm exec wrangler deploy --env demo" },
      },
    }),
    "apps/pitch/wrangler.jsonc":
      '{ "env": { "demo": { "name": "academorix-pitch-demo" }, "dev": { "name": "academorix-pitch-dev" } } }',
  });
  const demo = await runExplain({ root, unit: "pitch", env: "demo" });
  assert.equal(demo.code, 0, JSON.stringify(demo));
  assert.deepEqual(demo.result.commands, ["cd apps/pitch && pnpm exec wrangler deploy --env demo"]);
  const dev = await runExplain({ root, unit: "pitch", env: "dev" });
  assert.equal(dev.code, 0, JSON.stringify(dev));
  assert.deepEqual(dev.result.commands, ["cd apps/pitch && pnpm exec wrangler deploy --env dev"]);
  const preview = await runExplain({ root, unit: "pitch", env: "preview", options: { pr: "1" } });
  assert.equal(preview.code, 1);
  assert.equal(preview.result.equivalence.ok, false);
  assert.match(
    preview.result.equivalence.problems[0],
    /deploys --env demo, and the unit records no command for preview/,
  );
});

test("the external driver prints no command, names the workflow and fails when the workflow is missing", async () => {
  const unit = stringify({
    version: 2,
    unit: "desktop",
    kind: "external",
    runtime: "tauri",
    paths: { own: ["apps/console/src-tauri"] },
    environments: { staging: { target: "R2 bucket", trigger: "workflow_dispatch" } },
    legacy: { deploy: { by: "workflow", workflows: ["desktop-release.yml"] } },
  });
  const present = write(mkdtempSync(join(tmpdir(), "runway-explain-")), {
    "runway.yaml": rootFile,
    "apps/console/src-tauri/runway.yaml": unit,
    ".github/workflows/desktop-release.yml": "name: desktop-release\n",
  });
  const a = await runExplain({ root: present, unit: "desktop", env: "staging" });
  assert.equal(a.code, 0);
  assert.deepEqual(a.result.commands, []);
  assert.equal(a.result.driver, "none");
  assert.ok(a.result.notes.some((n) => n.includes("desktop-release.yml")));
  const missing = write(mkdtempSync(join(tmpdir(), "runway-explain-")), {
    "runway.yaml": rootFile,
    "apps/console/src-tauri/runway.yaml": unit,
  });
  const b = await runExplain({ root: missing, unit: "desktop", env: "staging" });
  assert.equal(b.code, 1);
  assert.match(b.result.equivalence.problems[0], /desktop-release\.yml: file not found/);
});

test("substitute: shell variables, GitHub expressions and quotes", () => {
  assert.equal(
    substitute('bash x.sh "$ENV" "$TARGET" --pr "$PR"', {
      ENV: "staging",
      TARGET: "console",
      PR: "7",
    }),
    "bash x.sh staging console --pr 7",
  );
  assert.equal(substitute('echo "$A"', { A: "two words" }), 'echo "two words"');
  assert.equal(
    substitute("https://pr${{ n }}-x.app $SHA $SHARDS", { n: "7", SHA: "<sha>" }),
    "https://pr7-x.app <sha> $SHARDS",
  );
  assert.equal(substitute("keep $token", { api: "x" }), "keep $token");
  assert.equal(squish("a \\\n    b\n  c"), "a b c");
  const step = fromTemplate({ template: "run $X", vars: { X: "1" }, file: "f", cwd: "d" });
  assert.equal(step.command, "cd d && run 1");
  assert.deepEqual(step.evidence, [{ file: "f", text: "run $X", what: "the command" }]);
});

test("checkEvidence reports a missing file and missing text, and ignores line continuations", () => {
  const dir = write(mkdtempSync(join(tmpdir(), "runway-explain-")), {
    "w.yml": "run: a \\\n  b c\n",
  });
  assert.deepEqual(checkEvidence(dir, [{ file: "w.yml", text: "run: a b c", what: "x" }]), []);
  const problems = checkEvidence(dir, [
    { file: "w.yml", text: "run: z", what: "x" },
    { file: "nope.yml", text: "y", what: "y" },
  ]);
  assert.equal(problems.length, 2);
  assert.match(problems[1], /nope\.yml: file not found/);
});

// ---------------------------------------------------------------------------------------------
// The equivalence proofs on the REAL repository files: what the check lane runs. A failure here means a
// workflow, a script or a unit file drifted from what the driver prints.

const realUnit = (name) => {
  const u = loadUnits(repo).find((x) => x.doc?.unit === name);
  assert.ok(u, `unit ${name} not found in the repository`);
  return u.doc;
};

test("real tree: console staging is the script call frontends.yml makes", () => {
  const doc = realUnit("console");
  const v = wrangler.verifyEquivalence({ root: repo, unit: "console", doc, env: "staging" });
  assert.deepEqual(v.problems, []);
  assert.equal(v.ok, true);
  const x = wrangler.explain({ unit: "console", doc, env: "staging", root: repo, options: {} });
  assert.deepEqual(x.commands, ["bash tools/scripts/deploy-frontends.sh staging console"]);
  for (const env of ["staging-aws", "production", "dev"])
    assert.deepEqual(
      wrangler.verifyEquivalence({ root: repo, unit: "console", doc, env }).problems,
      [],
      env,
    );
  assert.deepEqual(
    wrangler.verifyEquivalence({
      root: repo,
      unit: "console",
      doc,
      env: "preview",
      options: { pr: "7" },
    }).problems,
    [],
    "preview",
  );
});

test("real tree: backend staging is the test selection and the rollout backend.yml runs", () => {
  const doc = realUnit("backend");
  const v = encore.verifyEquivalence({ root: repo, unit: "backend", doc, env: "staging" });
  assert.deepEqual(v.problems, []);
  assert.equal(v.ok, true);
  const x = encore.explain({ unit: "backend", doc, env: "staging", root: repo, options: {} });
  assert.ok(
    x.commands.includes(
      'node ci/scripts/encore-affected.mjs --github-output --full "push to main"',
    ),
  );
  assert.ok(x.commands.some((c) => c.includes("/envs/staging/rollouts")));
  assert.ok(x.commands.some((c) => c.includes("provider-smoke.mjs")));
  for (const env of ["production", "production-aws", "staging-aws", "dev", "preview"])
    assert.deepEqual(
      encore.verifyEquivalence({ root: repo, unit: "backend", doc, env }).problems,
      [],
      env,
    );
});

test("real tree: backend staging-aws names both ways in, with the by-hand rollout command (#968)", () => {
  const doc = realUnit("backend");
  const x = encore.explain({ unit: "backend", doc, env: "staging-aws", root: repo, options: {} });
  assert.equal(x.commands.at(-1), "bash tools/scripts/deploy-backend.sh staging-aws <sha>");
  assert.ok(x.commands.some((c) => c.includes("/envs/staging-aws/rollouts")));
  assert.ok(
    x.notes.some(
      (n) =>
        n.includes("after #968, a manual run env=staging-aws of backend.yml") &&
        n.includes("STAGING_ENCORE_ENV=staging-aws"),
    ),
  );
  const withSha = encore.explain({
    unit: "backend",
    doc,
    env: "staging-aws",
    root: repo,
    options: { sha: "0123456789abcdef0123456789abcdef01234567" },
  });
  assert.equal(
    withSha.commands.at(-1),
    "bash tools/scripts/deploy-backend.sh staging-aws 0123456789abcdef0123456789abcdef01234567",
  );
  // The unit file says the same in its trigger.
  assert.match(doc.environments["staging-aws"].trigger, /workflow_dispatch env=staging-aws/);
  assert.match(doc.environments["staging-aws"].trigger, /STAGING_ENCORE_ENV is staging-aws/);
  // staging alone has no by-hand staging-aws line.
  const staging = encore.explain({ unit: "backend", doc, env: "staging", root: repo, options: {} });
  assert.ok(!staging.commands.some((c) => c.includes("deploy-backend.sh staging-aws")));
});

test("backend staging-aws: a tree whose deploy-backend.sh does not know staging-aws says so, and is still not a problem", () => {
  const dir = mkdtempSync(join(tmpdir(), "runway-explain-"));
  mkdirSync(join(dir, "tools", "scripts"), { recursive: true });
  writeFileSync(
    join(dir, "tools", "scripts", "deploy-backend.sh"),
    "# usage: deploy-backend.sh <staging|prod> [sha]\n",
  );
  const doc = realUnit("backend");
  const old = encore.explain({ unit: "backend", doc, env: "staging-aws", root: dir, options: {} });
  assert.ok(old.notes.some((n) => n.includes("knows staging and prod only") && n.includes("#968")));
  writeFileSync(
    join(dir, "tools", "scripts", "deploy-backend.sh"),
    "# usage: deploy-backend.sh <staging|staging-aws|prod> [sha]\n",
  );
  const now = encore.explain({ unit: "backend", doc, env: "staging-aws", root: dir, options: {} });
  assert.ok(!now.notes.some((n) => n.includes("knows staging and prod only")));
});

test("real tree: mobile production is the EAS build and submit release.yml runs", () => {
  const doc = realUnit("mobile");
  const v = eas.verifyEquivalence({ root: repo, unit: "mobile", doc, env: "production" });
  assert.deepEqual(v.problems, []);
  assert.equal(v.ok, true);
  const x = eas.explain({ unit: "mobile", doc, env: "production", root: repo, options: {} });
  assert.ok(
    x.commands.includes(
      "cd apps/mobile && eas build --profile production --platform all --non-interactive --wait",
    ),
  );
  for (const env of ["preview", "staging"])
    assert.deepEqual(
      eas.verifyEquivalence({ root: repo, unit: "mobile", doc, env }).problems,
      [],
      env,
    );
});

test("real tree: the CDK stacks and the external units are equivalent to their workflows", () => {
  const infra = realUnit("infra-platform");
  for (const env of ["staging", "production"])
    assert.deepEqual(
      cdk.verifyEquivalence({ root: repo, unit: "infra-platform", doc: infra, env }).problems,
      [],
      `infra ${env}`,
    );
  const video = realUnit("video-analysis");
  for (const env of ["staging", "production"])
    assert.deepEqual(
      cdk.verifyEquivalence({ root: repo, unit: "video-analysis", doc: video, env }).problems,
      [],
      `video ${env}`,
    );
  const desktop = realUnit("desktop");
  assert.deepEqual(
    none.verifyEquivalence({ root: repo, unit: "desktop", doc: desktop, env: "staging" }).problems,
    [],
  );
});

test("real tree: the CLI explains console in every environment and exits 0", () => {
  for (const args of [
    ["console", "--env", "staging"],
    ["console", "--env", "staging-aws"],
    ["console", "--env", "production"],
    ["console", "--env", "preview", "--pr", "7"],
    ["backend", "--env", "production-aws"],
    ["mobile", "--env", "production"],
    ["infra-platform", "--env", "production"],
  ]) {
    const r = run(args);
    assert.equal(r.code, 0, `${args.join(" ")}\n${r.out}${r.err}`);
    assert.match(r.out, /equivalence: ok/);
  }
  // The unit file is data the tests read: keep it parseable.
  assert.equal(parse(read("apps/console/runway.yaml")).unit, "console");
});
