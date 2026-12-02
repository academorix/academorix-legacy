#!/usr/bin/env node
/*
 * dependency-scan — known vulnerabilities in every lockfile the repository tracks, through OSV-Scanner
 * (Legal v2.2 T15, ACA-2562; Stackra ADR 0174). Run by .github/workflows/security-scans.yml and by hand:
 *
 *   node packages/academorix/cli/src/core/scripts/check/dependency-scan.mjs                  # check osv-scanner.toml, then scan (pnpm academorix check dependency-scan)
 *   node packages/academorix/cli/src/core/scripts/check/dependency-scan.mjs --check-ignores  # only the rules of osv-scanner.toml
 *   node packages/academorix/cli/src/core/scripts/check/dependency-scan.mjs --print          # the osv-scanner command it would run, nothing else
 *
 * The lockfiles come from `git ls-files` (LOCKFILE_RULES below), so a new tracked lockfile is scanned without an
 * edit here. osv-scanner.toml may only ignore an advisory by its id, with a reason and an expiry at most
 * MAX_IGNORE_DAYS ahead; anything else in that file (a package-wide override, a missing reason, a lapsed or far
 * expiry) fails before the scan, so an ignore is always a dated, reasoned exception. A finding, a scanner error
 * or a scan that found no packages fails (exit 1): the scan fails closed.
 *
 * OSV_REPORT=<path> also writes the scanner's JSON report there (advisory ids, package names and versions; no
 * secret, no personal data). Needs osv-scanner on PATH (mise.toml pins it; CI installs the same version) and
 * network access to api.osv.dev. Reads no secret.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The ignore file the scan reads (its own contract header says what may go in it). */
export const IGNORE_FILE = "osv-scanner.toml";

/** The furthest an ignore may reach: a renewal only after rechecking the package that pulls the advisory in. */
export const MAX_IGNORE_DAYS = 90;

/**
 * Which tracked files are lockfiles, and the parser osv-scanner should read each with (`null`: it knows the file
 * by its name). Python requirement files carry a suffix (`requirements-cpu.txt`), so they name their parser.
 */
export const LOCKFILE_RULES = [
  { match: /(^|\/)pnpm-lock\.yaml$/, parseAs: null },
  { match: /(^|\/)package-lock\.json$/, parseAs: null },
  { match: /(^|\/)yarn\.lock$/, parseAs: null },
  { match: /(^|\/)Cargo\.lock$/, parseAs: null },
  { match: /(^|\/)go\.mod$/, parseAs: null },
  { match: /(^|\/)poetry\.lock$/, parseAs: null },
  { match: /(^|\/)uv\.lock$/, parseAs: null },
  { match: /(^|\/)Gemfile\.lock$/, parseAs: null },
  { match: /(^|\/)requirements[^/]*\.txt$/, parseAs: "requirements.txt" },
];

/** Paths never scanned: installed copies and test fixtures are not what ships. */
const SKIP = /(^|\/)(node_modules|__fixtures__|fixtures|testdata)\//;

/**
 * The lockfiles among `paths` (repository-relative, as `git ls-files` prints them), sorted.
 * @param {string[]} paths
 * @returns {{ path: string, parseAs: string | null }[]}
 */
export function lockfilesFrom(paths) {
  const out = [];
  for (const path of paths) {
    if (!path || SKIP.test(path)) continue;
    const rule = LOCKFILE_RULES.find((r) => r.match.test(path));
    if (rule) out.push({ path, parseAs: rule.parseAs });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * The osv-scanner arguments for a scan of `lockfiles` with the ignore file, JSON on stdout.
 *
 * `--no-resolve`: scan exactly the versions the files pin. Without it osv-scanner resolves the Python
 * requirement files' transitive dependencies through deps.dev, which on 30 Nov 2026 picked versions nothing
 * installs (httpx 0.7.4, pillow 9.5.0 under `torch==2.15.0`), failed on `torch==2.15.0+cpu`, and changed its
 * answer as new releases appeared: a scan must judge the lockfiles, not a guess. The JavaScript and Rust
 * lockfiles already list every transitive package, so they lose nothing.
 * @param {{ path: string, parseAs: string | null }[]} lockfiles
 * @returns {string[]}
 */
export function osvArgs(lockfiles) {
  if (lockfiles.length === 0) throw new Error("dependency-scan: no lockfile to scan");
  return [
    "scan",
    "source",
    `--config=${IGNORE_FILE}`,
    "--format=json",
    "--no-resolve",
    ...lockfiles.map((l) => `--lockfile=${l.parseAs ? `${l.parseAs}:${l.path}` : l.path}`),
  ];
}

/**
 * The rules of osv-scanner.toml. Only `[[IgnoredVulns]]` blocks, each with exactly `id`, `ignoreUntil` and
 * `reason`: the id an advisory id, the expiry a date after `today` and at most MAX_IGNORE_DAYS ahead, the reason
 * at least 20 characters (what pulls the package in and why it cannot be bumped yet). Returns the problems, one
 * line each; empty means the file is valid.
 * @param {string} text the file's content
 * @param {Date} today
 * @returns {string[]}
 */
export function checkIgnores(text, today) {
  const problems = [];
  const blocks = [];
  let current = null;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (line === "" || line.startsWith("#")) return;
    const table = /^\[\[\s*([A-Za-z]+)\s*\]\]$/.exec(line);
    if (table) {
      if (table[1] !== "IgnoredVulns") {
        problems.push(
          `line ${n}: [[${table[1]}]] is not allowed: ignore one advisory by its id ([[IgnoredVulns]]), never a whole package or ecosystem`,
        );
        current = null;
        return;
      }
      current = { line: n, keys: {} };
      blocks.push(current);
      return;
    }
    if (line.startsWith("[")) {
      problems.push(`line ${n}: ${line} is not allowed: only [[IgnoredVulns]] blocks`);
      current = null;
      return;
    }
    const kv = /^([A-Za-z]+)\s*=\s*(.+)$/.exec(line);
    if (!kv) {
      problems.push(`line ${n}: cannot read "${line}"`);
      return;
    }
    if (!current) {
      problems.push(`line ${n}: ${kv[1]} outside an [[IgnoredVulns]] block is not allowed`);
      return;
    }
    current.keys[kv[1]] = kv[2].trim();
  });

  const unquote = (v) => {
    const m = /^"(.*)"$/.exec(v) ?? /^'(.*)'$/.exec(v);
    return m ? m[1] : null;
  };
  const dayMs = 86_400_000;
  const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const seen = new Set();
  for (const b of blocks) {
    const at = `[[IgnoredVulns]] at line ${b.line}`;
    for (const key of Object.keys(b.keys))
      if (!["id", "ignoreUntil", "reason"].includes(key))
        problems.push(`${at}: key ${key} is not allowed (id, ignoreUntil, reason only)`);
    const id = b.keys.id === undefined ? null : unquote(b.keys.id);
    if (!id)
      problems.push(`${at}: id is missing (a quoted advisory id, e.g. "GHSA-xxxx-xxxx-xxxx")`);
    else if (!/^[A-Z][A-Z0-9]*-[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id))
      problems.push(`${at}: id "${id}" is not an advisory id`);
    else if (seen.has(id)) problems.push(`${at}: id "${id}" is ignored twice`);
    else seen.add(id);
    const until = b.keys.ignoreUntil;
    const date =
      until === undefined ? null : /^(\d{4})-(\d{2})-(\d{2})([T ][0-9:.Z+-]+)?$/.exec(until);
    if (!date)
      problems.push(`${at}: ignoreUntil is missing or not a TOML date (ignoreUntil = 2027-01-31)`);
    else {
      const when = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
      if (Number.isNaN(when)) problems.push(`${at}: ignoreUntil ${until} is not a date`);
      else if (when <= startOfToday)
        problems.push(
          `${at}: ignoreUntil ${until} has passed: fix the advisory, or recheck and renew`,
        );
      else if (when - startOfToday > MAX_IGNORE_DAYS * dayMs)
        problems.push(`${at}: ignoreUntil ${until} is more than ${MAX_IGNORE_DAYS} days ahead`);
    }
    const reason = b.keys.reason === undefined ? null : unquote(b.keys.reason);
    if (!reason || reason.trim().length < 20)
      problems.push(
        `${at}: reason is missing or too short (what pulls the package in, why it cannot be bumped yet)`,
      );
  }
  return problems;
}

/**
 * One line per vulnerable package in an osv-scanner JSON report: `path: ecosystem name@version: ids`.
 * @param {any} report
 * @returns {string[]}
 */
export function findingsFrom(report) {
  const lines = [];
  for (const result of report?.results ?? []) {
    for (const p of result?.packages ?? []) {
      const ids =
        (p?.groups?.length ? p.groups.map((g) => (g.ids ?? []).join(" / ")) : null) ??
        (p?.vulnerabilities ?? []).map((v) => v.id);
      if (!ids.length) continue;
      const pkg = p.package ?? {};
      lines.push(
        `${result.source?.path ?? "?"}: ${pkg.ecosystem ?? "?"} ${pkg.name ?? "?"}@${pkg.version ?? "?"}: ${ids.join(", ")}`,
      );
    }
  }
  return lines;
}

/**
 * The verdict of one scanner run. osv-scanner exits 0 (nothing found), 1 (vulnerabilities found), 128 (no
 * packages found) or another code (an error). Only a clean exit with a readable, empty report passes.
 * @param {number | null} status
 * @param {string} stdout
 * @returns {{ ok: boolean, lines: string[] }}
 */
export function verdict(status, stdout) {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    report = null;
  }
  if (status === 128)
    return { ok: false, lines: ["osv-scanner found no packages in the lockfiles"] };
  if (status !== 0 && status !== 1)
    return {
      ok: false,
      lines: [`osv-scanner failed (exit ${status}): the scan did not run, so it fails`],
    };
  if (!report) return { ok: false, lines: ["osv-scanner's report is not JSON: the scan fails"] };
  const findings = findingsFrom(report);
  if (status === 0 && findings.length === 0) return { ok: true, lines: [] };
  return {
    ok: false,
    lines: findings.length ? findings : ["osv-scanner reported vulnerabilities (exit 1)"],
  };
}

function main(argv) {
  const root = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "..",
    "..",
    "..",
    "..",
    "..",
  );
  const problems = checkIgnores(readFileSync(join(root, IGNORE_FILE), "utf8"), new Date());
  if (problems.length) {
    console.error(`dependency-scan: ${IGNORE_FILE} breaks its rules:`);
    for (const p of problems) console.error(`  ${p}`);
    return 1;
  }
  if (argv.includes("--check-ignores")) {
    console.log(`dependency-scan: ${IGNORE_FILE} is valid`);
    return 0;
  }
  const ls = spawnSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (ls.status !== 0) {
    console.error("dependency-scan: git ls-files failed");
    return 1;
  }
  const lockfiles = lockfilesFrom(ls.stdout.split("\0"));
  const args = osvArgs(lockfiles);
  if (argv.includes("--print")) {
    console.log(["osv-scanner", ...args].join(" "));
    return 0;
  }
  console.log(
    `dependency-scan: ${lockfiles.length} lockfiles: ${lockfiles.map((l) => l.path).join(", ")}`,
  );
  const run = spawnSync("osv-scanner", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (run.error) {
    console.error(
      `dependency-scan: osv-scanner did not start (${run.error.code ?? run.error.message}); install it with mise install`,
    );
    return 1;
  }
  if (process.env.OSV_REPORT) writeFileSync(process.env.OSV_REPORT, run.stdout ?? "");
  const v = verdict(run.status, run.stdout ?? "");
  if (v.ok) {
    console.log("dependency-scan: no known vulnerability in the scanned lockfiles");
    return 0;
  }
  console.error("dependency-scan: FAILED");
  for (const l of v.lines) console.error(`  ${l}`);
  console.error(
    `Fix by a version bump (pnpm up / an override), or add a dated [[IgnoredVulns]] entry to ${IGNORE_FILE} (apps/academorix/docs/src/internal/security/t15-controls.md, "Scans").`,
  );
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
