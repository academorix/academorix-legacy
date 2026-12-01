#!/usr/bin/env node
// Academorix file contract:
// Purpose: tests for the test layout guard, packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs (ACA-2958).
// Boundary: node:test; pure calls on path lists, plus runs of the script against throwaway git checkouts under the OS temp folder.
// Runtime: Node 24 (`pnpm academorix test ci`).
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md section 7.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  TEST_LAYOUT_ALLOW,
  allowedBy,
  isTestFile,
  parseArgs,
  testLayoutFindings,
} from "../../src/core/scripts/ci/test-layout.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/ci/test-layout.script.mjs");

const rules = (files) => testLayoutFindings(files).map((f) => `${f.rule} ${f.path}`);

test("tests inside __tests__ folders pass, whatever the depth and the kind", () => {
  assert.deepEqual(
    rules([
      "packages/academorix/domain/src/core/__tests__/money.test.ts",
      "packages/academorix/cli/__tests__/ci/secret-scan.test.mjs",
      "apps/academorix/journeys/src/__tests__/console/shell.test.ts",
      ".github/actions/encore-cli/__tests__/install.test.sh",
      "infra/gcp-vision/__tests__/vision.tftest.hcl",
      "workers/academorix/vision-worker/src/worker/__tests__/batch_test.py",
      "workers/academorix/vision-worker/src/worker/__tests__/fixtures/job-spec-v1.json",
    ]),
    [],
  );
});

test("a test file outside __tests__ fails, for every kind of test", () => {
  assert.deepEqual(
    rules([
      "packages/academorix/domain/src/core/money.test.ts",
      "apps/academorix/journeys/scripts/ci/backend-port.test.sh",
      "infra/gcp-vision/tests/vision.tftest.hcl",
      "workers/academorix/vision-worker/src/worker/batch_test.py",
      "workers/academorix/vision-worker/src/worker/test_batch.py",
      ".agents/hooks/guard/decide.test.ts",
    ]),
    [
      "outside-tests .agents/hooks/guard/decide.test.ts",
      "outside-tests apps/academorix/journeys/scripts/ci/backend-port.test.sh",
      "outside-tests infra/gcp-vision/tests/vision.tftest.hcl",
      "outside-tests packages/academorix/domain/src/core/money.test.ts",
      "outside-tests workers/academorix/vision-worker/src/worker/batch_test.py",
      "outside-tests workers/academorix/vision-worker/src/worker/test_batch.py",
    ],
  );
});

test("a .spec file fails even inside __tests__; outside it fails twice", () => {
  assert.deepEqual(
    rules([
      "apps/academorix/journeys/src/__tests__/console/shell.spec.ts",
      "apps/academorix/console/src/shell.spec.tsx",
    ]),
    [
      "outside-tests apps/academorix/console/src/shell.spec.tsx",
      "spec-file apps/academorix/console/src/shell.spec.tsx",
      "spec-file apps/academorix/journeys/src/__tests__/console/shell.spec.ts",
    ],
  );
});

test("a root tests/ folder is one finding with its file count; a deeper tests/ folder is not", () => {
  const findings = testLayoutFindings([
    "tests/README.md",
    "tests/__tests__/journey.test.ts",
    "apps/academorix/mobile/src/app/tests/index.tsx",
    "apps/academorix/mobile/src/app/tests/[teamId].tsx",
  ]);
  assert.deepEqual(findings, [
    {
      rule: "root-tests",
      path: "tests/",
      message: "a root tests/ folder (2 files): tests sit in __tests__/ beside their subject",
    },
  ]);
});

test("files that only look like tests are not read as tests", () => {
  for (const path of [
    "workers/academorix/vision-worker/src/worker/job-spec-v1.json",
    "packages/academorix/cli/src/core/commands/test/ci.command.mjs",
    "apps/academorix/mobile/src/app/tests/index.tsx",
    "workers/academorix/vision-worker/src/worker/conftest.py",
    "packages/academorix/domain/src/core/latest.ts",
  ])
    assert.equal(isTestFile(path), false, path);
  for (const path of [
    "a/b.test.ts",
    "a/b.spec.mjs",
    "a/b.test.sh",
    "a/b.tftest.hcl",
    "a/b_test.py",
    "a/test_b.py",
  ])
    assert.equal(isTestFile(path), true, path);
});

test("the allow-list covers the vendored skills only, each entry with a reason", () => {
  assert.ok(TEST_LAYOUT_ALLOW.length > 0);
  for (const entry of TEST_LAYOUT_ALLOW) {
    assert.ok(entry.prefix.endsWith("/"), entry.prefix);
    assert.ok(entry.reason.length > 0, entry.prefix);
  }
  assert.ok(allowedBy(".agents/skills/ui-ux-pro-max/scripts/tests/test_core.py"));
  assert.equal(allowedBy(".agents/hooks/guard/decide.test.ts"), undefined);
  assert.deepEqual(rules([".agents/skills/ui-ux-pro-max/scripts/tests/test_core.py"]), []);
  // another allow-list replaces the default one
  assert.deepEqual(
    testLayoutFindings(["vendor/x/tests/a.spec.ts"], {
      allow: [{ prefix: "vendor/", reason: "fixture" }],
    }),
    [],
  );
});

test("parseArgs takes --json and --root and refuses anything else", () => {
  assert.deepEqual(parseArgs([]), { json: false, root: null });
  assert.deepEqual(parseArgs(["--json", "--root", "/r"]), { json: true, root: "/r" });
  assert.throws(() => parseArgs(["--root"]), /--root needs a path/);
  assert.throws(() => parseArgs(["--strict"]), /unknown argument: --strict/);
});

/** A throwaway git checkout holding the given files (each with a one-line body). */
function checkout(files) {
  const root = mkdtempSync(join(tmpdir(), "test-layout-"));
  const git = (...args) => {
    const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q");
  for (const file of files) {
    mkdirSync(join(root, dirname(file)), { recursive: true });
    writeFileSync(join(root, file), "x\n");
  }
  git("add", "--", ...files);
  return root;
}

const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

test("the script exits 0 on a clean checkout and 1 on a finding, and --json lists the findings", () => {
  const clean = checkout(["src/__tests__/a.test.ts", "src/a.ts"]);
  const ok = run("--root", clean);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /test layout: ok/);

  const dirty = checkout(["src/a.spec.ts", "tests/b.test.ts"]);
  const bad = run("--root", dirty, "--json");
  assert.equal(bad.status, 1);
  assert.deepEqual(
    JSON.parse(bad.stdout).map((f) => `${f.rule} ${f.path}`),
    [
      "outside-tests src/a.spec.ts",
      "spec-file src/a.spec.ts",
      "root-tests tests/",
      "outside-tests tests/b.test.ts",
    ],
  );
});

test("the script exits 2 on an unknown argument", () => {
  const r = run("--nope");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown argument: --nope/);
});
