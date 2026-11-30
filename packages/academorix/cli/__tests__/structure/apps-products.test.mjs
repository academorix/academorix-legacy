import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  pendingPlacements,
  placeLockfile,
  placeOf,
  pruneEmptyDirs,
} from "../../src/core/structure/functions/apps-products.function.mjs";

const placements = [
  { from: "apps/console", to: "apps/academorix/console" },
  { from: "apps/edge", to: "workers/platform/edge" },
  { from: "apps/sites", to: "apps/sites/sites" },
  { from: "apps/shopify-app", to: "packages/integrations/shopify" },
];

test("a path follows the longest placement that covers it", () => {
  assert.equal(placeOf("apps/console/src/x.ts", placements), "apps/academorix/console/src/x.ts");
  assert.equal(placeOf("apps/edge", placements), "workers/platform/edge");
  assert.equal(placeOf("apps/console-kit/x", placements), "apps/console-kit/x");
  assert.equal(placeOf("packages/a/b", placements), "packages/a/b");
  // a path already in a placed folder stays, also when the new folder starts with the old one
  assert.equal(placeOf("apps/sites/sites/src/x.ts", placements), "apps/sites/sites/src/x.ts");
  assert.equal(placeOf("apps/sites/src/x.ts", placements), "apps/sites/sites/src/x.ts");
});

const LOCK = [
  "lockfileVersion: '9.0'",
  "",
  "importers:",
  "",
  "  .:",
  "    devDependencies:",
  "      turbo:",
  "        version: 2.0.0",
  "",
  "  apps/console:",
  "    dependencies:",
  "      '@academorix/api':",
  "        specifier: workspace:*",
  "        version: link:../../packages/academorix/api",
  "",
  "  apps/edge:",
  "    dependencies:",
  "      wrangler:",
  "        specifier: 'catalog:'",
  "        version: 4.0.0",
  "",
  "  apps/shopify-app: {}",
  "",
  "  packages/academorix/api: {}",
  "",
  "packages:",
  "",
  "  turbo@2.0.0:",
  "    resolution: {integrity: sha512-x}",
  "",
].join("\n");

test("the lockfile importers follow their units and the rest is untouched", () => {
  const out = placeLockfile(LOCK, placements);
  assert.match(out, /\n {2}apps\/academorix\/console:\n/);
  assert.match(out, /\n {2}workers\/platform\/edge:\n/);
  assert.match(out, /\n {2}packages\/integrations\/shopify: \{\}\n/);
  // the link keeps naming the same package from its new, deeper folder
  assert.match(out, /version: link:\.\.\/\.\.\/\.\.\/packages\/academorix\/api\n/);
  // importers stay in key order
  const keys = [...out.matchAll(/^ {2}(\S.*?):(?: \{\})?$/gm)].map((m) => m[1]);
  const importers = keys.slice(0, keys.indexOf("turbo@2.0.0"));
  assert.deepEqual(importers, [...importers].sort());
  // packages and everything after importers are byte for byte the same
  assert.equal(out.slice(out.indexOf("\npackages:")), LOCK.slice(LOCK.indexOf("\npackages:")));
  assert.equal(placeLockfile(out, placements), out);
});

test("a lockfile without importers is returned as it is", () => {
  assert.equal(placeLockfile("lockfileVersion: '9.0'\n", placements), "lockfileVersion: '9.0'\n");
});

test("a placement is pending until the unit's folder is gone from its old place", () => {
  const root = mkdtempSync(join(tmpdir(), "apps-products-test-"));
  try {
    mkdirSync(join(root, "apps/console"), { recursive: true });
    mkdirSync(join(root, "apps/sites"), { recursive: true });
    writeFileSync(join(root, "apps/sites/package.json"), "{}");
    assert.equal(pendingPlacements(root, placements).length, 2);
    // the console is placed (its target exists); the sites unit still holds its package.json at the old place
    mkdirSync(join(root, "apps/academorix/console"), { recursive: true });
    assert.deepEqual(
      pendingPlacements(root, placements).map((p) => p.from),
      ["apps/sites"],
    );
    rmSync(join(root, "apps/console"), { recursive: true });
    mkdirSync(join(root, "apps/sites/sites"), { recursive: true });
    rmSync(join(root, "apps/sites/package.json"));
    assert.equal(pendingPlacements(root, placements).length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("emptied folders are removed, the placed unit and its files stay", () => {
  const root = mkdtempSync(join(tmpdir(), "apps-products-test-"));
  try {
    mkdirSync(join(root, "apps/sites/src/deep"), { recursive: true });
    mkdirSync(join(root, "apps/sites/sites/src"), { recursive: true });
    writeFileSync(join(root, "apps/sites/sites/src/a.ts"), "export {};\n");
    pruneEmptyDirs(join(root, "apps/sites"), [join(root, "apps/sites/sites")]);
    assert.equal(existsSync(join(root, "apps/sites/src")), false);
    assert.equal(existsSync(join(root, "apps/sites/sites/src/a.ts")), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
