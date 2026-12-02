#!/usr/bin/env node
// One list of findings from every repository check (platform foundations, F9).
//
//   pnpm academorix check repo                  every check, text
//   pnpm academorix check repo --format json    the findings document (lib/findings.mjs)
//   pnpm academorix check repo --only a,b       some checks
//   pnpm academorix check repo --list           the check ids
//   pnpm academorix check repo --strict         exit 1 on any error-severity finding
//
// Report-only: without --strict the exit code is 1 only for a finding marked `blocking`, and no
// check here marks one. The build lane decides when a check blocks.
//
// A check is either a module that exports `run({ root })` and returns findings, or an existing
// script, run as it is: its text output and exit code do not change, and a failure becomes one
// finding per output line.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { finding, report } from "../../check/functions/findings.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

/** The registry. New checks are added here, in id order. */
export const CHECKS = [
  { id: "addon-manifest", module: "../../check/functions/addon-manifest.function.mjs" },
  { id: "agents-sync", module: "../../check/functions/agents-sync.function.mjs" },
  { id: "api-catalogue", module: "../../check/functions/api-catalogue.function.mjs" },
  { id: "api-compat", module: "../../check/functions/api-compat.function.mjs" },
  {
    id: "api-registry",
    command: ["node", "packages/academorix/cli/src/core/scripts/api/endpoint-registry.script.mjs"],
  },
  { id: "backend-closure", module: "../../check/functions/backend-closure.function.mjs" },
  { id: "casts", module: "../../check/functions/casts.function.mjs" },
  // ADR 0084 section 7 (ACA-2961): blocks a new finding only; the baseline is today's tree.
  {
    id: "contribution-boundaries",
    module: "../../check/functions/contribution-boundaries.function.mjs",
  },
  { id: "events-catalogue", module: "../../check/functions/events-catalogue.function.mjs" },
  {
    id: "events-versions",
    command: [
      "node",
      "packages/academorix/cli/src/core/scripts/event-catalogue/event-versions.script.mjs",
    ],
  },
  { id: "field-classes", module: "../../check/functions/field-classes.function.mjs" },
  { id: "flag-expiry", module: "../../check/functions/flag-expiry.function.mjs" },
  { id: "id-types", module: "../../check/functions/id-types.function.mjs" },
  // The i18n check against .generated/locale-coverage-baseline.json: a new error fails (train 22d).
  {
    id: "locale-coverage",
    command: ["node", "packages/figentra/i18n/scripts/check.mjs", "--ratchet"],
  },
  { id: "measures", module: "../../check/functions/measures.function.mjs" },
  { id: "module-gates", module: "../../check/functions/module-gates.function.mjs" },
  { id: "product-boundaries", module: "../../check/functions/product-boundaries.function.mjs" },
  {
    id: "queries-guard",
    command: ["node", "packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs"],
  },
  { id: "role-gates", module: "../../check/functions/role-gates.function.mjs" },
  {
    id: "structure",
    command: [
      "node",
      "packages/academorix/cli/src/core/scripts/structure/check-package-shape.script.mjs",
    ],
  },
  { id: "tidy", module: "../../check/functions/tidy.function.mjs" },
  { id: "write-permissions", module: "../../check/functions/write-permissions.function.mjs" },
];

/** Findings of an existing script: none when it exits 0, else one per output line (capped). */
export function findingsOfCommand(id, result, { cap = 50 } = {}) {
  if (result.error)
    return [
      finding({
        check: id,
        rule: "could-not-run",
        severity: "error",
        message: String(result.error.message),
      }),
    ];
  if (result.status === 0) return [];
  const lines = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const shown = lines.slice(0, cap).map((message) => {
    const m = /^([\w./@-]+\.[a-z]+):(\d+)/.exec(message);
    return finding({
      check: id,
      rule: "reported",
      severity: "error",
      path: m ? m[1] : null,
      line: m ? Number(m[2]) : null,
      message,
    });
  });
  if (!shown.length)
    shown.push(
      finding({
        check: id,
        rule: "reported",
        severity: "error",
        message: `exit code ${result.status}`,
      }),
    );
  if (lines.length > cap)
    shown.push(
      finding({
        check: id,
        rule: "truncated",
        severity: "info",
        message: `${lines.length - cap} more lines: run the check by itself to see them.`,
      }),
    );
  return shown;
}

/** Run the chosen checks and return every finding. A check that throws is itself a finding. */
export async function runChecks(checks, { repoRoot = root, spawn = spawnSync } = {}) {
  const all = [];
  for (const c of checks) {
    try {
      if (c.module) {
        const mod = await import(pathToFileURL(resolve(here, c.module)).href);
        all.push(...(await mod.run({ root: repoRoot })));
      } else {
        const [cmd, ...args] = c.command;
        all.push(...findingsOfCommand(c.id, spawn(cmd, args, { cwd: repoRoot, encoding: "utf8" })));
      }
    } catch (e) {
      all.push(
        finding({
          check: c.id,
          rule: "could-not-run",
          severity: "error",
          message: e instanceof Error ? e.message : String(e),
        }),
      );
    }
  }
  return all;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes("--list")) {
    for (const c of CHECKS) console.log(c.id);
    process.exit(0);
  }
  const i = argv.indexOf("--only");
  const only = i >= 0 ? new Set(argv[i + 1].split(",")) : null;
  const unknown = only ? [...only].filter((id) => !CHECKS.some((c) => c.id === id)) : [];
  if (unknown.length) {
    console.error(`repo-check: unknown check ${unknown.join(", ")}`);
    process.exit(2);
  }
  const chosen = CHECKS.filter((c) => !only || only.has(c.id));
  process.exit(report(await runChecks(chosen), { argv }));
}
