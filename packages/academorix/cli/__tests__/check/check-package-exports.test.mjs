/* ACA-2958: every package.json `exports` target resolves. A source target must exist; a dist/ target must be built by an
   entry of the package's tsdown config. Planted cases: a temp package with a missing target fails, the fixed one passes. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildEntries,
  exportTargets,
  scanPackageExports,
} from "../../src/core/check/functions/package-exports.function.mjs";

const repo = fileURLToPath(new URL("../../../../..", import.meta.url));

/** A throwaway repo with `files` ({ path: text }); returns its root and a cleanup. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "package-exports-"));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
const pkg = (exports) => JSON.stringify({ name: "@academorix/demo", exports });
const config = (...entries) =>
  `export default defineConfig({ entry: [${entries.map((e) => JSON.stringify(e)).join(", ")}] });`;

test("the repository: every exports target resolves", () => {
  assert.deepEqual(scanPackageExports(repo), []);
});

test("planted: a source target that does not exist fails, the fixed target passes", () => {
  const broken = tree({
    "packages/demo/package.json": pkg({
      "./cards": { "academorix-source": "./src/cards.ts" },
    }),
    "packages/demo/src/core/cards.ts": "export {};",
  });
  try {
    const found = scanPackageExports(broken.root);
    assert.equal(found.length, 1);
    assert.equal(found[0].rule, "missing-target");
    assert.equal(found[0].package, "packages/demo");
    assert.equal(found[0].subpath, "./cards");
    assert.equal(found[0].target, "./src/cards.ts");
  } finally {
    broken.cleanup();
  }
  const fixed = tree({
    "packages/demo/package.json": pkg({
      "./cards": { "academorix-source": "./src/core/cards.ts" },
    }),
    "packages/demo/src/core/cards.ts": "export {};",
  });
  try {
    assert.deepEqual(scanPackageExports(fixed.root), []);
  } finally {
    fixed.cleanup();
  }
});

test("a string target, a nested condition and an array are all read", () => {
  assert.deepEqual(
    exportTargets({
      ".": "./a.ts",
      "./b": { import: { types: "./b.d.ts", default: "./b.js" } },
      "./c": ["./c.ts"],
    }),
    [
      { subpath: ".", target: "./a.ts" },
      { subpath: "./b", target: "./b.d.ts" },
      { subpath: "./b", target: "./b.js" },
      { subpath: "./c", target: "./c.ts" },
    ],
  );
});

test("a dist target needs a tsdown entry that builds it", () => {
  const dist = {
    "./cards": {
      "academorix-source": "./src/core/cards.ts",
      types: "./dist/cards.d.mts",
      default: "./dist/cards.mjs",
    },
  };
  const built = tree({
    "packages/demo/package.json": pkg(dist),
    "packages/demo/tsdown.config.ts": config("src/core/cards.ts", "src/core/other.ts"),
    "packages/demo/src/core/cards.ts": "export {};",
    "packages/demo/src/core/other.ts": "export {};",
  });
  try {
    assert.deepEqual(scanPackageExports(built.root), []);
  } finally {
    built.cleanup();
  }
  // The entry was dropped from the build: both dist targets fail.
  const dropped = tree({
    "packages/demo/package.json": pkg(dist),
    "packages/demo/tsdown.config.ts": config("src/core/other.ts"),
    "packages/demo/src/core/cards.ts": "export {};",
    "packages/demo/src/core/other.ts": "export {};",
  });
  try {
    const found = scanPackageExports(dropped.root);
    assert.deepEqual(
      found.map((f) => f.rule),
      ["no-build-entry", "no-build-entry"],
    );
  } finally {
    dropped.cleanup();
  }
});

test("a dist target keeps the folder layout of the common entry base", () => {
  // src/index.ts + src/core/x.ts: the base is src/, so x builds to dist/core/x.mjs (not dist/x.mjs).
  const files = (target) => ({
    "packages/demo/package.json": pkg({ "./x": { default: target } }),
    "packages/demo/tsdown.config.ts": config("src/index.ts", "src/core/x.ts"),
    "packages/demo/src/index.ts": "export {};",
    "packages/demo/src/core/x.ts": "export {};",
  });
  const wrong = tree(files("./dist/x.mjs"));
  const right = tree(files("./dist/core/x.mjs"));
  try {
    assert.equal(scanPackageExports(wrong.root).length, 1);
    assert.deepEqual(scanPackageExports(right.root), []);
  } finally {
    wrong.cleanup();
    right.cleanup();
  }
});

test("a dist target in a package with no tsdown config fails", () => {
  const t = tree({ "packages/demo/package.json": pkg({ ".": { default: "./dist/index.mjs" } }) });
  try {
    assert.deepEqual(
      scanPackageExports(t.root).map((f) => f.rule),
      ["no-build-config"],
    );
  } finally {
    t.cleanup();
  }
});

test("glob entries expand and a ! entry removes matches", () => {
  const t = tree({
    "packages/demo/tsdown.config.ts": config("src/index.ts", "src/core/*.ts", "!src/**/*.test.ts"),
    "packages/demo/src/index.ts": "",
    "packages/demo/src/core/a.ts": "",
    "packages/demo/src/core/a.test.ts": "",
  });
  try {
    assert.deepEqual(buildEntries(join(t.root, "packages/demo")).entries, [
      "src/core/a.ts",
      "src/index.ts",
    ]);
  } finally {
    t.cleanup();
  }
});

test("apps, services and tools are scanned too; node_modules is not", () => {
  const t = tree({
    "apps/demo/package.json": pkg({ ".": "./missing.ts" }),
    "services/demo/package.json": pkg({ ".": "./missing.ts" }),
    "tools/demo/package.json": pkg({ ".": "./missing.ts" }),
    "packages/demo/node_modules/x/package.json": pkg({ ".": "./missing.ts" }),
  });
  try {
    assert.deepEqual(
      scanPackageExports(t.root).map((f) => f.package),
      ["apps/demo", "services/demo", "tools/demo"],
    );
  } finally {
    t.cleanup();
  }
});
