// Academorix file contract:
// Purpose: the explicit lists behind the strict layout check (`academorix structure check --strict`): what a unit's root and its src/ may hold, which names a framework requires, the shared package scopes, the kind of each kind folder, and the owner moves of the Window B products pass.
// Boundary: data only; a name that is not in a list here is a finding, so a new exception is a reviewed line in this file (and a row in apps/academorix/docs/src/internal/standards/repo-layout.md), never a rule bent in code.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (sections 1 to 7 and 9), ACA-2841 (Window B owner review, c0 strict-check rules)

/** The four code roots whose units the layout, naming and placement rules read. */
export const LAYERS = ["apps", "packages", "services", "workers"];

/** Packages shared by every product live in a scope, not in a product folder. `integrations` is never a product and never `plugins`. */
export const SHARED_PACKAGE_SCOPES = ["figentra", "integrations"];

/** Units that stay at the top of their layer (they belong to no product). */
export const TOP_LEVEL_UNITS = new Set(["apps/e2e"]);

/**
 * The only upper-case doc names (CTO ruling, 30 Nov): every other doc name follows the Stackra template (lowercase
 * kebab-case, `<name>.<kind>.<ext>`).
 */
export const UPPERCASE_DOCS = new Set([
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "LICENSE",
  "SECURITY.md",
  "CONTRIBUTING.md",
  "CLAUDE.md",
]);

/** Package docs a unit keeps at its root (`translations.md`: the docs app's register of translated articles). */
export const DOC_FILES = new Set([
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "SECURITY.md",
  "CONTRIBUTING.md",
  "translations.md",
]);

/** Tool config files a unit keeps at its root (the tool reads them from there). */
export const TOOL_CONFIG_FILES = new Set([
  "package.json",
  "turbo.jsonc",
  "runway.yaml",
  "wrangler.jsonc",
  "app.json", // Expo reads app.json at the project root
  "eas.json", // EAS reads eas.json at the project root
  "index.html", // Vite's entry is the root index.html
  "next-env.d.ts", // Next.js writes and reads it at the project root
  "cspell.json",
  "encore.app", // the services' one Encore app file
  "endpoints.json", // the services' endpoint inventory
  "LICENSE", // packages only: the unit-file rule judges where it may sit
  "shopify.app.toml", // the Shopify CLI reads it at the app root (CTO ruling, 30 Nov)
]);

/** Tool config patterns: tsconfig*.json, `<tool>.config.<ext>` (vite, vitest, next, open-next, postcss, babel, metro, playwright, tsdown, tailwind, app, store …), sanity.cli.ts and every dotfile. */
export const TOOL_CONFIG_PATTERNS = [
  /^tsconfig(?:\.[a-z0-9-]+)*\.json$/,
  /^[a-z0-9]+(?:[.-][a-z0-9]+)*\.config\.(?:[cm]?[jt]s|jsonc?)$/,
  /^sanity\.cli\.[cm]?[jt]s$/,
  /^\.[A-Za-z0-9][A-Za-z0-9._-]*$/,
];

/** Root folders a framework or a tool requires at an app root, with the tool that requires them. Anything else at an app root moves under src/ (owner rule b). */
export const FRAMEWORK_ROOT_DIRS = {
  "src-tauri": "Tauri reads the Rust project from src-tauri/",
  ".eas": "EAS reads its workflows from .eas/workflows/",
  ".generated": "generated outputs live in <unit>/.generated/ (Window C)",
  ios: "Expo prebuild native project",
  android: "Expo prebuild native project",
};
/** Root folders a framework requires in one named app only (the unit's own folder name, whatever its product). */
export const FRAMEWORK_ROOT_DIRS_BY_UNIT = {
  cms: { migrations: "the Sanity CLI reads migrations/ at the project root" },
};

/** What a unit may hold: its root folders, and what its src/ may hold. `srcFiles` are patterns for the files directly in src/. */
export const UNIT_LAYOUT = {
  app: {
    rootDirs: ["src", "public", "__tests__", "scripts"],
    srcDirs: [
      "boot",
      "build",
      "components",
      "constants",
      "functions",
      "stores",
      "types",
      "styles",
      // framework entries and owner rule (b): an app's own code, content and assets live under src/
      "screens",
      "routes",
      "hooks",
      "app",
      "content",
      "assets",
      "worker",
      "__tests__",
    ],
    srcFiles: [
      /^main\.[jt]sx?$/,
      /^app\.[jt]sx?$/,
      /^index\.[jt]sx?$/,
      /^(?:middleware|instrumentation)\.[jt]sx?$/, // Next.js reads them from src/ when it has one
      /^[a-z0-9-]+\.d\.ts$/,
    ],
  },
  package: {
    rootDirs: ["src", "assets", "scripts", "__tests__", "bin"],
    srcDirs: ["config", "contracts", "core", "testing", "__tests__"],
    srcFiles: [/^index\.[jt]sx?$/, /^[a-z0-9-]+\.d\.ts$/],
  },
  worker: {
    rootDirs: ["src", "scripts", "__tests__"],
    srcDirs: ["constants", "functions", "interfaces", "types", "__tests__"],
    srcFiles: [/^main\.[jt]sx?$/, /^[a-z0-9-]+\.d\.ts$/],
  },
  service: {
    rootDirs: ["src", "assets"],
    srcDirs: ["infra", "database", "modules", "config", "contracts", "__tests__"],
    srcFiles: [/^service\.declaration\.ts$/],
    rootFiles: ["encore.service.ts"],
  },
  /** services/ itself: the shared unit (one package.json, one Encore app, one test config) above every service. The shared code is services/platform/service-kit. */
  services: {
    rootDirs: ["scripts", "__tests__"],
    srcDirs: [],
    srcFiles: [],
  },
};

// ---- naming ---------------------------------------------------------------------------------------------------------

/** `foo`, `foo-bar`, `foo2-bar3`: one lowercase kebab-case word group. */
export const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A file name: kebab stem (an `@2x` image suffix allowed), then lowercase dotted parts (`.function`, `.test`, `.ts`). */
export const FILE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:@[0-9]x)?(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
/** A service module folder is the settings and table namespace: snake_case, directly under src/modules (and `<module>.settings.ts`). */
export const SNAKE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** File names that keep their conventional case: the upper-case docs above, and the names a tool requires. */
export const FILE_ALLOW = new Set([
  ...UPPERCASE_DOCS,
  "NOTICE",
  "Dockerfile",
  "Makefile",
  "Procfile",
  "Gemfile",
  "Podfile",
]);

/** Framework-required file names, by framework (Expo Router, Next.js, Encore, Cloudflare). */
export const FRAMEWORK_FILE_PATTERNS = [
  { tool: "Dockerfile variants", re: /^Dockerfile\.[a-z0-9-]+$/ },
  { tool: "Expo Router / Next.js layout", re: /^_layout\.[jt]sx?$/ },
  {
    tool: "Expo Router special routes",
    re: /^\+(?:not-found|html|native-intent|middleware)\.[jt]sx?$/,
  },
  {
    tool: "Expo Router / Next.js dynamic route",
    re: /^\[{1,2}(?:\.\.\.)?[A-Za-z0-9_-]+\]{1,2}(?:\.[a-z0-9]+)+$/,
  },
  { tool: "Encore migrations", re: /^\d+_[a-z0-9_]+\.(?:up|down)\.sql$/ },
  {
    tool: "BCP-47 locale files (Shopify, i18n): pt-BR.json, zh-Hans.json",
    re: /^[a-z]{2,3}(?:-[A-Z][A-Za-z]{1,3})?(?:\.schema)?\.json$/,
    under: ["locales", "lang", "languages"],
  },
  {
    tool: "WordPress translation files: <text-domain>-<locale>.po",
    re: /^[a-z0-9-]+-[a-z]{2,3}_[A-Z]{2}\.(?:po|mo|json)$/,
    under: ["languages"],
  },
  {
    tool: "licence texts of vendored fonts and assets",
    re: /^(?:LICEN[CS]E|OFL|NOTICE|COPYING)(?:[-.][A-Za-z0-9.-]+)?$/,
  },
  { tool: "Cloudflare Pages / Workers", re: /^_(?:headers|redirects|routes\.json|worker\.js)$/ },
  { tool: "dotfiles", re: /^\.[A-Za-z0-9][A-Za-z0-9._-]*$/ },
];

/** Framework-required folder names (route segments and test support folders). */
export const FRAMEWORK_DIR_PATTERNS = [
  {
    tool: "Next.js / Expo Router dynamic segment",
    re: /^\[{1,2}(?:\.\.\.)?[A-Za-z0-9_-]+\]{1,2}$/,
  },
  { tool: "Next.js / Expo Router route group", re: /^\([a-z0-9-]+\)$/ },
  { tool: "Next.js parallel route slot", re: /^@[a-z0-9-]+$/ },
  { tool: "test support folders (__tests__, __fixtures__, __mocks__ …)", re: /^__[a-z0-9-]+__$/ },
  { tool: "hidden tool folders (.generated, .eas …)", re: /^\.[a-z0-9][a-z0-9._-]*$/ },
  { tool: "versioned public folders (v1.0.0)", re: /^v\d+(?:\.\d+){0,2}$/ },
  { tool: "licence folders of vendored assets", re: /^LICENSES$/ },
];
/** Route folders named like the URL they serve (`llms.txt/route.ts`, `manifest.webmanifest/route.ts`): Next.js and Expo Router read the folder name as the path. */
export const ROUTE_SEGMENT = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;

/** Paths whose names a tool owns. */
export const NAMING_EXEMPT = [
  { tool: "Tauri (Rust crate and generated schemas)", re: /(?:^|\/)src-tauri\// },
  { tool: "native iOS / Android projects", re: /(?:^|\/)(?:ios|android)\// },
  {
    tool: "generated outputs (a tool names them: Encore service names, codegen)",
    re: /(?:^|\/)\.?generated\//,
  },
  {
    tool: "native module sources (Swift / Kotlin / Java / Objective-C)",
    re: /\.(?:swift|kt|java|m|mm|h|gradle|podspec|xcprivacy|plist|entitlements|pbxproj)$/,
  },
  {
    tool: "Claude Design boards (the canvas tool's own format names them; CTO ruling, 30 Nov)",
    re: /\.dc\.html$/,
  },
  {
    tool: "frozen legal versions (SHA256SUMS names every file of a version, so a rename moves its hashes; CTO ruling, 30 Nov)",
    re: /(?:^|\/)policies\/legal\/v\d+(?:\.\d+)*\//,
  },
];

/**
 * Folders a framework or an owner placement puts in one named unit's src/ (the unit's own folder name, whatever its product).
 * The docs app keeps the internal documents in src/internal (owner rule a, 29 Nov: no root docs/; the public Help Centre build
 * excludes the collection), so its src/ holds that folder too (CTO ruling, 30 Nov: keep the owner's placement, as a rule).
 */
export const SRC_DIRS_BY_UNIT = {
  docs: { internal: "owner rule (a): the internal documents live in the docs app's src/internal" },
};

/**
 * A package.json below a unit's src/ pins a tool install of that unit (the box's eas-cli under the CLI's scripts: the Play
 * runbook pins its blob ids and paths; CTO ruling, 30 Nov); it is part of that unit, never a unit of its own.
 */
export const PINNED_TOOL_INSTALL = /(?:^|\/)src\//;

/**
 * Frozen texts: records whose words are history, so a reference in them to a path a move has taken away stays as written
 * (CTO ruling, 30 Nov). The stale-path rule and its repair never read them. Judged by kind and location, never by a file list.
 */
export const FROZEN_TEXTS = [
  { kind: "architecture decision record", re: /(?:^|\/)adr\// },
  {
    kind: "policy (legal versions included: their SHA256SUMS pin every byte)",
    re: /(?:^|\/)policies\//,
  },
  { kind: "migration (applied history)", re: /(?:^|\/)migrations\// },
];

/** A unit with one of these files at its root is not TypeScript: the layout and naming rules do not read it. */
export const FOREIGN_UNIT_MARKERS = ["pyproject.toml", "requirements.txt"];

/** Kind folders: a code file below one carries the kind suffix (`<name>.<kind>.<ext>`). `index.*`, `*.d.ts`, tests and generated files are skipped. */
/** An app's route tree (Expo Router, the Next.js app router: `app/` or `src/app/` of a unit under apps/): its folders are URL segments, never kind folders (apps-refine keeps the same rule). */
export const ROUTE_TREE = /^(?:src\/)?app\//;

export const KIND_FOLDERS = {
  actions: "action",
  queries: "query",
  models: "model",
  schemas: "schema",
  events: "event",
  listeners: "listener",
  errors: "error",
  constants: "constant",
  enums: "enum",
  types: "type",
  functions: "function",
  stores: "store",
  services: "service",
  seeders: "seeder",
  interfaces: "interface",
  config: "config",
  build: "plugin",
  boot: "function",
};

// ---- Window B products pass -------------------------------------------------------------------------------------------

/**
 * Moves the owner has ruled for the products pass, old path -> new path. The stale-path rule reads them with the path
 * maps of earlier waves: a reference to an old path that no longer exists is a finding. A line whose old path still
 * exists is inert, so a ruling can be listed before its wave has moved the files.
 */
export const OWNER_MOVES = [
  {
    from: "renovate.json5",
    to: ".github/renovate.json5",
    note: "root keep-list: Renovate reads it from .github/",
  },
  {
    from: ".node-version",
    to: "mise.toml",
    note: "root keep-list: mise.toml pins the Node version",
  },
  {
    from: "tsconfig.base.json",
    to: "packages/academorix/typescript-config/base.json",
    note: "root keep-list: the shared compiler preset sits with the role presets",
  },
  {
    from: "docs",
    to: "apps/academorix/docs/src/internal",
    note: "owner rule (a): no root docs/; the internal documents live in the docs app",
  },
  {
    from: "apps/edge",
    to: "workers/platform/edge",
    note: "the edge Worker owns the academorix.com routes; not a UI app",
  },
  {
    from: "apps/shopify-app",
    to: "packages/integrations/shopify",
    note: "integrations: what ships into someone else's platform",
  },
  {
    from: "apps/wordpress-plugin",
    to: "packages/integrations/wordpress",
    note: "integrations: what ships into someone else's platform",
  },
  {
    from: "apps/oversight-mobile",
    to: "apps/oversight/oversight-mobile",
    note: "owner placement: oversight",
  },
  {
    from: "services/academy/planner",
    to: "services/planner/planner",
    note: "owner placement: planner",
  },
  {
    from: "services/academy/workforce",
    to: "services/workforce/workforce",
    note: "owner placement: workforce",
  },
  {
    from: "services/coaching/mediaday",
    to: "services/showcase/mediaday",
    note: "owner placement: showcase",
  },
  { from: "services/money/commerce", to: "services/pay/commerce", note: "owner placement: pay" },
  { from: "services/money/finance", to: "services/pay/finance", note: "owner placement: pay" },
  { from: "services/platform/wallet", to: "services/pay/wallet", note: "owner placement: pay" },
  {
    from: "services/platform/website",
    to: "services/sites/website",
    note: "owner placement: sites",
  },
  { from: "services/platform/identity", to: "services/id/identity", note: "owner placement: id" },
  { from: "packages/academorix/ui", to: "packages/platform/ui", note: "owner placement: platform" },
  {
    from: "packages/academorix/web-ui",
    to: "packages/platform/web-ui",
    note: "owner placement: platform",
  },
  {
    from: "packages/figentra/console-kit",
    to: "packages/platform/console-kit",
    note: "owner placement: platform",
  },
];

/**
 * Renames the CTO ruled on 30 Nov for the strict check: an upper-case doc name outside UPPERCASE_DOCS takes the Stackra
 * spelling (lowercase kebab-case), and the edge Worker's test/ folder goes where the Stackra template puts tests and their
 * fixtures (a __tests__/ folder under src/). The stale-path rule reads them like the owner moves, so every live mention follows.
 */
export const RULED_RENAMES = [
  {
    from: "apps/academorix/docs/src/internal/integrations/CONNECT-CONTRACT.md",
    to: "apps/academorix/docs/src/internal/integrations/connect-contract.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/BACKEND-BRIEF.md",
    to: "apps/academorix/docs/src/internal/oversight/backend-brief.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/CONFORMANCE-STATUS.md",
    to: "apps/academorix/docs/src/internal/oversight/conformance-status.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/FINAL-PASS-LIST.md",
    to: "apps/academorix/docs/src/internal/oversight/final-pass-list.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/HANDOFF-NOTE.md",
    to: "apps/academorix/docs/src/internal/oversight/handoff-note.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-1.md",
    to: "apps/academorix/docs/src/internal/oversight/inspection-wave-1.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-3.md",
    to: "apps/academorix/docs/src/internal/oversight/inspection-wave-3.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-4.md",
    to: "apps/academorix/docs/src/internal/oversight/inspection-wave-4.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-5.md",
    to: "apps/academorix/docs/src/internal/oversight/inspection-wave-5.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-6.md",
    to: "apps/academorix/docs/src/internal/oversight/inspection-wave-6.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-7.md",
    to: "apps/academorix/docs/src/internal/oversight/inspection-wave-7.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/runbooks/OWNER-STEPS-PLUGINS.md",
    to: "apps/academorix/docs/src/internal/runbooks/owner-steps-plugins.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/runbooks/TESTING.md",
    to: "apps/academorix/docs/src/internal/runbooks/testing.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/specs/ANALYTICS.md",
    to: "apps/academorix/docs/src/internal/specs/analytics.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/standards/AI.md",
    to: "apps/academorix/docs/src/internal/standards/ai.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/standards/DEMO-ACCOUNTS.md",
    to: "apps/academorix/docs/src/internal/standards/demo-accounts.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/standards/EMAILS.md",
    to: "apps/academorix/docs/src/internal/standards/emails.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/src/internal/standards/SHARE-SURFACES.md",
    to: "apps/academorix/docs/src/internal/standards/share-surfaces.md",
    note: "upper-case doc name",
  },
  {
    from: "apps/academorix/docs/TRANSLATIONS.md",
    to: "apps/academorix/docs/translations.md",
    note: "upper-case doc name",
  },
  {
    from: "workers/platform/edge/test",
    to: "workers/platform/edge/src/__tests__",
    note: "Stackra: tests and their fixtures in a __tests__/ folder under src/",
  },
];
