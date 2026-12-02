// Academorix file contract:
// Purpose: the reviewed map for `academorix structure tools`: which command every root package.json script becomes, and which group each tool file belongs to.
// Boundary: data only. A script not listed here is reported as undecided by the plan; the plan never guesses.
// Runtime: node
// Governing contract: .generated/structure/tools.json (the plan the owner reviews)

/**
 * Root script -> what it becomes.
 *   "keep"                   stays a root script as it is
 *   "keep: <new body>"       stays, with a new body
 *   "<group> <name> [args]"  becomes `academorix <group> <name> [args]`; the old body is the command's implementation
 *   "test <group>"           a tool test run: replaced by the CLI package's own `test` (node --test over __tests__), narrowed by group
 *   "drop: <reason>"         removed
 */
export const rootScripts = {
  // the standard entry points that stay
  academorix: "keep",
  dev: "keep",
  build: "keep",
  typecheck: "keep",
  test: "keep",
  lint: "keep",
  format: "keep",
  verify: "keep: pnpm academorix verify",
  prepare: "keep: node packages/academorix/cli/bin/academorix.mjs hooks install || true",
  // verify family
  "verify:fast": "verify --fast",
  "verify:affected": "verify --affected",
  check: "verify --static",
  "format:check": "check format",
  boundaries: "check boundaries",
  // gates (read only)
  "catalog:check": "check catalog",
  "tailwind-variants:check": "check tailwind-variants",
  "migrations:check": "check migrations",
  "repo:migration-safety": "check migration-safety",
  "lint:budget": "check lint-budget",
  "illustrations:check": "check illustrations",
  "glass:check": "check glass",
  "links:check": "check links",
  "secrets:folders:check": "check infisical-folders",
  "ai-deps:check": "check ai-deps",
  "check:shared-logic": "check shared-logic",
  "check:pressables": "check pressables",
  "queries:check": "check queries",
  "flags:expiry": "check flags",
  "modules:gates:check": "check module-gates",
  "i18n:check": "check i18n",
  "backend:rss": "check backend-rss",
  "budget:console": "check console-budget",
  "casts:baseline": "check casts",
  "debts:report": "check debts",
  "repo:check": "check repo",
  "units:check": "check units",
  "layout:check": "structure check",
  "structure:check": "check package-shape",
  "api:role-gates:check": "api role-gates",
  "api:registry:check": "api registry",
  "events:check": "events versions",
  "catalog:fix": "check catalog --fix",
  // generators (each pair `x` / `x:check` is one command with --check)
  "gen:client": "gen client",
  "gen:client:check": "gen client --check",
  "gen:contract": "gen contract",
  "gen:contract:check": "gen contract --check",
  "gen:hooks": "gen hooks",
  "gen:hooks:check": "gen hooks --check",
  "settings:gen": "gen settings",
  "settings:gen:check": "gen settings --check",
  "gen:service": "gen service",
  "gen:service:check": "gen service --check",
  "tours:seed:gen": "gen tours-seed",
  "tours:seed:gen:check": "gen tours-seed --check",
  "legal:gen": "gen legal",
  "legal:check": "gen legal --check",
  "guides:gen": "gen guides",
  "guides:check": "gen guides --check",
  "addons:facts": "gen addon-facts",
  "addons:facts:check": "gen addon-facts --check",
  "residency:list": "gen residency-list",
  "residency:list:check": "gen residency-list --check",
  "ids:types": "gen id-types",
  "ids:types:check": "gen id-types --check",
  measures: "gen measures",
  "measures:check": "gen measures --check",
  "privacy:field-classes": "gen field-classes",
  "privacy:field-classes:check": "gen field-classes --check",
  "casts:baseline:write": "gen casts-baseline",
  "regen:landing": "gen landing",
  "regen:after-merge": "merge regen",
  "merge:drivers": "merge drivers",
  // api and events
  "api:catalogue": "api catalogue",
  "api:catalogue:check": "api catalogue --check",
  "api:inventory": "api inventory",
  "api:compat": "api compat",
  "api:coverage": "api coverage",
  "api:e2e": "api e2e",
  "events:catalogue": "events catalogue",
  "events:catalogue:check": "events catalogue --check",
  // units and structure tooling
  "units:inventory": "units inventory",
  "units:move": "units move",
  "units:propose-map": "units propose-map",
  "units:maps": "units maps",
  "units:wave": "units wave",
  "units:split": "units split",
  "units:headers": "units headers",
  "units:readmes": "units readmes",
  "units:tsdoc": "units tsdoc",
  "structure:inventory": "structure inventory",
  tidy: "structure tidy",
  "new:package": "new package",
  "codemod:to-declaration": "codemod to-declaration",
  // ci, release, hooks, mobile, e2e, bots
  "ci:local": "ci local",
  changeset: "release changeset",
  "version-packages": "release version",
  "hooks:install": "hooks install",
  "hooks:check": "hooks check",
  mobile: "mobile dev",
  "mobile:build": "mobile build",
  "mobile:submit": "mobile submit",
  "mobile:release": "mobile release",
  e2e: "e2e all",
  "e2e:console": "e2e console",
  "e2e:landing": "e2e landing",
  "e2e:mobile": "e2e mobile",
  "bots:linear-bridge": "bots linear-bridge",
  // tool tests: they move into __tests__ and run with the CLI package's own `test`
  "bots:linear-bridge:test": "test bots",
  "ci:scripts:test": "test ci",
  "api:inventory:test": "test api",
  "merge:tools:test": "test merge",
  "addons:check:test": "test gen",
  "addons:facts:test": "test gen",
  "residency:list:test": "test gen",
  "api:catalogue:test": "test api",
  "api:compat:test": "test api",
  "codemod:to-declaration:test": "test codemod",
  "flags:expiry:test": "test check",
  "ids:types:test": "test gen",
  "measures:test": "test gen",
  "units:check:test": "test units",
  "units:move:test": "test units",
  "units:wave:test": "test units",
  "units:maps:test": "test units",
  "databases:test": "test check",
  "privacy:field-classes:test": "test gen",
  "repo:check:test": "test check",
  "layout:check:test": "test structure",
  "api:registry:test": "test api",
  "structure:test": "test structure",
  "casts:baseline:test": "test check",
  "events:catalogue:test": "test events",
  "events:test": "test events",
  "queries:test": "test check",
  "guides:test": "test gen",
  "ai-deps:test": "test check",
  "hooks:test": "test hooks",
  "tidy:test": "test structure",
  "regen:landing:test": "test gen",
  "check:pressables:test": "test check",
  "check:shared-logic:test": "test check",
  // development's later root scripts (ACA-2999): each is a command now; only the standard entry points stay root scripts
  "recorder:test": "test recorder",
  "migrations:order": "check migration-order",
  "migrations:sweep": "check migration-sweep",
  "migrations:guard": "check migration-guard",
  gen: "gen api",
  "gen:check": "gen api --check",
  "ai:red-team": "test ai-red-team",
  "api:mcp-manifest": "gen mcp-manifest",
  "api:mcp-manifest:check": "gen mcp-manifest --check",
  "api:mcp-manifest:test": "test gen",
  "api:openapi": "gen openapi",
  "api:openapi:check": "gen openapi --check",
  "api:openapi:test": "test gen",
  "ai:tool-table": "gen ai-tool-table",
  "ai:tool-table:check": "gen ai-tool-table --check",
  "ai:tool-table:test": "test gen",
  "crons:dispatch": "gen cron-dispatch",
  "crons:dispatch:check": "gen cron-dispatch --check",
  "crons:dispatch:test": "test gen",
  "breach:clock": "deploy breach-clock",
  "breach:clock:test": "test gen",
  "stripe:test-set": "deploy stripe-test-set",
  "stripe:test-set:test": "test gen",
  "store:disclosures": "mobile store-disclosures",
  "store:disclosures:test": "test gen",
  "deps:scan": "check dependency-scan",
  "peripherals:imports:check": "check peripherals-imports",
  "peripherals:imports:test": "test gen",
  "product:map": "structure product-map",
  "product:map:check": "structure product-map --check",
  "locales:baseline": "check locale-baseline",
  "locales:baseline:write": "check locale-baseline --write",
  "locales:baseline:test": "test gen",
  "docs:lint": "check docs-lint",
  "docs:check": "check docs-check",
  "url-credentials:check": "check url-credentials",
  "sensitive-credentials:check": "check sensitive-credentials",
  // already moved
  "agents:sync": "agents sync",
  "agents:check": "agents check",
};

/**
 * File groups, first match wins. `from` is a regex on the repo path. A tool file that matches no rule is `undecided`.
 * The command group is also the folder under src/core/scripts and src/core.
 */
export const fileGroups = [
  [/^tools\/scripts\/secrets\//, "secrets"],
  [/^tools\/scripts\/checks\//, "check"], // the repo-check adapters
  [/^tools\/ci\/schemas\/|^tools\/ci\/runway-|^tools\/runway\//, "runway"],
  [
    /^tools\/ci\/(illustration-allowlist|infisical-folders|console-no-fixtures|migration-safety-fixtures|pressables-baseline|query-keys-baseline|shared-logic-baseline)/,
    "check",
  ],
  [
    /^tools\/ci\/(machine-faults|ci-speed|e2e-hosted|edge-scripts|figentra-ops-|gcp-scan|gen-client-failure|gitleaks-allowlist|infra-gcp|one-time-links|plumbing-wiring|pr-trigger-branches|prod-region-guard|README)/,
    "ci",
  ],
  [/^tools\/scripts\/lib\/(findings)/, "check"],
  [
    /^tools\/scripts\/lib\/(move-engine|apps-rule|move-proof|move-tool|product-size|product-vocabulary)/,
    "structure",
  ],
  [
    /^tools\/scripts\/lib\/(declaration-facts|handler-facts|org-guard-facts|encore-client-split|encore-databases)/,
    "api",
  ],
  [/^tools\/scripts\/lib\/__tests__\/(encore-databases)/, "api"],
  [/^tools\/scripts\/lib\/__tests__\/(move-engine)/, "structure"],
  [/^tools\/scripts\/lib\/sites-routes/, "deploy"],
  [/^tools\/scripts\/data\/product-units/, "structure"],
  [/^tools\/scripts\/data\/(service-apps|money-endpoints)/, "api"],
  [/^tools\/scripts\/addon-manifest/, "gen"],
  [/^tools\/scripts\/rls-audit\//, "check"],
  [
    /^tools\/scripts\/codemods\/(move|pathmap|prove-move|recut)\b|^tools\/scripts\/codemods\/move-plans\/|^tools\/scripts\/codemods\/rules\//,
    "structure",
  ],
  [/^tools\/scripts\/codemods\//, "codemod"],
  [/^tools\/codemods\//, "codemod"],
  [/^tools\/bots\//, "bots"],
  [/^tools\/box\//, "box"],
  [/^tools\/runway\//, "runway"],
  [/^tools\/typescript-config\//, "typescript-config"],
  [
    /\b(action-catalogue|api-compat|api-inventory|api-inventory-order|api-waf|api-e2e|auth-e2e|endpoint-registry|role-gate-guard|write-permissions|idem-sweep)\b/,
    "api",
  ],
  [/\b(event-catalogue|event-versions)\b/, "events"],
  [
    /\b(addon-facts|addon-manifest|catalogize|field-classes|gen-service|guide-anchors-gen|hooks-generator|id-types|legal-v1|legal-v22|measure|residency-list|tours-seed-gen|product-keys)\b/,
    "gen",
  ],
  [/\b(regen-after-merge|regen-landing|json-merge)\b/, "merge"],
  [/\b(git-hooks|hooks-config|hooks-fail-closed)\b/, "hooks"],
  [/\b(mobile-release)\b/, "mobile"],
  [/\b(new-package)\b/, "new"],
  [
    /\b(unit-check|unit-inventory|move-unit|move-wave|split-wave|headers-wave|module-readmes|propose-map|check-maps|tsdoc-wave|wave-snapshot|product-carve|product-map|product-map-report|product-move|product-window|package-families|structure-inventory|tidy|repo-layout-check|check-package-shape|source-aliases|ts-resolve)\b/,
    "structure",
  ],
  [
    /\b(deploy-backend|deploy-frontends|rollback-backend|rollback-frontends|cost-gate|wait-for-revision|edge-check|edge-domain-check|edge-host-check|cf-cache-bindings|cf-edge-routes|cf-host-routes|app-headers|headers-wave|worker-smoke|check-worker-size|restore-check|provider-smoke|ai-tier-smoke|load-test|seed-env|seed-staging|seed-world|oryx-import-rehearsal|oryx-prepare-athletes|heroui-pro-install|mcp)\b/,
    "deploy",
  ],
  [
    /\b(box-green-split|changed-files|ci-local|ci-pnpm-store-prune|deploy-plan|encore-affected|ensure-gh|hosted-minutes|last-deployed-sha|machine-fault|production-approval|prod-jobs-hosted|vision-image-pin|wait-for-check|content-import|console-deploy-env|full-checks|heavy|secret-scan|google-fonts-mock)\b/,
    "ci",
  ],
  [
    /\b(check-[a-z-]+|cast-baseline|flag-expiry|guard-queries|lint-budget|module-gates|module-gates-baseline|repo-check|temporary-debts|console-bundle-budget|oversight-bundle-budget|console-hex-check)\b/,
    "check",
  ],
];

/** Machine-written baselines: repo-level, so they go to .generated/ (rule of 29 Nov). The rest of the data is hand-kept config. */
export const generatedData = new Set([
  "tools/ci/pressables-baseline.json",
  "tools/ci/query-keys-baseline.json",
  "tools/ci/shared-logic-baseline.json",
  "tools/scripts/data/money-endpoints-baseline.json",
  "tools/scripts/data/write-permissions.json",
  "tools/scripts/data/product-map.json",
]);

/**
 * `runway <sub>` mirrors what tools/runway/bin/runway.mjs offers (ruling of 29 Nov: `runway check|plan|shadow`, plus its other subcommands).
 * Each runs one tool with fixed leading arguments; everything after the subcommand is passed through.
 */
export const runwayCommands = {
  validate: ["tools/ci/check-runway.mjs", "--rules", "R1,R2,R3"],
  check: ["tools/ci/check-runway.mjs"],
  plan: ["tools/ci/deploy-plan.mjs"],
  shadow: ["tools/runway/src/shadow.mjs"],
  "secrets-check": ["tools/runway/src/secrets.mjs"],
  matrix: ["tools/runway/src/matrix.mjs"],
  explain: ["tools/runway/src/explain.mjs"],
};

/** Commands written by hand in src/core/commands: the generator writes no wrapper for them. */
export const BUILTIN_COMMANDS = new Set([
  "agents check",
  "agents sync",
  "structure check",
  "structure tools",
]);

/** The old runway entry point: `tools/runway/bin/runway.mjs <sub>` becomes `runway <sub>`, so it gets no command of its own. */
export const RUNWAY_BIN = "tools/runway/bin/runway.mjs";

/** The temporary shims left at old paths for callers outside the repo (ruling of 29 Nov); each is removed after the box cutover. */
export const shimPaths = [
  "tools/scripts/full-checks.sh",
  "tools/scripts/api-inventory.mjs",
  "tools/scripts/seed-env.sh",
  "tools/box/academorix-deploy",
  "tools/scripts/deploy-backend.sh",
  "tools/scripts/deploy-frontends.sh",
];
