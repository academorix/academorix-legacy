#!/usr/bin/env node
/* Tests for packages/academorix/cli/src/core/runway/src/functions/derive.function.mjs (node:test, temp-directory pnpm workspaces and the real tree). */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  deriveTriggers,
  workspacePackages,
} from "../../src/core/runway/src/functions/derive.function.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

const tree = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "runway-derive-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), typeof body === "string" ? body : JSON.stringify(body));
  }
  return dir;
};

const pkg = (name, deps = {}, extra = {}) => ({
  name,
  version: "0.0.0",
  dependencies: deps,
  ...extra,
});

// app -> ui -> core, app -> (dev) types; `lonely` depends on nothing and nobody reaches it.
const workspace = () =>
  tree({
    "pnpm-workspace.yaml": 'packages:\n  - "apps/*"\n  - "packages/*"\n',
    "package.json": { name: "root" },
    "apps/app/package.json": pkg(
      "@t/app",
      { "@t/ui": "workspace:*", react: "19" },
      {
        devDependencies: { "@t/types": "workspace:*" },
      },
    ),
    "packages/ui/package.json": pkg("@t/ui", { "@t/core": "workspace:*", clsx: "2" }),
    "packages/core/package.json": pkg("@t/core"),
    "packages/types/package.json": pkg("@t/types"),
    "packages/lonely/package.json": pkg("@t/lonely"),
    "packages/node_modules/ignored/package.json": pkg("@t/ignored"),
  });

test("workspacePackages lists every package of the globs with its workspace dependencies only", () => {
  const packages = workspacePackages(workspace());
  assert.deepEqual([...packages.keys()].sort(), [
    "@t/app",
    "@t/core",
    "@t/lonely",
    "@t/types",
    "@t/ui",
  ]);
  assert.equal(packages.get("@t/app").dir, "apps/app");
  assert.deepEqual(packages.get("@t/app").dependencies, ["@t/types", "@t/ui"]);
  assert.deepEqual(packages.get("@t/ui").dependencies, ["@t/core"]);
  assert.deepEqual(packages.get("@t/core").dependencies, []);
});

test("peerDependencies and optionalDependencies count; a self reference does not", () => {
  const root = tree({
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/a/package.json": pkg(
      "@t/a",
      { "@t/a": "workspace:*" },
      {
        peerDependencies: { "@t/b": "*" },
        optionalDependencies: { "@t/c": "workspace:*" },
      },
    ),
    "packages/b/package.json": pkg("@t/b"),
    "packages/c/package.json": pkg("@t/c"),
  });
  assert.deepEqual(workspacePackages(root).get("@t/a").dependencies, ["@t/b", "@t/c"]);
});

test("nested globs and negations are expanded; the repository root is not a package", () => {
  const root = tree({
    "pnpm-workspace.yaml": 'packages:\n  - "packages/*/*"\n  - "!packages/*/skip"\n  - services\n',
    "package.json": { name: "root" },
    "packages/x/one/package.json": pkg("@t/one"),
    "packages/x/skip/package.json": pkg("@t/skip"),
    "packages/x/one/deeper/package.json": pkg("@t/deeper"),
    "services/package.json": pkg("@t/services", { "@t/one": "workspace:*" }),
  });
  const packages = workspacePackages(root);
  assert.deepEqual([...packages.keys()].sort(), ["@t/one", "@t/services"]);
  assert.equal(packages.get("@t/services").dir, "services");
});

test("no pnpm-workspace.yaml means no packages", () => {
  assert.equal(workspacePackages(tree({ "package.json": { name: "root" } })).size, 0);
});

test("a version 2 unit's triggers: own folder, then the transitive closure, then paths.extra", () => {
  const root = workspace();
  const r = deriveTriggers(root, {
    version: 2,
    paths: { own: ["apps/app"], extra: ["pnpm-lock.yaml", "tools/deploy.sh"] },
  });
  assert.deepEqual(r.globs, [
    "apps/app/**",
    "packages/core/**",
    "packages/types/**",
    "packages/ui/**",
    "pnpm-lock.yaml",
    "tools/deploy.sh",
  ]);
  assert.deepEqual(r.packages, ["@t/app", "@t/core", "@t/types", "@t/ui"]);
  assert.deepEqual(r.own, ["@t/app"]);
  assert.deepEqual(r.extra, ["pnpm-lock.yaml", "tools/deploy.sh"]);
  assert.ok(!r.globs.includes("packages/lonely/**"), "a package nobody depends on is not reached");
});

test("an extra glob that is a whole workspace package brings that package's closure", () => {
  const root = workspace();
  // A shell (no package.json) that embeds the app: the app and everything the app needs are its inputs.
  const r = deriveTriggers(root, {
    version: 2,
    paths: { own: ["apps/shell"], extra: ["apps/app/**", "pnpm-lock.yaml"] },
  });
  assert.deepEqual(r.globs, [
    "apps/shell/**",
    "apps/app/**",
    "packages/core/**",
    "packages/types/**",
    "packages/ui/**",
    "pnpm-lock.yaml",
  ]);
  assert.deepEqual(r.own, []);
  assert.deepEqual(r.packages, ["@t/app", "@t/core", "@t/types", "@t/ui"]);
  // A glob that is not exactly a package folder (a file, a deeper folder) pulls nothing in.
  const plain = deriveTriggers(root, {
    version: 2,
    paths: { own: ["apps/shell"], extra: ["apps/app/src/**", "tools/x.sh"] },
  });
  assert.deepEqual(plain.packages, []);
});

test("a unit with no package.json has only its folders and extras", () => {
  const root = workspace();
  const r = deriveTriggers(root, {
    version: 2,
    paths: { own: ["workers/academorix/vision-worker"], extra: ["pnpm-lock.yaml"] },
  });
  assert.deepEqual(r.globs, ["workers/academorix/vision-worker/**", "pnpm-lock.yaml"]);
  assert.deepEqual(r.packages, []);
  assert.deepEqual(r.own, []);
});

test("a package inside an own folder is the unit's own and adds no second glob", () => {
  const root = tree({
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - apps/*/inner\n  - packages/*\n",
    "apps/app/package.json": pkg("@t/app"),
    "apps/app/inner/package.json": pkg("@t/inner", { "@t/core": "workspace:*" }),
    "packages/core/package.json": pkg("@t/core"),
  });
  const r = deriveTriggers(root, { version: 2, paths: { own: ["apps/app/"] } });
  assert.deepEqual(r.globs, ["apps/app/**", "packages/core/**"]);
  assert.deepEqual(r.own, ["@t/app", "@t/inner"]);
});

test("a dependency cycle terminates and each package is listed once", () => {
  const root = tree({
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/a/package.json": pkg("@t/a", { "@t/b": "workspace:*" }),
    "packages/b/package.json": pkg("@t/b", { "@t/a": "workspace:*" }),
  });
  const r = deriveTriggers(root, { version: 2, paths: { own: ["packages/a"] } });
  assert.deepEqual(r.packages, ["@t/a", "@t/b"]);
  assert.deepEqual(r.globs, ["packages/a/**", "packages/b/**"]);
});

test("a version 1 document returns its paths.triggers as written, with no packages", () => {
  const triggers = ["apps/app/**", "packages/ui/**", "!**/*.md", "pnpm-lock.yaml"];
  const r = deriveTriggers(workspace(), { version: 1, paths: { own: ["apps/app"], triggers } });
  assert.deepEqual(r, { globs: triggers, packages: [], extra: [], own: [] });
});

test("a packages map passed in is used as given", () => {
  const packages = new Map([
    ["@t/a", { dir: "p/a", dependencies: ["@t/b"] }],
    ["@t/b", { dir: "p/b", dependencies: [] }],
  ]);
  const r = deriveTriggers("/nowhere", { version: 2, paths: { own: ["p/a"] } }, packages);
  assert.deepEqual(r.globs, ["p/a/**", "p/b/**"]);
});

test("the real tree: the landing's closure holds its brand and theming packages", () => {
  const packages = workspacePackages(repo);
  assert.equal(packages.get("@academorix/landing")?.dir, "apps/academorix/landing");
  const r = deriveTriggers(
    repo,
    { version: 2, paths: { own: ["apps/academorix/landing"], extra: [] } },
    packages,
  );
  assert.equal(r.globs[0], "apps/academorix/landing/**");
  assert.ok(r.globs.includes("packages/academorix/brand/**"));
  assert.ok(r.globs.includes("packages/figentra/theming/**"));
  assert.ok(
    !r.globs.includes("apps/academorix/console/**"),
    "an app is not a dependency of another app",
  );
});
