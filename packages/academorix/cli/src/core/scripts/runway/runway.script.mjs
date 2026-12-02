#!/usr/bin/env node
// runway: the one tool CI calls, in SHADOW mode (it reports; it deploys nothing).
//
//   node packages/academorix/cli/bin/academorix.mjs runway <command> [options]
//
//   validate        root and unit files against their schemas, unique unit keys, every deployable folder owned
//   check           every rule: schema, ownership, legacy facts against workflows and scripts, account, region
//                   and data class, needs, image pins, secrets (names), managed services
//   plan            the units a change reaches and what would deploy (--base --head [--ref --event --env --format])
//   shadow          the plan against what the real workflows do for the same change (differences to look at)
//   secrets-check   secret NAMES declared against names used in code (offline) or present in Infisical
//                   (--online, names only; values are never read or printed)
//   matrix          the units of ONE workflow a change (or a manual run) reaches, as a job matrix for a thin
//                   workflow (--workflow <file> --event ... [--env --target --base --head --github-output])
//   explain         the exact commands a unit's driver would run for an environment; it never runs them
//
// Each command is a script that also runs on its own; this file only picks it. Exit code is the command's.
// Design: cbc6fc6270:docs/plans/runway-standard-design-2026-11-17.md. Why this folder exists: packages/academorix/cli/src/core/scripts/runway/README.md.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
);

const COMMANDS = {
  validate: [
    "packages/academorix/cli/src/core/scripts/check/check-runway.script.mjs",
    "--rules",
    "R1,R2,R3",
  ],
  check: ["packages/academorix/cli/src/core/scripts/check/check-runway.script.mjs"],
  plan: ["packages/academorix/cli/src/core/scripts/ci/deploy-plan.script.mjs"],
  shadow: ["packages/academorix/cli/src/core/runway/src/functions/shadow.function.mjs"],
  "secrets-check": ["packages/academorix/cli/src/core/runway/src/functions/secrets.function.mjs"],
  matrix: ["packages/academorix/cli/src/core/runway/src/functions/matrix.function.mjs"],
  explain: ["packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs"],
};

const [command, ...rest] = process.argv.slice(2);
if (!command || command === "--help" || command === "-h" || !COMMANDS[command]) {
  const names = Object.keys(COMMANDS).join(", ");
  process.stderr.write(`usage: runway <${names}> [options]\n`);
  process.exit(command && command !== "--help" && command !== "-h" ? 2 : 0);
}

const [script, ...fixed] = COMMANDS[command];
const r = spawnSync(process.execPath, [join(repo, script), ...fixed, ...rest], {
  stdio: "inherit",
  cwd: process.cwd(),
});
process.exit(r.status ?? 1);
