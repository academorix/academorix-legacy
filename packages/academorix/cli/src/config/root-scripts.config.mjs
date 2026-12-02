// Academorix file contract:
// Purpose: the root package.json scripts that may exist: the standard entry points, and the few aliases that a gate file still calls by name.
// Boundary: data only, read by `academorix check root-scripts` (ACA-2999); every other repository task is a command, `academorix <group> <command>`.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/** The standard entry points: turbo fan-outs and the CLI itself. Nothing else belongs in the root package.json. */
export const allowedRootScripts = [
  "academorix",
  "build",
  "dev",
  "format",
  "lint",
  "prepare",
  "test",
  "typecheck",
  "verify",
];

/**
 * Aliases that stay only because a gate file (`.github/**`, `lefthook.yml`, the box gate scripts) still calls them by name,
 * and gate files change only with the owner's yes. Each runs its command and nothing else. The check fails when the alias is
 * no longer called by any of its `calledBy` files (delete it then), so this list only shrinks.
 *
 * To retire one: change the gate line to the command in `command`, delete the alias from package.json and its row here.
 */
export const pendingRootScripts = {
  "recorder:test": { command: "test recorder", calledBy: [".github/workflows/ci.yml"] },
  "peripherals:imports:check": {
    command: "check peripherals-imports",
    calledBy: [".github/workflows/ci.yml"],
  },
  "migrations:order": { command: "check migration-order", calledBy: [".github/workflows/ci.yml"] },
  "ai:red-team": { command: "test ai-red-team", calledBy: [".github/workflows/ci.yml"] },
  "gen:check": {
    command: "gen api --check",
    calledBy: ["packages/academorix/cli/src/core/scripts/ci/full-checks.sh"],
  },
  "api:mcp-manifest:check": {
    command: "gen mcp-manifest --check",
    calledBy: ["packages/academorix/cli/src/core/scripts/ci/full-checks.sh"],
  },
  "ai:tool-table:check": {
    command: "gen ai-tool-table --check",
    calledBy: ["packages/academorix/cli/src/core/scripts/ci/full-checks.sh"],
  },
  "product:map:check": {
    command: "structure product-map --check",
    calledBy: ["packages/academorix/cli/src/core/scripts/ci/full-checks.sh"],
  },
};
