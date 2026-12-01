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
    name: "apps",
    summary:
      "plan and apply the move of every app to the 19 Nov layout (src/<kind>/, tests in __tests__)",
    load: () => import("./structure/apps.command.mjs"),
  },
  {
    group: "structure",
    name: "apps-replay",
    summary:
      "replay `structure apps --apply` on a scratch clone of the base commit and prove it equals the committed tree",
    load: () => import("./structure/apps-replay.command.mjs"),
  },
  {
    group: "structure",
    name: "replay",
    summary:
      "apply a structure replay's record (area, step), or carry a development range onto a restructured tree (--onto)",
    load: () => import("./structure/replay.command.mjs"),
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
    group: "check",
    name: "test-layout",
    summary: "fail on a test outside __tests__/, any .spec file or a root tests/ folder",
    load: () => import("./check/test-layout.command.mjs"),
  },
  {
    group: "check",
    name: "encore-reexports",
    summary: "fail on a re-export of an Encore resource; import it from the file that declares it",
    load: () => import("./check/encore-reexports.command.mjs"),
  },
  {
    group: "check",
    name: "service-data-imports",
    summary: "fail when a service imports another service's database code or audit publisher",
    load: () => import("./check/service-data-imports.command.mjs"),
  },
  {
    group: "structure",
    name: "stale",
    summary:
      "list (or with --write rewrite) every live reference to a path a move has taken away; frozen texts stay as written",
    load: () => import("./structure/stale.command.mjs"),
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
    name: "docs",
    summary:
      "plan and apply the move of docs/ into apps/academorix/docs/src/internal (ADRs included; plans and history deleted)",
    load: () => import("./structure/docs.command.mjs"),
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
    summary:
      "report where tracked files drift from apps/academorix/docs/src/internal/standards/repo-layout.md",
    load: () => import("./structure/check.command.mjs"),
  },
];
