#!/usr/bin/env node
/* Tests for runway-lib.mjs (node:test, temp directories). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import {
  findRunwayFiles,
  globToRegExp,
  listFiles,
  loadSchema,
  loadUnits,
  matchesAny,
  validate,
} from "../../src/core/runway/functions/runway-lib.function.mjs";

const tree = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "runway-lib-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
};

const good = () => ({
  version: 1,
  unit: "console",
  kind: "cloudflare-worker-vite",
  owner: { lane: "build" },
  paths: { own: ["apps/academorix/console"], triggers: ["apps/academorix/console/**"] },
  build: { command: "pnpm --filter @x/console build" },
  checks: ["pnpm --filter @x/console typecheck"],
  deploy: { by: "workflow", workflows: ["frontends.yml"], target: "console" },
  environments: {
    production: { trigger: "dispatch", approval: "approve-production", hosts: ["a.example.com"] },
  },
  secrets: { ci: ["CLOUDFLARE_API_TOKEN"] },
  health: { path: "/" },
});

test("globs: ** crosses folders, * stays in one segment", () => {
  assert.ok(matchesAny("apps/academorix/console/src/a/b.ts", ["apps/academorix/console/**"]));
  assert.ok(matchesAny("apps/academorix/console/x", ["apps/academorix/console/**"]));
  assert.ok(!matchesAny("apps/console-x/file", ["apps/academorix/console/**"]));
  assert.ok(!matchesAny("apps/academorix/console", ["apps/academorix/console/**"]));
  assert.ok(matchesAny("apps/academorix/console/a.ts", ["apps/academorix/console/*"]));
  assert.ok(!matchesAny("apps/academorix/console/src/a.ts", ["apps/academorix/console/*"]));
  assert.ok(matchesAny("README.md", ["**/*.md"]));
  assert.ok(matchesAny("docs/a/b.md", ["**/*.md"]));
  assert.ok(!matchesAny("docs/a/b.mdx", ["**/*.md"]));
});

test("globs: {a,b} alternatives, ? one char, dots are literal", () => {
  assert.ok(matchesAny("packages/a/src/x.ts", ["packages/{a,b}/**"]));
  assert.ok(matchesAny("packages/b/x", ["packages/{a,b}/**"]));
  assert.ok(!matchesAny("packages/c/x", ["packages/{a,b}/**"]));
  assert.ok(matchesAny("dist/a.js", ["dist/*.{js,css}"]));
  assert.ok(matchesAny("v1/x", ["v?/x"]));
  assert.ok(!matchesAny("v12/x", ["v?/x"]));
  assert.ok(matchesAny("pnpm-lock.yaml", ["pnpm-lock.yaml"]));
  assert.ok(!matchesAny("pnpm-lockXyaml", ["pnpm-lock.yaml"]));
  assert.ok(matchesAny("a/b/c/d.ts", ["a/**/d.ts"]));
  assert.ok(matchesAny("a/d.ts", ["a/**/d.ts"]));
  assert.ok(globToRegExp("x/**").test("x/y/z/w"));
});

test("validate: a good document is clean, against the real schema", () => {
  assert.deepEqual(validate(good(), loadSchema(tree({}))), []);
});

test("validate: reports missing, unknown, wrong type, enum, pattern, const, minItems", () => {
  const schema = loadSchema(tree({}));
  const bad = good();
  delete bad.build;
  bad.extra = 1;
  bad.version = 2;
  bad.kind = "lambda";
  bad.unit = "Bad Name";
  bad.paths.own = [];
  bad.checks = [""];
  bad.deploy.workflows = ["not a file"];
  bad.secrets.ci = ["lower-case-dash"];
  bad.environments = { moon: { trigger: "x", approval: "none" } };
  bad.owner = "build";
  const out = validate(bad, schema).join("\n");
  assert.match(out, /build: required/);
  assert.match(out, /extra: unknown property/);
  assert.match(out, /version: must be 1/);
  assert.match(out, /kind: must be one of/);
  assert.match(out, /unit: "Bad Name" does not match/);
  assert.match(out, /paths\.own: needs at least 1 item/);
  assert.match(out, /checks\[0\]: must not be shorter/);
  assert.match(out, /deploy\.workflows\[0\]: .*does not match/);
  assert.match(out, /secrets\.ci\[0\]: .*does not match/);
  assert.match(out, /environments\.moon: name must be one of/);
  assert.match(out, /owner: expected object, got string/);
});

test("validate: minProperties, $ref, nested additionalProperties", () => {
  const schema = loadSchema(tree({}));
  const d = good();
  d.environments = {};
  assert.match(validate(d, schema).join("\n"), /environments: needs at least 1 property/);
  const e = good();
  e.environments.production.approval = "maybe";
  e.environments.production.surprise = true;
  const out = validate(e, schema).join("\n");
  assert.match(out, /environments\.production\.approval: must be one of/);
  assert.match(out, /environments\.production\.surprise: unknown property/);
  assert.match(validate(null, schema).join("\n"), /\(root\): expected object, got null/);
});

test("validate: a custom schema with a $ref and additionalProperties as a schema", () => {
  const schema = {
    type: "object",
    additionalProperties: { $ref: "#/$defs/n" },
    $defs: { n: { type: "integer" } },
  };
  assert.deepEqual(validate({ a: 1, b: 2 }, schema), []);
  assert.deepEqual(validate({ a: "x" }, schema), ["a: expected integer, got string"]);
});

test("findRunwayFiles walks a plain directory, skips node_modules, sorted", () => {
  const root = tree({
    "services/runway.yaml": "a: 1",
    "apps/academorix/console/runway.yaml": "a: 1",
    "apps/academorix/console/node_modules/dep/runway.yaml": "a: 1",
    "apps/academorix/console/runway.yaml.bak": "x",
    "README.md": "x",
  });
  assert.deepEqual(findRunwayFiles(root), [
    "apps/academorix/console/runway.yaml",
    "services/runway.yaml",
  ]);
  assert.ok(!listFiles(root).some((f) => f.includes("node_modules")));
});

test("findRunwayFiles in a git work tree includes untracked files and skips ignored ones", () => {
  const root = tree({
    "a/runway.yaml": "a: 1",
    "b/runway.yaml": "a: 1",
    ".gitignore": "b/\n",
  });
  assert.equal(spawnSync("git", ["init", "-q", root]).status, 0);
  assert.deepEqual(findRunwayFiles(root), ["a/runway.yaml"]);
});

test("loadUnits parses, and returns a parse error instead of throwing", () => {
  const root = tree({
    "a/runway.yaml": "unit: a\nversion: 1\n",
    "b/runway.yaml": "unit: [unclosed\n",
  });
  const units = loadUnits(root);
  assert.equal(units.length, 2);
  assert.deepEqual(units[0], { file: "a/runway.yaml", dir: "a", doc: { unit: "a", version: 1 } });
  assert.equal(units[1].file, "b/runway.yaml");
  assert.equal(units[1].dir, "b");
  assert.ok(units[1].error && !units[1].doc);
});
