// CTO order, 25 Nov (ACA-2356): a pull request into development or staging runs the backend and e2e suites, as one
// into main or integrate/** does. This pins the pull_request branch filters of both workflows (the push filters are
// separate and unchanged).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const workflows = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  ".github",
  "workflows",
);
const branchesOf = (file) =>
  parse(readFileSync(join(workflows, file), "utf8")).on.pull_request.branches;

test("backend.yml: pull requests into main, development, staging, integrate/** and launch/** run it", () => {
  assert.deepEqual(branchesOf("backend.yml"), [
    "main",
    "development",
    "staging",
    "integrate/**",
    "launch/**",
  ]);
});

test("e2e.yml: pull requests into main, development, staging and integrate/** run it", () => {
  assert.deepEqual(branchesOf("e2e.yml"), ["main", "development", "staging", "integrate/**"]);
});
