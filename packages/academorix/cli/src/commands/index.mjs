// Academorix file contract:
// Purpose: the command registry table: every `academorix <group> <name>` and the file that implements it.
// Boundary: one line per command; commands load lazily, so `help` never imports a command.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

import { toolCommands } from "./tools.registry.mjs";

/** @type {import("../contracts/command.contract.mjs").RegistryEntry[]} */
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
    name: "services",
    summary:
      "plan and apply the services layout: src/infra, src/database, src/modules/<module>/<kind>, src/__tests__",
    load: () => import("./structure/services.command.mjs"),
  },
  {
    group: "check",
    name: "product-boundaries",
    summary:
      "fail on a new cross-product import; the existing ones are the baseline in .generated/",
    load: () => import("./check/product-boundaries.command.mjs"),
  },
  {
    group: "structure",
    name: "services-products",
    summary:
      "plan and apply the services products pass: services/<product>/<service>, the kind suffix, tests in __tests__/",
    load: () => import("./structure/services-products.command.mjs"),
  },
  {
    group: "structure",
    name: "check",
    summary: "report where tracked files drift from docs/standards/repo-layout.md",
    load: () => import("./structure/check.command.mjs"),
  },
];
