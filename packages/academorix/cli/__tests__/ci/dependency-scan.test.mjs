/*
 * dependency-scan.mjs and .github/workflows/security-scans.yml (Legal v2.2 T15, ACA-2562): which lockfiles are
 * scanned, the rules of osv-scanner.toml (an ignore is one advisory, reasoned and dated, at most 90 days), the
 * verdict of a scanner run (fails closed on an error, an unreadable report or no packages), and the workflow's
 * shape (the pinned scanner matches mise.toml and is checked against its release checksum; read-only; it runs on
 * lockfile pull requests, merges and nightly). Runs in verify through `pnpm ci:scripts:test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkIgnores,
  findingsFrom,
  lockfilesFrom,
  MAX_IGNORE_DAYS,
  osvArgs,
  verdict,
} from "../../src/core/scripts/check/dependency-scan.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const today = new Date("2026-11-30T09:00:00Z");

const block = (id, until, reason) =>
  `[[IgnoredVulns]]\nid = "${id}"\nignoreUntil = ${until}\nreason = "${reason}"\n`;
const REASON = "pulled in by expo's dev tools only; no fixed release yet";

test("lockfilesFrom: every tracked lockfile kind, requirement files named for their parser, fixtures skipped", () => {
  const got = lockfilesFrom([
    "pnpm-lock.yaml",
    "apps/academorix/console/src-tauri/Cargo.lock",
    "packages/academorix/cli/src/core/scripts/box/eas-cli/package-lock.json",
    "workers/vision/video-analysis/requirements-cpu.txt",
    "workers/vision/video-analysis/requirements.txt",
    "node_modules/x/package-lock.json",
    "tests/__fixtures__/pnpm-lock.yaml",
    "tools/scripts/fixtures/Cargo.lock",
    "package.json",
    "docs/requirements-notes.md",
    "",
  ]);
  assert.deepEqual(got, [
    { path: "apps/academorix/console/src-tauri/Cargo.lock", parseAs: null },
    {
      path: "packages/academorix/cli/src/core/scripts/box/eas-cli/package-lock.json",
      parseAs: null,
    },
    { path: "pnpm-lock.yaml", parseAs: null },
    { path: "workers/vision/video-analysis/requirements-cpu.txt", parseAs: "requirements.txt" },
    { path: "workers/vision/video-analysis/requirements.txt", parseAs: "requirements.txt" },
  ]);
});

test("osvArgs: scan source with the ignore file, JSON, pinned versions only, one --lockfile each; nothing to scan is an error", () => {
  assert.deepEqual(
    osvArgs([
      { path: "pnpm-lock.yaml", parseAs: null },
      { path: "w/requirements-ml.txt", parseAs: "requirements.txt" },
    ]),
    [
      "scan",
      "source",
      "--config=osv-scanner.toml",
      "--format=json",
      "--no-resolve",
      "--lockfile=pnpm-lock.yaml",
      "--lockfile=requirements.txt:w/requirements-ml.txt",
    ],
  );
  assert.throws(() => osvArgs([]), /no lockfile/);
});

test("checkIgnores: the committed osv-scanner.toml is valid", () => {
  assert.deepEqual(checkIgnores(readFileSync(join(root, "osv-scanner.toml"), "utf8"), today), []);
});

test("checkIgnores: a dated, reasoned ignore of one advisory passes", () => {
  assert.deepEqual(checkIgnores(block("GHSA-abcd-1234-wxyz", "2027-01-15", REASON), today), []);
  assert.deepEqual(
    checkIgnores(block("GO-2026-0001", "2026-12-01T00:00:00Z", REASON) + "# a comment\n", today),
    [],
  );
});

test("checkIgnores: a lapsed, far or missing expiry fails", () => {
  assert.match(checkIgnores(block("GHSA-a", "2026-11-30", REASON), today).join(), /has passed/);
  assert.match(checkIgnores(block("GHSA-a", "2025-01-01", REASON), today).join(), /has passed/);
  assert.match(
    checkIgnores(block("GHSA-a", "2027-03-30", REASON), today).join(),
    new RegExp(`more than ${MAX_IGNORE_DAYS} days`),
  );
  assert.equal(checkIgnores(block("GHSA-a", "2027-02-28", REASON), today).length, 0); // day 90
  assert.match(
    checkIgnores(`[[IgnoredVulns]]\nid = "GHSA-a"\nreason = "${REASON}"\n`, today).join(),
    /ignoreUntil is missing/,
  );
  assert.match(
    checkIgnores(
      `[[IgnoredVulns]]\nid = "GHSA-a"\nignoreUntil = "soon"\nreason = "${REASON}"\n`,
      today,
    ).join(),
    /not a TOML date/,
  );
});

test("checkIgnores: no reason, a short one, a bad or repeated id fails", () => {
  assert.match(
    checkIgnores(`[[IgnoredVulns]]\nid = "GHSA-a"\nignoreUntil = 2027-01-01\n`, today).join(),
    /reason is missing/,
  );
  assert.match(checkIgnores(block("GHSA-a", "2027-01-01", "later"), today).join(), /too short/);
  assert.match(
    checkIgnores(block("lodash", "2027-01-01", REASON), today).join(),
    /not an advisory id/,
  );
  assert.match(
    checkIgnores(
      block("GHSA-a", "2027-01-01", REASON) + block("GHSA-a", "2027-01-02", REASON),
      today,
    ).join(),
    /ignored twice/,
  );
});

test("checkIgnores: a package-wide override, another table, a stray or extra key fails", () => {
  assert.match(
    checkIgnores(
      `[[PackageOverrides]]\nname = "lodash"\necosystem = "npm"\nignore = true\n`,
      today,
    ).join(),
    /\[\[PackageOverrides\]\] is not allowed/,
  );
  assert.match(checkIgnores(`[Settings]\n`, today).join(), /only \[\[IgnoredVulns\]\] blocks/);
  assert.match(
    checkIgnores(`GoVersionOverride = "1.22"\n`, today).join(),
    /outside an \[\[IgnoredVulns\]\]/,
  );
  assert.match(
    checkIgnores(
      block("GHSA-a", "2027-01-01", REASON) + `effectiveUntil = 2027-01-01\n`,
      today,
    ).join(),
    /key effectiveUntil is not allowed/,
  );
});

const REPORT = {
  results: [
    {
      source: { path: "/repo/pnpm-lock.yaml", type: "lockfile" },
      packages: [
        {
          package: { name: "left-pad", version: "1.0.0", ecosystem: "npm" },
          vulnerabilities: [{ id: "GHSA-1111" }, { id: "CVE-2026-1" }],
          groups: [{ ids: ["GHSA-1111", "CVE-2026-1"] }],
        },
        {
          package: { name: "evil", version: "9.9.9", ecosystem: "npm" },
          vulnerabilities: [{ id: "MAL-2026-7" }],
        },
      ],
    },
  ],
};

test("findingsFrom: one line per vulnerable package with its advisory ids", () => {
  assert.deepEqual(findingsFrom(REPORT), [
    "/repo/pnpm-lock.yaml: npm left-pad@1.0.0: GHSA-1111 / CVE-2026-1",
    "/repo/pnpm-lock.yaml: npm evil@9.9.9: MAL-2026-7",
  ]);
  assert.deepEqual(findingsFrom({ results: [] }), []);
  assert.deepEqual(findingsFrom(null), []);
});

test("verdict: passes only a clean exit with a readable empty report; fails closed otherwise", () => {
  assert.deepEqual(verdict(0, JSON.stringify({ results: [] })), { ok: true, lines: [] });
  assert.equal(verdict(1, JSON.stringify(REPORT)).ok, false);
  assert.equal(verdict(1, JSON.stringify(REPORT)).lines.length, 2);
  assert.equal(verdict(0, JSON.stringify(REPORT)).ok, false); // findings with exit 0 still fail
  assert.equal(verdict(1, JSON.stringify({ results: [] })).ok, false);
  assert.match(verdict(128, "").lines[0], /no packages/);
  assert.match(verdict(127, "").lines[0], /exit 127/);
  assert.match(verdict(null, "").lines[0], /exit null/);
  assert.match(verdict(0, "not json").lines[0], /not JSON/);
});

test("security-scans.yml: read-only, each tool = mise.toml's pin and checksum-checked, osv + actionlint block, zizmor reports", () => {
  const wf = readFileSync(join(root, ".github/workflows/security-scans.yml"), "utf8");
  const mise = readFileSync(join(root, "mise.toml"), "utf8");
  for (const [tool, env] of [
    ["aqua:google/osv-scanner", "OSV_SCANNER"],
    ["aqua:rhysd/actionlint", "ACTIONLINT"],
    ["aqua:zizmorcore/zizmor", "ZIZMOR"],
  ]) {
    const pinned = new RegExp(`"${tool.replace(/[/.]/g, "\\$&")}" = "([^"]+)"`).exec(mise)?.[1];
    assert.ok(pinned, `mise.toml pins ${tool}`);
    assert.match(wf, new RegExp(`${env}_VERSION: ${pinned.replace(/\./g, "\\.")}\\n`), tool);
    assert.match(wf, new RegExp(`${env}_SHA256_AMD64: [0-9a-f]{64}\\n`), tool);
    assert.match(wf, new RegExp(`${env}_SHA256_ARM64: [0-9a-f]{64}\\n`), tool);
  }
  assert.equal(wf.match(/sha256sum --check --strict/g)?.length, 3);
  assert.match(wf, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(wf, /contents: write|id-token: write|secrets\./);
  assert.equal(wf.match(/persist-credentials: false/g)?.length, 2);
  // every action pinned to a commit, so this file adds nothing to zizmor's unpinned-uses findings
  for (const uses of wf.match(/uses: \S+/g) ?? []) assert.match(uses, /@[0-9a-f]{40}$/, uses);
  // osv-scanner and actionlint fail the job; zizmor never does (report only until its findings are fixed)
  assert.match(
    wf,
    /run: node packages\/academorix\/cli\/src\/core\/scripts\/check\/dependency-scan\.mjs\n/,
  );
  assert.match(wf, /run: actionlint -no-color\n/);
  const zizmor = wf.slice(wf.indexOf("- name: zizmor (report only"));
  assert.match(zizmor, /zizmor --offline/);
  assert.match(zizmor, /exit 0\n$/);
  assert.doesNotMatch(
    wf.slice(0, wf.indexOf("- name: zizmor (report only")),
    /continue-on-error|\|\| true/,
  );
  // CI trim t5 (FIG-88, runbooks/ci.md §0): nightly and by hand, on our self-hosted runners only; no pull request and
  // no push (the box gate checks run both scans on every change: box-gate-checks.sh, step security).
  for (const event of ["schedule:", "workflow_dispatch:"])
    assert.ok(wf.includes(`\n  ${event}`), event);
  for (const event of ["pull_request:", "push:"]) assert.ok(!wf.includes(`\n  ${event}`), event);
  assert.equal(
    wf.split("runs-on: ${{ vars.CI_TEST_RUNNER || vars.CI_RUNNER }}").length,
    3,
    "both jobs on our runners",
  );
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  // ACA-2999: a command, not a root script
  assert.equal(pkg.scripts["deps:scan"], undefined);
  assert.match(
    readFileSync(
      join(root, "packages/academorix/cli/src/core/commands/check/dependency-scan.command.mjs"),
      "utf8",
    ),
    /check\/dependency-scan\.mjs/,
  );
});
