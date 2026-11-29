// Academorix file contract:
// Purpose: the command registry table: every `academorix <group> <name>` and the file that implements it.
// Boundary: one line per command; commands load lazily, so `help` never imports a command.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/** @type {import("../contracts/command.contract.mjs").RegistryEntry[]} */
export const commands = [
  {
    group: "meta",
    name: "list",
    summary: "print every registered command as JSON",
    load: () => import("./meta/list.command.mjs"),
  },
  {
    group: "structure",
    name: "check",
    summary: "report where tracked files drift from docs/standards/repo-layout.md",
    load: () => import("./structure/check.command.mjs"),
  },
];
