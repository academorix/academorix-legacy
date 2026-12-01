#!/usr/bin/env node
// Academorix file contract:
// Purpose: the test layout guard (ACA-2958): fails on a test file outside a `__tests__/` folder, on any `.spec` file and on a root `tests/` folder.
// Boundary: reads `git ls-files` only; never writes, moves or edits a file. The allow-list below is the only way past it.
// Runtime: Node 24, no dependencies (`pnpm academorix check test-layout`, the ci.yml step "Test layout (blocking …)").
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md section 7 (tests sit in `__tests__/` beside their subject; the Stackra template: `src/**/__tests__/`, `*.test.*`, no root `tests/`).
//
//   node packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs                 one line per finding, exit 1 on any
//   node packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs --json          every finding: [{ rule, path, message }]
//   node packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs --root <dir>    another git checkout (the tests use it)
//
// The rules:
//   outside-tests   a test file (TEST_FILE below) with no `__tests__` folder in its path
//   spec-file       a `*.spec.*` file anywhere: tests are named `*.test.*`
//   root-tests      a root `tests/` folder (one finding, with its file count)
//
// A test file is a `*.test.*` / `*.spec.*` file (TypeScript, JavaScript, shell, JSON fixtures …), a Terraform test
// (`*.tftest.hcl`, `*.tftest.json`) or a pytest file (`*_test.py`, `test_*.py`). A folder named `tests` deeper in a unit
// (the Expo Router screen apps/academorix/mobile/src/app/tests/) is not a test folder; only its test files are read.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The allow-list: path prefixes the guard does not read, each with the reason it is allowed. Only code that is not
 * ours belongs here. Vendored hooks: none today; every hook under `.agents/hooks/` is ours and is checked.
 *
 * @type {ReadonlyArray<{ prefix: string, reason: string }>}
 */
export const TEST_LAYOUT_ALLOW = [
  {
    prefix: ".agents/skills/",
    reason:
      "vendored agent skills keep their upstream layout (today ui-ux-pro-max: scripts/tests/test_*.py)",
  },
];

/** A file named as a test: `<name>.test.<ext>` or `<name>.spec.<ext>`. */
const NAMED_TEST = /\.(?:test|spec)\.[A-Za-z0-9]+$/;
/** A `.spec` file of any extension. */
const SPEC_FILE = /\.spec\.[A-Za-z0-9]+$/;
/** A Terraform test file. */
const TERRAFORM_TEST = /\.tftest\.(?:hcl|json)$/;
/** A pytest file: `<name>_test.py` or `test_<name>.py`. */
const PYTEST_FILE = /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/;

const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);

/**
 * Whether a repo-relative path names a test file (see the header for what counts).
 *
 * @param {string} path a repo-relative path with forward slashes
 * @returns {boolean} true for a test file
 */
export function isTestFile(path) {
  const base = baseOf(path);
  return NAMED_TEST.test(base) || TERRAFORM_TEST.test(base) || PYTEST_FILE.test(base);
}

/**
 * The allow-list entry that covers a path, if any.
 *
 * @param {string} path a repo-relative path with forward slashes
 * @param {ReadonlyArray<{ prefix: string, reason: string }>} [allow] the allow-list (TEST_LAYOUT_ALLOW by default)
 * @returns {{ prefix: string, reason: string } | undefined} the entry, or undefined when the path is read
 */
export function allowedBy(path, allow = TEST_LAYOUT_ALLOW) {
  return allow.find((entry) => path.startsWith(entry.prefix));
}

/**
 * Every finding for a list of tracked paths.
 *
 * @param {readonly string[]} files repo-relative paths with forward slashes (`git ls-files`)
 * @param {{ allow?: ReadonlyArray<{ prefix: string, reason: string }> }} [options] another allow-list (the tests use it)
 * @returns {Array<{ rule: "outside-tests" | "spec-file" | "root-tests", path: string, message: string }>} the findings, sorted by path
 */
export function testLayoutFindings(files, { allow = TEST_LAYOUT_ALLOW } = {}) {
  /** @type {Array<{ rule: "outside-tests" | "spec-file" | "root-tests", path: string, message: string }>} */
  const out = [];
  let rootTests = 0;
  for (const path of files) {
    if (allowedBy(path, allow)) continue;
    if (path.startsWith("tests/")) rootTests += 1;
    if (SPEC_FILE.test(baseOf(path)))
      out.push({
        rule: "spec-file",
        path,
        message: "a .spec file: name the test <subject>.test.<ext>",
      });
    if (isTestFile(path) && !path.split("/").slice(0, -1).includes("__tests__"))
      out.push({
        rule: "outside-tests",
        path,
        message: "a test outside a __tests__/ folder: move it into __tests__/ beside its subject",
      });
  }
  if (rootTests > 0)
    out.push({
      rule: "root-tests",
      path: "tests/",
      message: `a root tests/ folder (${rootTests} file${rootTests === 1 ? "" : "s"}): tests sit in __tests__/ beside their subject`,
    });
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.rule.localeCompare(b.rule));
}

/**
 * The tracked files of a checkout.
 *
 * @param {string} root the checkout's top folder
 * @returns {string[]} repo-relative paths (`git ls-files`)
 */
export function trackedFiles(root) {
  const r = spawnSync("git", ["-C", root, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) throw new Error(`git ls-files failed in ${root}: ${String(r.stderr).trim()}`);
  return r.stdout.split("\0").filter(Boolean);
}

/**
 * Parse the command line; an unknown flag is an error, never a guess.
 *
 * @param {readonly string[]} argv the arguments after the script path
 * @returns {{ json: boolean, root: string | null }} the options
 */
export function parseArgs(argv) {
  const opts = { json: false, root: /** @type {string | null} */ (null) };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--root") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) throw new Error("--root needs a path");
      opts.root = v;
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

/**
 * The text report: one line per finding, then the allow-list and a total.
 *
 * @param {ReadonlyArray<{ rule: string, path: string, message: string }>} findings what testLayoutFindings returned
 * @returns {string} the report
 */
export function report(findings) {
  const lines = findings.map((f) => `${f.rule}  ${f.path}: ${f.message}`);
  for (const entry of TEST_LAYOUT_ALLOW) lines.push(`allowed  ${entry.prefix}: ${entry.reason}`);
  lines.push(
    findings.length === 0
      ? "test layout: ok (tests only in __tests__/, no .spec file, no root tests/)"
      : `test layout: ${findings.length} finding${findings.length === 1 ? "" : "s"}`,
  );
  return lines.join("\n");
}

/** Run the guard: exit 0 when clean, 1 on any finding, 2 on a bad argument. */
function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`test-layout: ${e instanceof Error ? e.message : String(e)}`);
    console.error("usage: test-layout.script.mjs [--json] [--root <dir>]");
    process.exit(2);
  }
  const root = opts.root
    ? resolve(opts.root)
    : resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const findings = testLayoutFindings(trackedFiles(root));
  // set the exit code and let the stream drain: process.exit() cuts a piped --json at 64 KB
  process.stdout.write(`${opts.json ? JSON.stringify(findings, null, 2) : report(findings)}\n`);
  process.exitCode = findings.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
