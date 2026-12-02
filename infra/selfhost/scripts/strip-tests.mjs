#!/usr/bin/env node
// Academorix file contract:
// Purpose: keeps test code and test fixtures out of the production backend image (ACA-3137, CTO ruling on x4): removes the backend's __tests__ folders, *.test.* / *.spec.* files and test-fixture folders and files from the throwaway services/ copy build-image.sh hands to `encore build docker`, and checks a file listing (the built tree or the image's own listing) for any of them.
// Boundary: removes files only under the services folder it is given, never inside node_modules (third-party packages are left as published) and never in a git worktree (build-image.sh runs it in its git-archive run folder). Reads no secret.
// Runtime: node (no dependencies)
// Governing contract: infra/selfhost/RUNBOOK.md ("Image")
//
//   node infra/selfhost/scripts/strip-tests.mjs <services dir>          # strip (build-image.sh)
//   node infra/selfhost/scripts/strip-tests.mjs --check <listing file>  # one path per line; exit 1 on a test path
//
// "Fixtures" here means TEST fixtures only. Runtime code in services uses the word for sports fixtures
// (competition `reschedule-fixture.action.ts`, `video-fixture.ts`) and for the fake-adapter data it serves
// (`content-fixture.function.ts`): those are not matched. The rules are names a runtime file never uses;
// src/__tests__/image-contents.test.ts proves on the real tree that no kept file imports or reads a
// stripped one, and smoke.sh proves the stripped image boots.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Folder names whose whole subtree is test-only. */
export const TEST_DIRS = ["__tests__", "__fixtures__", "__mocks__", "contract-fixtures"];
/** Two-segment folder paths whose subtree is test-only (`src/contracts/testing`: test worlds and their fixtures). */
export const TEST_DIR_PAIRS = [["contracts", "testing"]];
/** File names that are test-only: `*.test.*`, `*.spec.*`, `*.fixture.*` (binary test inputs), `test-fixtures.*`. */
export const TEST_FILE = /(\.(test|spec|fixture)\.[^/]+|^test-fixtures\.[^/]+)$/;

/**
 * Files under a test folder that runtime code imports, so the build needs them (path relative to
 * services/, each with its reason). image-contents.test.ts fails when a kept file imports any other
 * stripped file, and when an entry here is no longer imported.
 */
export const RUNTIME_IMPORTED = {
  "platform/tenancy/src/__tests__/fake-brand.ts":
    "brand-provider.service.ts imports the fake brand provider it selects under `encore test`",
};

/**
 * Whether a path (relative or absolute, `/`-separated) names test code or a test fixture. Paths
 * inside node_modules are never test paths here: they belong to published packages.
 */
export function isTestPath(p) {
  const parts = p.split("/").filter(Boolean);
  if (parts.includes("node_modules")) return false;
  if (Object.keys(RUNTIME_IMPORTED).some((k) => p === k || p.endsWith(`/${k}`))) return false;
  if (parts.some((s) => TEST_DIRS.includes(s))) return true;
  for (const [a, b] of TEST_DIR_PAIRS)
    for (let i = 0; i + 1 < parts.length; i++)
      if (parts[i] === a && parts[i + 1] === b) return true;
  return TEST_FILE.test(parts.at(-1) ?? "");
}

/**
 * Walks a tree (node_modules, .encore and .git skipped) and returns every test path in it, relative
 * to `root`. A folder that is test-only is returned once, not file by file.
 */
export function findTestPaths(root) {
  const found = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (["node_modules", ".encore", ".git"].includes(e.name)) continue;
        // A test-only folder is returned whole (its subtree not walked), unless it holds a file
        // runtime code imports: then its files are returned one by one.
        const keepsOne = Object.keys(RUNTIME_IMPORTED).some((k) => k.startsWith(`${r}/`));
        if (isTestPath(`${r}/x`) && !keepsOne) found.push(`${r}/`);
        else walk(r);
      } else if (isTestPath(r)) found.push(r);
    }
  };
  walk("");
  return found;
}

/** Removes every test path under `servicesDir` (must hold `encore.app`); returns what it removed. */
export function stripTests(servicesDir) {
  if (!fs.existsSync(path.join(servicesDir, "encore.app")))
    throw new Error(`${servicesDir} has no encore.app`);
  const removed = findTestPaths(servicesDir);
  for (const r of removed) fs.rmSync(path.join(servicesDir, r), { recursive: true, force: true });
  return removed;
}

/**
 * The test files in a listing (one path per line, as `find` or `tar -t` prints it). Folder entries
 * (`…/`) are left out: a test folder that keeps a runtime-imported file is still listed as a folder.
 */
export const testPathsIn = (listing) =>
  listing
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.endsWith("/") && isTestPath(l));

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [arg, file] = process.argv.slice(2);
  if (arg === "--check") {
    if (!file) {
      console.error("usage: strip-tests.mjs --check <listing file>");
      process.exit(2);
    }
    const bad = testPathsIn(fs.readFileSync(file, "utf8"));
    if (bad.length > 0) {
      console.error(
        `strip-tests: ${bad.length} test path(s) in ${file}, e.g.\n  ${bad.slice(0, 20).join("\n  ")}`,
      );
      process.exit(1);
    }
    console.log(`strip-tests: no test path in ${file}`);
  } else if (arg) {
    const removed = stripTests(path.resolve(arg));
    console.log(`strip-tests: removed ${removed.length} test folders/files from ${arg}`);
  } else {
    console.error("usage: strip-tests.mjs <services dir> | --check <listing file>");
    process.exit(2);
  }
}
