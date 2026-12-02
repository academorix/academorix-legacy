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
    group: "gen",
    name: "edge",
    summary:
      "generate .generated/edge/ (host table, routes, bindings, attach plan) from the units' runway.yaml edge: blocks; --check fails on drift or a hand edit (ADR 0084 section 9)",
    load: () => import("./gen/edge.command.mjs"),
  },
  {
    group: "gen",
    name: "monitoring",
    summary:
      "generate .generated/monitoring/ (Better Stack monitors and heartbeats, Sentry projects, opt-outs) from the units' runway.yaml monitoring: blocks; --check fails on drift or a hand edit (ADR 0084 section 12)",
    load: () => import("./gen/monitoring.command.mjs"),
  },
  {
    group: "monitoring",
    name: "apply",
    summary:
      "make Better Stack match the committed monitoring plan for one environment (--env; dry run unless --yes; production also needs --owner-approved); never deletes; never run by CI (ADR 0084 section 12.3)",
    load: () => import("./monitoring/apply.command.mjs"),
  },
  {
    group: "monitoring",
    name: "reconcile",
    summary:
      "compare the committed monitoring plan with Better Stack and Sentry, read-only (GET only; --env, --json, --fail-on-drift); tokens from the environment, never printed (ADR 0084 section 12.3)",
    load: () => import("./monitoring/reconcile.command.mjs"),
  },
  {
    group: "check",
    name: "migration-order",
    summary:
      "fail when a change adds a migration numbered at or below its base's highest, per database (ACA-2851)",
    load: () => import("./check/migration-order.command.mjs"),
  },
  {
    group: "check",
    name: "migration-sweep",
    summary:
      "report migration number clashes across a base and the branches or trains on their way (ACA-2851)",
    load: () => import("./check/migration-sweep.command.mjs"),
  },
  {
    group: "check",
    name: "migration-guard",
    summary:
      "deploy-time guard: refuse a release whose unapplied migrations sit below what the environment applied (ACA-2851)",
    load: () => import("./check/migration-guard.command.mjs"),
  },
  {
    group: "check",
    name: "dependency-scan",
    summary:
      "scan every tracked lockfile for known vulnerabilities through OSV-Scanner (--check-ignores, --print)",
    load: () => import("./check/dependency-scan.command.mjs"),
  },
  {
    group: "check",
    name: "public-help-eval",
    summary:
      "fail with the one eval command when the public help corpus moved too far from what the last retrieval eval measured (ACA-2994)",
    load: () => import("./check/public-help-eval.command.mjs"),
  },
  {
    group: "check",
    name: "url-credentials",
    summary: "fail on a credential carried in a URL, outside the reviewed allow-list",
    load: () => import("./check/url-credentials.command.mjs"),
  },
  {
    group: "check",
    name: "sensitive-credentials",
    summary: "fail on a sensitive credential field outside the reviewed allow-list",
    load: () => import("./check/sensitive-credentials.command.mjs"),
  },
  {
    group: "check",
    name: "peripherals-imports",
    summary: "fail on an import that crosses the peripherals boundary",
    load: () => import("./check/peripherals-imports.command.mjs"),
  },
  {
    group: "check",
    name: "locale-baseline",
    summary:
      "locale coverage only goes down: the i18n check in ratchet mode (--write lowers the baseline, never adds an error)",
    load: () => import("./check/locale-baseline.command.mjs"),
  },
  {
    group: "check",
    name: "docs-lint",
    summary: "the Help Centre style check against its baseline (--all, --write-baseline)",
    load: () => import("./check/docs-lint.command.mjs"),
  },
  {
    group: "check",
    name: "docs-check",
    summary:
      "the Help Centre drift report: pages whose text the code no longer backs (--strict fails on a broken finding)",
    load: () => import("./check/docs-check.command.mjs"),
  },
  {
    group: "test",
    name: "recorder",
    summary:
      "run the venue recorder's node --test suite and its tsc (workers/venue-recorder, ACA-2832)",
    load: () => import("./test/recorder.command.mjs"),
  },
  {
    group: "test",
    name: "ai-red-team",
    summary:
      "run the pure AI red-team evals: threat register, safety-line denylist, corpus, chat agent cases (ACA-2754)",
    load: () => import("./test/ai-red-team.command.mjs"),
  },
  {
    group: "gen",
    name: "api",
    summary:
      "the API pipeline: client, contract, hooks + Refine, each drifted stage named (--check)",
    load: () => import("./gen/api.command.mjs"),
  },
  {
    group: "gen",
    name: "mcp-manifest",
    summary:
      "the MCP manifest from the API catalogue, no row the AI safety lines refuse (--check, ACA-2719)",
    load: () => import("./gen/mcp-manifest.command.mjs"),
  },
  {
    group: "gen",
    name: "ai-tool-table",
    summary:
      "the generated AI tool table from the manifest, every entry passing the safety lines (--check, ACA-2721)",
    load: () => import("./gen/ai-tool-table.command.mjs"),
  },
  {
    group: "gen",
    name: "openapi",
    summary:
      "the public OpenAPI 3.1 document from the public-marked actions, no internal, operator or sensitive row (--check, ACA-2743)",
    load: () => import("./gen/openapi.command.mjs"),
  },
  {
    group: "gen",
    name: "cron-dispatch",
    summary:
      "the cron gateway's dispatch table from every CronJob in services/ (--check: a cron missing or extra, ACA-3137)",
    load: () => import("./gen/cron-dispatch.command.mjs"),
  },
  {
    group: "db",
    name: "seed",
    summary:
      "seed an environment: local (snapshot restore in seconds, else a full load) or staging-gcp / staging-aws (the /ops endpoints); --fresh wipes first; production is refused (ACA-2849)",
    load: () => import("./db/seed.command.mjs"),
  },
  {
    group: "deploy",
    name: "breach-clock",
    summary: "print the breach procedure deadlines for one aware time (--aware <ISO>, ACA-2559)",
    load: () => import("./deploy/breach-clock.command.mjs"),
  },
  {
    group: "deploy",
    name: "stripe-test-set",
    summary: "run the Stripe test-mode transaction set and write its record (ACA-2560)",
    load: () => import("./deploy/stripe-test-set.command.mjs"),
  },
  {
    group: "mobile",
    name: "store-disclosures",
    summary: "fail when the App Store and Play answers no longer match the build (ACA-2563)",
    load: () => import("./mobile/store-disclosures.command.mjs"),
  },
  {
    group: "check",
    name: "root-scripts",
    summary:
      "fail on a root package.json script that is not a standard entry point (repo tasks are CLI commands)",
    load: () => import("./check/root-scripts.command.mjs"),
  },
  {
    group: "check",
    name: "package-exports",
    summary:
      "fail when a package.json exports target is missing (source file) or built by no tsdown entry (dist target), ACA-2958",
    load: () => import("./check/package-exports.command.mjs"),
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
    name: "contribution-boundaries",
    summary:
      "fail on a new central-list entry, module-internal import, duplicate id or undeclared catalogue (ADR 0084)",
    load: () => import("./check/contribution-boundaries.command.mjs"),
  },
  {
    group: "gen",
    name: "contributions",
    summary: "generate the module contribution registries (ADR 0084); --check fails on drift",
    load: () => import("./gen/contributions.command.mjs"),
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
    group: "check",
    name: "frozen-records",
    summary:
      "fail on a byte change to an applied migration or a published legal record (pinned in .generated/frozen-records.sha256)",
    load: () => import("./check/frozen-records.command.mjs"),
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
