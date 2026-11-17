#!/usr/bin/env node
/* Tests for deploy-plan.mjs (node:test; pure plans from small unit documents, the CLI on temp git trees). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  chooseEnvironment,
  matchTriggers,
  planDeploys,
  renderMarkdown,
  renderText,
} from "./deploy-plan.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "deploy-plan.mjs");

const env = (target, approval = "none") => ({
  trigger: `push to main or workflow_dispatch: ${target}`,
  target,
  hosts: [`${target}.example`],
  approval,
});

/** A runway document with the fields the plan reads; `over` replaces top-level keys. */
const unit = (key, over = {}) => ({
  version: 1,
  unit: key,
  kind: "cloudflare-worker-vite",
  owner: { lane: `${key}-lane` },
  paths: {
    own: [`apps/${key}`],
    triggers: [`apps/${key}/**`, "packages/shared/**", "pnpm-lock.yaml"],
  },
  build: { command: `pnpm --filter @x/${key} build` },
  checks: [`pnpm --filter @x/${key} typecheck`],
  deploy: {
    by: "workflow",
    workflows: ["frontends.yml"],
    script: "tools/deploy.sh",
    target: key,
    fanOut: true,
  },
  environments: {
    dev: env(`${key}-dev`),
    preview: env(`${key}-preview`),
    staging: env(`${key}-staging`),
    production: env(key, "approve-production"),
  },
  ...over,
});

const manual = unit("pitch", {
  paths: { own: ["apps/pitch"], triggers: ["apps/pitch/**"] },
  deploy: { by: "manual", manual: "cd apps/pitch && pnpm deploy", workflows: ["ci.yml"] },
  environments: { demo: env("pitch-demo") },
});

const backend = unit("backend", {
  kind: "encore-app",
  paths: { own: ["services"], triggers: ["services/**", "packages/shared/**"] },
  deploy: { by: "workflow", workflows: ["backend.yml"], target: "backend" },
});

const units = [unit("console"), unit("web"), unit("docs"), manual, backend];
const keys = (plan) => plan.units.map((u) => u.unit);

test("a change is matched to the units whose triggers reach it", () => {
  const plan = planDeploys({ units, changed: ["apps/console/src/a.ts", "README.md"], ref: "main" });
  assert.deepEqual(keys(plan), ["console"]);
  assert.deepEqual(plan.unchanged, ["backend", "docs", "pitch", "web"]);
  assert.equal(plan.units[0].matched.count, 1);
  assert.deepEqual(plan.units[0].matched.files, ["apps/console/src/a.ts"]);
  assert.equal(plan.units[0].build, "pnpm --filter @x/console build");
  assert.deepEqual(plan.units[0].checks, ["pnpm --filter @x/console typecheck"]);
  assert.equal(plan.units[0].owner, "console-lane");
});

test("loadUnits entries and bare documents are both accepted; an unreadable file is a note", () => {
  const plan = planDeploys({
    units: [
      { file: "apps/console/runway.yaml", dir: "apps/console", doc: unit("console") },
      { file: "apps/x/runway.yaml", error: "bad yaml" },
    ],
    changed: ["apps/console/a.ts"],
    ref: "main",
  });
  assert.deepEqual(keys(plan), ["console"]);
  assert.match(plan.notes.join("\n"), /apps\/x\/runway\.yaml: unreadable \(bad yaml\)/);
});

test("matched shows at most five files and counts the rest", () => {
  const changed = Array.from({ length: 8 }, (_, i) => `apps/console/f${i}.ts`);
  const [u] = planDeploys({ units, changed, ref: "main" }).units;
  assert.equal(u.matched.files.length, 5);
  assert.equal(u.matched.count, 8);
});

test("a negated trigger glob excludes files", () => {
  assert.deepEqual(matchTriggers(["a/x.ts", "a/x.md"], ["a/**", "!**/*.md"]), ["a/x.ts"]);
});

test("environment from ref and event: main is staging, integrate/launch is dev, a pull request is preview", () => {
  assert.equal(chooseEnvironment({ ref: "main", event: "push" }).env, "staging");
  assert.equal(chooseEnvironment({ ref: "refs/heads/main", event: "push" }).env, "staging");
  assert.equal(chooseEnvironment({ ref: "integrate/launch", event: "push" }).env, "dev");
  assert.equal(chooseEnvironment({ ref: "feat/x", event: "pull_request" }).env, "preview");
  const other = chooseEnvironment({ ref: "feat/x", event: "push" });
  assert.equal(other.env, null);
  assert.equal(other.skip, "no deploy for this ref");
});

test("push to main plans staging with target, hosts, approval and what runs today", () => {
  const [u] = planDeploys({ units, changed: ["apps/web/a.ts"], ref: "main", event: "push" }).units;
  assert.equal(u.deploy.environment, "staging");
  assert.equal(u.deploy.target, "web-staging");
  assert.deepEqual(u.deploy.hosts, ["web-staging.example"]);
  assert.equal(u.deploy.approval, "none");
  assert.equal(u.deploy.via, "frontends.yml");
  assert.deepEqual(u.deploy.today, ["frontends.yml"]);
});

test("integrate/launch plans dev; pull_request plans preview where defined and checks only elsewhere", () => {
  const dev = planDeploys({ units, changed: ["apps/web/a.ts"], ref: "integrate/launch" });
  assert.equal(dev.units[0].deploy.environment, "dev");

  const noPreview = unit("docs", { environments: { staging: env("docs-staging") } });
  const pr = planDeploys({
    units: [unit("web"), noPreview],
    changed: ["pnpm-lock.yaml"],
    ref: "feat/x",
    event: "pull_request",
  });
  const byKey = Object.fromEntries(pr.units.map((u) => [u.unit, u]));
  assert.equal(byKey.web.deploy.environment, "preview");
  assert.equal(byKey.docs.deploy.environment, null);
  assert.equal(byKey.docs.deploy.skip, "no preview environment: checks only");
  assert.deepEqual(byKey.docs.checks, ["pnpm --filter @x/docs typecheck"]);
  assert.equal(pr.fanOut, null, "no fan-out sentence for a pull request");
});

test("another ref deploys nothing and still lists the checks", () => {
  const plan = planDeploys({ units, changed: ["apps/web/a.ts"], ref: "feat/x", event: "push" });
  assert.equal(plan.units[0].deploy.environment, null);
  assert.equal(plan.units[0].deploy.skip, "no deploy for this ref: checks only");
  assert.equal(plan.units[0].checks.length, 1);
  assert.equal(plan.fanOut, null);
  assert.ok(plan.notes.includes("no deploy for this ref"));
});

test("a manual unit is 'manual: <command>', never a workflow", () => {
  const [u] = planDeploys({
    units: [manual],
    changed: ["apps/pitch/a.ts"],
    env: "demo",
    event: "workflow_dispatch",
  }).units;
  assert.equal(u.deploy.via, "manual: cd apps/pitch && pnpm deploy");
  assert.deepEqual(u.deploy.today, []);
  const [onMain] = planDeploys({
    units: [manual],
    changed: ["apps/pitch/a.ts"],
    ref: "main",
  }).units;
  assert.equal(onMain.deploy.environment, null);
  assert.equal(onMain.deploy.skip, "no staging environment");
});

test("a push plans only the environments a push starts", () => {
  const byHand = unit("desk", {
    environments: {
      staging: {
        trigger: "workflow_dispatch channel=staging",
        target: "desk-staging",
        approval: "none",
      },
    },
  });
  const [u] = planDeploys({
    units: [byHand],
    changed: ["apps/desk/a.ts"],
    ref: "main",
    event: "push",
  }).units;
  assert.equal(u.deploy.environment, null);
  assert.match(u.deploy.skip, /not started by a push/);
  const [asked] = planDeploys({
    units: [byHand],
    changed: ["apps/desk/a.ts"],
    ref: "main",
    event: "workflow_dispatch",
    env: "staging",
  }).units;
  assert.equal(asked.deploy.environment, "staging", "an explicit --env still plans it");
});

test("production is planned only for an explicit --env production, with its gate", () => {
  for (const ref of ["main", "integrate/launch"]) {
    const plan = planDeploys({ units, changed: ["apps/web/a.ts"], ref, event: "push" });
    assert.notEqual(plan.units[0].deploy.environment, "production");
  }
  const dispatch = planDeploys({
    units,
    changed: ["apps/web/a.ts"],
    ref: "main",
    event: "workflow_dispatch",
  });
  assert.equal(
    dispatch.units[0].deploy.environment,
    null,
    "dispatch without an environment plans none",
  );
  assert.ok(dispatch.notes.includes("workflow_dispatch needs --env"));

  const prod = planDeploys({
    units,
    changed: ["apps/web/a.ts"],
    ref: "main",
    event: "workflow_dispatch",
    env: "prod",
  });
  assert.equal(prod.context.env, "production");
  assert.equal(prod.units[0].deploy.environment, "production");
  assert.equal(prod.units[0].deploy.approval, "approve-production");
  assert.match(renderText(prod), /approve-production \(gate\)/);
  assert.match(renderMarkdown(prod), /approve-production \(gate\)/);
});

test("a unit without the requested environment says so", () => {
  const plan = planDeploys({
    units: [manual],
    changed: ["apps/pitch/a.ts"],
    env: "production",
    event: "workflow_dispatch",
  });
  assert.equal(plan.units[0].deploy.skip, "no production environment");
});

test("fan-out: one matching app means every unit sharing the script deploys today", () => {
  const plan = planDeploys({ units, changed: ["apps/console/a.ts"], ref: "main" });
  assert.deepEqual(plan.fanOut, { today: ["console", "docs", "web"], plan: ["console"] });
  assert.ok(
    plan.notes.includes(
      "fan-out: today frontends.yml would deploy console, docs, web; this plan: console.",
    ),
  );
  assert.match(
    renderMarkdown(plan),
    /today frontends\.yml would deploy console, docs, web; this plan: console\./,
  );
});

test("fan-out: when every sharer matched the plan and today agree; units off the script are not in it", () => {
  const plan = planDeploys({ units, changed: ["pnpm-lock.yaml"], ref: "main" });
  assert.deepEqual(plan.fanOut.today, ["console", "docs", "web"]);
  assert.deepEqual(plan.fanOut.plan, ["console", "docs", "web"]);
  assert.match(plan.notes.join("\n"), /this plan: the same\./);
  assert.ok(!plan.fanOut.today.includes("backend"));
});

test("a change in a shared package reaches every unit that lists it", () => {
  const plan = planDeploys({ units, changed: ["packages/shared/src/a.ts"], ref: "main" });
  assert.deepEqual(keys(plan), ["backend", "console", "docs", "web"]);
  assert.deepEqual(plan.unchanged, ["pitch"]);
});

test("an odd path plans every unit and says why", () => {
  const plan = planDeploys({ units, changed: ["docs/café.txt"], ref: "main" });
  assert.deepEqual(keys(plan), ["backend", "console", "docs", "pitch", "web"]);
  assert.ok(plan.units.every((u) => u.reason === "all"));
  assert.equal(plan.context.all, true);
  assert.match(plan.notes[0], /every unit is planned: 1 changed path\(s\) with unusual characters/);
});

test("an unreadable diff (changed = null) plans every unit and says why", () => {
  const plan = planDeploys({ units, changed: null, ref: "main", readError: "bad revision" });
  assert.equal(plan.units.length, units.length);
  assert.match(plan.notes[0], /the diff could not be read \(bad revision\)/);
});

test("no unit changed", () => {
  const plan = planDeploys({ units, changed: ["README.md"], ref: "main" });
  assert.deepEqual(plan.units, []);
  assert.equal(plan.fanOut, null);
  assert.equal(plan.unchanged.length, units.length);
  assert.match(renderText(plan), /no deployable unit changed/);
  assert.match(renderMarkdown(plan), /No deployable unit changed\./);
});

test("json shape is stable", () => {
  const plan = planDeploys({ units, changed: ["apps/console/a.ts"], ref: "main", event: "push" });
  assert.deepEqual(Object.keys(plan).sort(), ["context", "fanOut", "notes", "unchanged", "units"]);
  assert.deepEqual(Object.keys(plan.context).sort(), ["all", "env", "event", "reason", "ref"]);
  assert.deepEqual(Object.keys(plan.units[0]).sort(), [
    "build",
    "checks",
    "deploy",
    "kind",
    "matched",
    "notes",
    "owner",
    "reason",
    "unit",
  ]);
  assert.deepEqual(Object.keys(plan.units[0].deploy).sort(), [
    "approval",
    "environment",
    "hosts",
    "skip",
    "target",
    "today",
    "trigger",
    "via",
  ]);
  assert.deepEqual(Object.keys(plan.units[0].matched).sort(), ["count", "files"]);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(plan)));
});

// ---------------------------------------------------------------------------------------------
// The CLI, on a throw-away git repository

const git = (cwd, ...args) => {
  const r = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args],
    {
      cwd,
      encoding: "utf8",
    },
  );
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-plan-"));
  const put = (p, body) => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  };
  const yaml = (key) =>
    [
      "version: 1",
      `unit: ${key}`,
      "kind: cloudflare-worker-vite",
      "owner: { lane: l }",
      `paths: { own: [apps/${key}], triggers: ["apps/${key}/**"] }`,
      "build: { command: pnpm build }",
      "checks: []",
      "deploy: { by: workflow, workflows: [frontends.yml] }",
      "environments:",
      "  staging: { trigger: push, target: t-staging, approval: none }",
      "",
    ].join("\n");
  put("apps/a/runway.yaml", yaml("a"));
  put("apps/b/runway.yaml", yaml("b"));
  put("apps/a/x.txt", "1");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "one");
  put("apps/a/x.txt", "2");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "two");
  return dir;
};

const run = (dir, ...args) => {
  const r = spawnSync(process.execPath, [script, "--root", dir, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test("CLI: json plan of the last commit, exit 0", () => {
  const dir = repo();
  const r = run(dir, "--base", "HEAD~1", "--head", "HEAD", "--ref", "main", "--format", "json");
  assert.equal(r.code, 0, r.err);
  const plan = JSON.parse(r.out);
  assert.equal(plan.version, 1);
  assert.deepEqual(
    plan.units.map((u) => u.unit),
    ["a"],
  );
  assert.deepEqual(plan.unchanged, ["b"]);
  assert.equal(plan.units[0].deploy.environment, "staging");
});

test("CLI: an unknown revision still exits 0 and plans every unit", () => {
  const dir = repo();
  const r = run(dir, "--base", "nope", "--head", "HEAD", "--ref", "main", "--format", "json");
  assert.equal(r.code, 0, r.err);
  const plan = JSON.parse(r.out);
  assert.deepEqual(
    plan.units.map((u) => u.unit),
    ["a", "b"],
  );
  assert.equal(plan.context.all, true);
});

test("CLI: usage errors exit 2 (no revisions, bad event, dispatch without --env, bad env)", () => {
  const dir = repo();
  assert.equal(run(dir, "--head", "HEAD").code, 2);
  assert.equal(run(dir, "--base", "HEAD~1", "--head", "HEAD", "--event", "schedule").code, 2);
  assert.equal(
    run(dir, "--base", "HEAD~1", "--head", "HEAD", "--event", "workflow_dispatch").code,
    2,
  );
  assert.equal(run(dir, "--base", "HEAD~1", "--head", "HEAD", "--env", "moon").code, 2);
  assert.equal(run(dir, "--base", "HEAD~1", "--head", "HEAD", "--format", "xml").code, 2);
});

test("CLI: markdown output starts with a heading and holds one table", () => {
  const dir = repo();
  const r = run(dir, "--base", "HEAD~1", "--head", "HEAD", "--ref", "main", "--format", "markdown");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^## Deploy plan\n/);
  assert.equal((r.out.match(/^\| Unit /gm) ?? []).length, 1);
});
