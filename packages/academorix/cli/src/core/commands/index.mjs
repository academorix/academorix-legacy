// Academorix file contract:
// Purpose: the command registry table: every `academorix <group> <name>` and the file that implements it.
// Boundary: one line per command; commands load lazily, so `help` never imports a command.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

import { toolCommands } from "./tools.registry.mjs";

/** @type {import("../../contracts/command.contract.mjs").RegistryEntry[]} */
export const commands = [
  ...toolCommands,
  {
    group: "agents",
    name: "check",
    summary: "fail when .claude differs from what .agents generates",
    load: () => import("./agents/check.command.mjs"),
  },
  {
    group: "agents",
    name: "list",
    summary: "list every generated .claude file with its state and source",
    load: () => import("./agents/list.command.mjs"),
  },
  {
    group: "agents",
    name: "sync",
    summary: "generate .claude (agents, skills, settings, launch) from .agents",
    load: () => import("./agents/sync.command.mjs"),
  },
  {
    group: "meta",
    name: "list",
    summary: "print every registered command as JSON",
    load: () => import("./meta/list.command.mjs"),
  },
  {
    group: "structure",
    name: "tools",
    summary: "plan and apply the move of tools/ into the CLI (root scripts become commands)",
    load: () => import("./structure/tools.command.mjs"),
  },
  {
    group: "structure",
    name: "packages",
    summary:
      "plan and apply the packages layout (src grouped by concern, tests beside their subject, test kits in testing/)",
    load: () => import("./structure/packages.command.mjs"),
  },
  {
    group: "structure",
    name: "packages-products",
    summary:
      "plan and apply the packages products pass (product folders, src/{config,contracts,core,testing}, kind suffixes, loose tests, unit files)",
    load: () => import("./structure/packages-products.command.mjs"),
  },
  {
    group: "structure",
    name: "check",
    summary: "report where tracked files drift from docs/standards/repo-layout.md",
    load: () => import("./structure/check.command.mjs"),
  },
];
