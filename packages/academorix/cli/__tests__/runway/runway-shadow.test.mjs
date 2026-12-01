#!/usr/bin/env node
/* Tests for packages/academorix/cli/src/core/runway/src/functions/shadow.function.mjs (node:test, pure fixtures and temp directories). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  githubMatch,
  readWorkflows,
  renderJson,
  renderMarkdown,
  renderText,
  shadowCompare,
  workflowPathFilters,
} from "../../src/core/runway/src/functions/shadow.function.mjs";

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
  "shadow.function.mjs",
);

// A version 1 unit: triggers by hand, facts under `deploy`.
const v1 = (unit, triggers, deploy) => ({
  version: 1,
  unit,
  kind: "frontend",
  paths: { own: [], triggers },
  deploy: { by: "workflow", ...deploy },
  environments: {},
});

// A version 2 unit: facts under `legacy.deploy`, triggers derived (here by a stub).
const v2 = (unit, own, deploy) => ({
  version: 2,
  unit,
  kind: "frontend",
  paths: { own },
  legacy: { deploy: { by: "workflow", ...deploy } },
  environments: {},
});

const workflows = {
  "frontends.yml": {
    push: [
      "apps/academorix/landing/**",
      "apps/academorix/help/**",
      "packages/**",
      "!packages/oversight/**",
    ],
    pull_request: ["apps/academorix/landing/**"],
  },
  "backend.yml": { push: ["services/**"], pull_request: null },
  "previews.yml": { push: null, pull_request: ["apps/academorix/landing/**"] },
  "manual.yml": { push: null, pull_request: null },
};

const byUnit = (results) => Object.fromEntries(results.map((r) => [r.unit, r]));

test("githubMatch: ** crosses folders, * does not, a later ! excludes", () => {
  const files = [
    "apps/academorix/landing/a.ts",
    "apps/academorix/landing/deep/b.ts",
    "packages/x/y.ts",
    "packages/oversight/z.ts",
    "README.md",
  ];
  assert.deepEqual(
    githubMatch(files, ["apps/academorix/landing/**", "packages/**", "!packages/oversight/**"]),
    ["apps/academorix/landing/a.ts", "apps/academorix/landing/deep/b.ts", "packages/x/y.ts"],
  );
  assert.deepEqual(githubMatch(["a/b.ts", "a/c/d.ts"], ["a/*"]), ["a/b.ts"]);
  // Order matters: the exclusion came first, so the later include wins.
  assert.deepEqual(
    githubMatch(["packages/oversight/z.ts"], ["!packages/oversight/**", "packages/**"]),
    ["packages/oversight/z.ts"],
  );
  // Only exclusions match nothing.
  assert.deepEqual(githubMatch(["a.ts"], ["!b/**"]), []);
});

test("workflowPathFilters reads push and pull_request paths from the on key", () => {
  assert.deepEqual(
    workflowPathFilters({
      on: { push: { paths: ["a/**"] }, pull_request: { branches: ["main"] } },
    }),
    { push: ["a/**"], pull_request: null },
  );
  assert.deepEqual(workflowPathFilters({ on: "push" }), { push: null, pull_request: null });
  assert.deepEqual(workflowPathFilters({ on: ["push"] }), { push: null, pull_request: null });
  assert.deepEqual(workflowPathFilters(null), { push: null, pull_request: null });
});

test("same: the workflow and the plan both reach the unit", () => {
  const r = shadowCompare({
    units: [v1("web", ["apps/academorix/landing/**"], { workflows: ["frontends.yml"] })],
    changed: ["apps/academorix/landing/a.ts"],
    workflows,
  });
  assert.deepEqual(r, [
    {
      unit: "web",
      real: true,
      realBy: ["frontends.yml"],
      plan: true,
      verdict: "same",
      unmatchedFiles: [],
    },
  ]);
});

test("plan-narrower lists the files the real filter matched and no trigger reached", () => {
  const r = shadowCompare({
    units: [v1("web", ["apps/academorix/landing/**"], { workflows: ["frontends.yml"] })],
    changed: ["apps/academorix/landing/a.ts", "packages/ui/x.ts", "packages/oversight/skip.ts"],
    workflows,
  });
  // apps/academorix/landing/a.ts is reached by the plan, so the unit is planned: same, with nothing unmatched.
  assert.equal(r[0].plan, true);
  assert.equal(r[0].verdict, "same");
  assert.deepEqual(r[0].unmatchedFiles, []);

  const only = shadowCompare({
    units: [v1("web", ["apps/academorix/landing/**"], { workflows: ["frontends.yml"] })],
    changed: ["packages/ui/x.ts", "packages/oversight/skip.ts"],
    workflows,
  });
  assert.equal(only[0].real, true);
  assert.equal(only[0].plan, false);
  assert.equal(only[0].verdict, "plan-narrower");
  assert.deepEqual(only[0].unmatchedFiles, ["packages/ui/x.ts"]); // the ! pattern excluded the other
});

test("plan-narrower shows at most five unmatched files", () => {
  const changed = Array.from({ length: 8 }, (_, i) => `packages/p/f${i}.ts`);
  const r = shadowCompare({
    units: [v1("web", ["apps/academorix/landing/**"], { workflows: ["frontends.yml"] })],
    changed,
    workflows,
  });
  assert.equal(r[0].unmatchedFiles.length, 5);
});

test("plan-wider: the plan reaches a unit no real workflow starts", () => {
  const r = shadowCompare({
    units: [v1("studio", ["apps/academorix/cms/**"], { workflows: ["frontends.yml"] })],
    changed: ["apps/academorix/cms/a.ts"],
    workflows,
  });
  assert.equal(r[0].real, false);
  assert.equal(r[0].plan, true);
  assert.equal(r[0].verdict, "plan-wider");
  assert.deepEqual(r[0].unmatchedFiles, []);
});

test("a workflow without a path filter for the event is skipped", () => {
  const units = [v1("api", ["services/**"], { workflows: ["backend.yml"] })];
  const push = shadowCompare({ units, changed: ["services/a.ts"], workflows, event: "push" });
  assert.equal(push[0].real, true);
  const pr = shadowCompare({ units, changed: ["services/a.ts"], workflows, event: "pull_request" });
  assert.equal(pr[0].real, false); // backend.yml has no pull_request paths here
  assert.equal(pr[0].verdict, "plan-wider");
  const none = shadowCompare({
    units: [v1("m", ["services/**"], { workflows: ["manual.yml", "unknown.yml"] })],
    changed: ["services/a.ts"],
    workflows,
  });
  assert.equal(none[0].real, false);
});

test("the pull_request event reads on.pull_request.paths", () => {
  const r = shadowCompare({
    units: [
      v1("web", ["apps/academorix/landing/**"], { workflows: ["frontends.yml", "previews.yml"] }),
    ],
    changed: ["apps/academorix/help/a.ts", "apps/academorix/landing/b.ts"],
    workflows,
    event: "pull_request",
  });
  assert.deepEqual(r[0].realBy, ["frontends.yml", "previews.yml"]);
});

test("a unit that deploys by hand is never real", () => {
  const r = shadowCompare({
    units: [
      v1("desktop", ["apps/academorix/console/src-tauri/**"], {
        by: "manual",
        manual: "pnpm tauri build",
        workflows: ["frontends.yml"],
      }),
    ],
    changed: ["apps/academorix/help/a.ts", "apps/academorix/console/src-tauri/a.rs"],
    workflows,
  });
  assert.equal(r[0].real, false);
  assert.equal(r[0].plan, true);
});

test("fan-out: one real member starts the whole group", () => {
  const fan = {
    workflows: ["frontends.yml"],
    script: "packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh",
    fanOut: true,
  };
  const r = byUnit(
    shadowCompare({
      units: [
        v1("web", ["apps/academorix/landing/**"], fan),
        v1("docs", ["apps/academorix/help/**"], fan),
        v1("sites", ["apps/sites/renderer/**"], fan),
        v1("alone", ["apps/alone/**"], { workflows: ["frontends.yml"] }),
      ],
      changed: ["apps/academorix/help/a.ts"],
      workflows,
    }),
  );
  assert.equal(r.docs.real, true);
  assert.equal(r.docs.fanOut, undefined); // started by its own filter
  assert.equal(r.docs.verdict, "same");
  assert.equal(r.web.real, true);
  assert.equal(r.web.fanOut, true);
  assert.equal(r.web.plan, false);
  assert.equal(r.web.verdict, "plan-narrower");
  assert.deepEqual(r.web.realBy, ["frontends.yml"]);
  assert.deepEqual(r.web.unmatchedFiles, ["apps/academorix/help/a.ts"]);
  assert.equal(r.sites.real, true);
  // Same workflow but not fan-out: judged on its own files only.
  assert.equal(r.alone.real, false);
});

test("fan-out groups need the same first workflow and script", () => {
  const r = byUnit(
    shadowCompare({
      units: [
        v1("docs", ["apps/academorix/help/**"], {
          workflows: ["frontends.yml"],
          script: "a.sh",
          fanOut: true,
        }),
        v1("web", ["apps/academorix/landing/**"], {
          workflows: ["frontends.yml"],
          script: "b.sh",
          fanOut: true,
        }),
      ],
      changed: ["apps/academorix/help/a.ts"],
      workflows,
    }),
  );
  assert.equal(r.web.real, false);
});

test("version 2 units use the derived triggers and legacy.deploy", () => {
  const derive = (doc) => ({
    globs: [...doc.paths.own.map((d) => `${d}/**`), "packages/ui/**"],
    packages: [],
    extra: [],
    own: [],
  });
  const unit = v2("web", ["apps/academorix/landing"], { workflows: ["frontends.yml"] });
  const covered = shadowCompare({
    units: [unit],
    changed: ["packages/ui/a.ts"],
    workflows,
    derive,
  });
  assert.equal(covered[0].verdict, "same");
  const missing = shadowCompare({
    units: [unit],
    changed: ["packages/other/a.ts"],
    workflows,
    derive,
  });
  assert.equal(missing[0].verdict, "plan-narrower");
  assert.deepEqual(missing[0].unmatchedFiles, ["packages/other/a.ts"]);
});

test("an unreadable diff plans every unit and treats filtered workflows as real", () => {
  const r = shadowCompare({
    units: [
      v1("web", ["apps/academorix/landing/**"], { workflows: ["frontends.yml"] }),
      v1("m", ["x/**"], { workflows: ["manual.yml"] }),
    ],
    changed: null,
    workflows,
  });
  const u = byUnit(r);
  assert.equal(u.web.real, true);
  assert.equal(u.web.plan, true);
  assert.equal(u.m.real, false);
  assert.equal(u.m.verdict, "plan-wider");
});

test("an unreadable unit entry is left out and results are sorted by unit", () => {
  const r = shadowCompare({
    units: [
      { file: "x/runway.yaml", error: "bad yaml" },
      { file: "b/runway.yaml", doc: v1("b", ["b/**"], { workflows: ["frontends.yml"] }) },
      v1("a", ["a/**"], { workflows: ["frontends.yml"] }),
    ],
    changed: [],
    workflows,
  });
  assert.deepEqual(
    r.map((x) => x.unit),
    ["a", "b"],
  );
});

test("renderers show reached units, the verdicts and the totals", () => {
  const results = shadowCompare({
    units: [
      // web has a workflow of its own (any start of it counts); studio and idle share frontends.yml.
      v1("web", ["apps/academorix/landing/**"], { workflows: ["backend.yml"] }),
      v1("studio", ["apps/academorix/cms/**"], { workflows: ["frontends.yml"] }),
      v1("idle", ["idle/**"], { workflows: ["frontends.yml"] }),
    ],
    changed: ["apps/academorix/cms/a.ts", "services/api/a.ts"],
    workflows,
  });
  const context = { ref: "main", event: "push", all: false };
  const text = renderText(results, context);
  assert.match(text, /report only/);
  assert.match(text, /web\s+yes\s+no\s+plan-narrower\s+backend\.yml/);
  assert.match(text, /studio\s+no\s+yes\s+plan-wider/);
  assert.doesNotMatch(text, /\bidle\b\s+(yes|no)/);
  assert.match(text, /same 0, plan-narrower 1, plan-wider 1, not reached 1/);
  const md = renderMarkdown(results, context);
  assert.match(md, /^## Shadow check/);
  assert.match(md, /\| `web` \| backend\.yml \| no \| plan-narrower \| services\/api\/a\.ts \|/);
  const json = JSON.parse(renderJson(results, context));
  assert.equal(json.version, 1);
  assert.equal(json.units.length, 3);
  assert.deepEqual(json.context, context);
});

test("readWorkflows reads the path filters of every workflow file", () => {
  const dir = mkdtempSync(join(tmpdir(), "runway-shadow-"));
  mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
  writeFileSync(
    join(dir, ".github", "workflows", "a.yml"),
    "name: a\non:\n  push:\n    paths:\n      - apps/a/**\n  pull_request:\n    branches: [main]\njobs: {}\n",
  );
  writeFileSync(join(dir, ".github", "workflows", "broken.yml"), "name: [unclosed\n");
  writeFileSync(join(dir, ".github", "workflows", "notes.txt"), "ignored");
  assert.deepEqual(readWorkflows(dir), { "a.yml": { push: ["apps/a/**"], pull_request: null } });
  assert.deepEqual(readWorkflows(join(dir, "missing")), {});
});

test("the CLI exits 2 without --base and --head, and for an unknown event or format", () => {
  const dir = mkdtempSync(join(tmpdir(), "runway-shadow-"));
  const run = (...args) =>
    spawnSync(process.execPath, [script, "--root", dir, ...args], { encoding: "utf8" }).status;
  assert.equal(run(), 2);
  assert.equal(run("--base", "a", "--head", "b", "--event", "workflow_dispatch"), 2);
  assert.equal(run("--base", "a", "--head", "b", "--format", "yaml"), 2);
  assert.equal(run("--bogus"), 2);
});

test("the CLI reports and exits 0 even when the diff cannot be read", () => {
  const dir = mkdtempSync(join(tmpdir(), "runway-shadow-"));
  const r = spawnSync(
    process.execPath,
    [
      script,
      "--root",
      dir,
      "--base",
      "nope",
      "--head",
      "nope",
      "--ref",
      "main",
      "--format",
      "json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.context.all, true);
  assert.deepEqual(out.units, []);
});
