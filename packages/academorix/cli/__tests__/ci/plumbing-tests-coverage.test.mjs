// Academorix file contract:
// Purpose: proves plumbing-tests.yml runs every tracked shell test of the GitHub actions and of the CLI: each one matches a glob of the workflow's test loop and of the box gate checks' loop (CI trim t5: the box runs them on every change, box-gate-checks.sh step plumbing; the workflow lost its pull_request trigger and runs by hand on our runners), so a test moved out of both (Window B's encore-test-db-reset.test.sh, ACA-2958 wb2) fails here instead of running nowhere.
// Boundary: reads the workflow and `git ls-files`; writes nothing.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (CI tools); .github/workflows/plumbing-tests.yml
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const workflow = readFileSync(resolve(root, ".github/workflows/plumbing-tests.yml"), "utf8");

/**
 * A glob as bash (globstar) and GitHub's paths filter read it: `**` spans folders (none included), `*` stays in one.
 * @param {string} glob
 * @returns {RegExp}
 */
export function globRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i += 1;
      if (glob[i + 1] === "/") {
        i += 1;
        re += "(?:.*/)?";
      } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** The globs of the `for t in … ; do` loop that runs the tests. */
const loopGlobs = () => {
  const m = /for t in ([^;]+); do/.exec(workflow);
  assert.ok(m, "the workflow has its `for t in …; do` test loop");
  return m[1].trim().split(/\s+/);
};

/** The globs of the box gate checks' plumbing loop (CI trim t5: the box runs the shell tests on every change). */
const boxLoopGlobs = () => {
  const box = readFileSync(
    resolve(root, "packages/academorix/cli/src/core/scripts/box/box-gate-checks.sh"),
    "utf8",
  );
  const m = /for t in ([^;]+); do bash "\$t"/.exec(box);
  assert.ok(m, "box-gate-checks.sh has its plumbing loop");
  return m[1].trim().split(/\s+/);
};

const tracked = execFileSync(
  "git",
  ["ls-files", "--", ".github/actions/*.test.sh", "packages/academorix/cli/*.test.sh"],
  { cwd: root, encoding: "utf8" },
)
  .split("\n")
  .filter(Boolean);

test("the glob reader: ** spans folders (none included), * stays in one", () => {
  const re = globRegex("packages/academorix/cli/**/*.test.sh");
  assert.ok(re.test("packages/academorix/cli/__tests__/ci/a.test.sh"));
  assert.ok(re.test("packages/academorix/cli/src/core/scripts/deploy/__tests__/b.test.sh"));
  assert.ok(re.test("packages/academorix/cli/c.test.sh"));
  assert.ok(
    !globRegex("packages/academorix/cli/__tests__/*/*.test.sh").test(
      "packages/academorix/cli/src/core/scripts/deploy/__tests__/b.test.sh",
    ),
  );
});

test("there are shell tests to check (the CLI's three and the actions')", () => {
  assert.ok(tracked.some((p) => p.endsWith("encore-test-db-reset.test.sh")));
  assert.ok(tracked.some((p) => p.startsWith(".github/actions/")));
});

test("every tracked shell test of the actions and the CLI is run by the loop (no orphan)", () => {
  const globs = loopGlobs().map(globRegex);
  const orphans = tracked.filter((p) => !globs.some((g) => g.test(p)));
  assert.deepEqual(orphans, [], "shell tests the workflow never runs");
});

test("every tracked shell test of the actions and the CLI runs in the box gate checks (CI trim t5)", () => {
  assert.doesNotMatch(workflow, /\n  pull_request:/, "plumbing-tests.yml runs by hand only");
  const globs = boxLoopGlobs().map(globRegex);
  const missed = tracked.filter((p) => !globs.some((g) => g.test(p)));
  assert.deepEqual(missed, [], "a change to these tests would not be tested on the box");
});
