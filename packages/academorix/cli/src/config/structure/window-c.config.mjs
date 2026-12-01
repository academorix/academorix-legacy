// Academorix file contract:
// Purpose: the rules of the Window C layout (ACA-2975): where each Encore service, workspace member and worker goes, which names change, and what never changes.
// Boundary: data only; rules are keyed by Encore service name, package name or worker folder name (never by a path of one commit), so the map is regenerated from any tree.
// Runtime: node
// Governing contract: the Window C ADR "FINAL GROUPING" (CTO 1 Dec ~03:10Z): services/platform + services/<product>/<area>, apps/<product>, packages/<product> + packages/shared

/**
 * Encore services by their Encore name (before or after the rename): `[folder under services/, new Encore name?]`.
 * The Encore name of a service is its folder name, so a rule that renames the folder also names the new service.
 */
export const SERVICE_RULES = {
  // platform: shared by every product
  identity: ["platform/identity/accounts", "accounts"],
  iam: ["platform/identity/iam"],
  tenancy: ["platform/identity/tenancy"],
  "person-registry": ["platform/identity/person-registry"],
  verification: ["platform/identity/verification"],
  notifications: ["platform/notifications"],
  ai: ["platform/ai"],
  activity: ["platform/activity"],
  audit: ["platform/audit"],
  config: ["platform/config"],
  files: ["platform/files"],
  forms: ["platform/forms"],
  live: ["platform/live"],
  presence: ["platform/presence"],
  settings: ["platform/settings"],
  support: ["platform/support"],
  webhooks: ["platform/webhooks"],
  // academorix: one folder per area
  people: ["academorix/academy/people"],
  structure: ["academorix/academy/org-structure", "org-structure"],
  onboarding: ["academorix/academy/onboarding"],
  frontdesk: ["academorix/academy/reception", "reception"],
  scheduling: ["academorix/operations/scheduling"],
  attendance: ["academorix/operations/attendance"],
  "calendar-sync": ["academorix/operations/calendar-sync"],
  facilities: ["academorix/operations/facilities"],
  planner: ["academorix/operations/venue-planner", "venue-planner"],
  workforce: ["academorix/operations/shifts", "shifts"],
  development: ["academorix/coaching/player-development", "player-development"],
  wearables: ["academorix/coaching/wearables"],
  studio: ["academorix/coaching/studio"],
  "studio-sync": ["academorix/coaching/studio-sync"],
  "video-analysis": ["academorix/coaching/video-analysis"],
  competition: ["academorix/coaching/competitions", "competitions"],
  mediaday: ["academorix/coaching/media-day", "media-day"],
  safety: ["academorix/care/safety"],
  medical: ["academorix/care/medical"],
  documents: ["academorix/care/documents"],
  commerce: ["academorix/money/commerce"],
  finance: ["academorix/money/finance"],
  wallet: ["academorix/money/wallet"],
  messaging: ["academorix/comms/messaging"],
  marketing: ["academorix/comms/marketing"],
  community: ["academorix/comms/community"],
  reports: ["academorix/insights/reports"],
  assistant: ["academorix/insights/assistant"],
  ocr: ["academorix/insights/ocr"],
  // sites
  website: ["sites/website"],
  "site-sync": ["sites/site-sync"],
};

/**
 * Workspace members by package name: `{ to, name? }` moves the member (and renames the package when `name` is set);
 * `{ leaves }` says the member leaves the code repository (the script never deletes it: it is exported first).
 * A member with no rule stays where it is.
 */
export const MEMBER_RULES = {
  "@academorix/docs": { to: "apps/academorix/help", name: "@academorix/help" },
  "@academorix/e2e": { to: "apps/academorix/journeys", name: "@academorix/journeys" },
  "@academorix/pitch": {
    leaves:
      "the design hub (~/Projects/figentra/products/academorix/hub/sources/design/pitch); export it there, then remove it from the code repository",
  },
  "@academorix/oversight": { to: "apps/oversight/console", name: "@academorix/oversight-console" },
  "@academorix/oversight-mobile": { to: "apps/oversight/mobile" },
  "@academorix/sites": { to: "apps/sites/renderer", name: "@academorix/sites-renderer" },
  "@academorix/ui": { to: "packages/shared/ui/core" },
  "@academorix/web-ui": { to: "packages/shared/ui/web" },
  "@academorix/console-kit": { to: "packages/shared/ui/console-kit" },
  "@academorix/shopify-app": { to: "packages/shared/integrations/shopify" },
  "@academorix/wordpress-plugin": { to: "packages/shared/integrations/wordpress" },
  "@academorix/footbar": { to: "packages/shared/integrations/footbar" },
  "@academorix/venue": { to: "packages/shared/venue-geometry", name: "@academorix/venue-geometry" },
};

/** Workers (folders under workers/<group>/) by folder name: the folder they end in. */
export const WORKER_RULES = {
  edge: "workers/platform/edge",
  "video-analysis": "workers/academorix/vision-worker",
  "vision-worker": "workers/academorix/vision-worker",
};

/**
 * Steps held until the Encore pilot (services/academorix/money/commerce: encore build, typecheck, tests) proves that Encore
 * resolves a TypeScript workspace package and package.json `imports`: the Encore docs say neither (their Turborepo guide
 * compiles shared packages first). `--apply --include-gated` runs them.
 */
export const GATE = "encore-pilot";
export const SERVICE_KIT = {
  from: "services/platform/service-kit",
  to: "packages/shared/service-kit",
  name: "@academorix/service-kit",
  alias: "#lib/",
};
export const PILOT = "services/academorix/money/commerce";

/** Workspace globs the new folders need (members two folders under packages/shared). */
export const WORKSPACE_GLOBS = ["packages/shared/ui/*", "packages/shared/integrations/*"];

/** The subpath import every member with a src/ declares. */
export const HASH_IMPORT = { key: "#*", target: "./src/*" };

/** The report-only lint rule against climbing imports, found again by its marker. */
export const LINT_MARKER = "Window C (ACA-2975)";
export const LINT_RULE = `    // ${LINT_MARKER}: no climbing imports (../..); use the member's # imports or a package name. Report-only for now.
    "no-restricted-imports": [
      "warn",
      { "patterns": [{ "group": ["../../*"], "message": "Use the member's # import or a package name (Window C)." }] },
    ],
`;

/**
 * Registry tooling (CTO ruling 1 Dec ~04:10Z, supersedes a4): these presets are consumed from npm.stackra.figentra.com, pinned
 * exactly (catalog `stackra`, no range); .oxfmtrc.jsonc and lefthook.yml are copied from the Stackra template (ADR 0300 keeps
 * them as root files, no package). @stackra/cli, gen, app and contracts 0.33.1 are NOT taken (STA-2938: they depend on packages
 * published only at 0.33.0); the local CLI and gen stay until the next Stackra release.
 */
export const REGISTRY = {
  catalog: "stackra",
  pins: {
    "@stackra/commitlint-config": "0.33.0",
    "@stackra/oxlint-config": "0.33.0",
    "@stackra/tsdown-config": "0.33.0",
    "@stackra/typescript-config": "0.33.0",
    "@stackra/vitest-config": "0.33.0",
  },
  templateFiles: [".oxfmtrc.jsonc", "lefthook.yml"],
  oxlintExtends: "./node_modules/@stackra/oxlint-config/src/boundaries.jsonc",
  held: {
    "@stackra/cli":
      "0.33.1 is broken (STA-2938); the local @academorix/cli and gen stay until the next Stackra release",
    "@stackra/gen": "0.33.1 is broken (STA-2938)",
    "@stackra/app": "0.33.1 is broken (STA-2938)",
    "@stackra/contracts": "0.33.1 is broken (STA-2938)",
  },
};

/** Text that path rewrites never edit: move records, historical codemod data, installed skills, frozen records, the lockfile. */
export const NO_REWRITE = [
  "pnpm-lock.yaml",
  ".generated/structure/",
  "packages/academorix/cli/src/config/structure/",
  "packages/academorix/cli/src/config/codemod/",
  "packages/academorix/cli/__tests__/structure/",
  ".agents/skills/",
  ".agents/specs/",
  // frozen records: ADRs and legal texts keep the paths they were written with
  "apps/academorix/docs/src/internal/adr/",
  "apps/academorix/docs/src/internal/policies/legal/",
  "apps/academorix/help/src/internal/adr/",
  "apps/academorix/help/src/internal/policies/legal/",
];
/** File names that are history (never rewritten). */
export const NO_REWRITE_NAMES = /(?:^|\/)CHANGELOG\.md$/;

/** The product of a final path (the carve-out rule: a product depends only on itself, platform and shared). */
export const PRODUCT_PREFIXES = [
  ["services/platform/", "platform"],
  ["services/academorix/", "academorix"],
  ["services/sites/", "sites"],
  ["services/oversight/", "oversight"],
  ["apps/academorix/", "academorix"],
  ["apps/oversight/", "oversight"],
  ["apps/sites/", "sites"],
  ["packages/academorix/", "academorix"],
  ["packages/oversight/", "oversight"],
  ["packages/sites/", "sites"],
  ["packages/shared/", "shared"],
  ["packages/figentra/", "shared"],
  ["workers/platform/", "platform"],
  ["workers/academorix/", "academorix"],
];
export const PRODUCTS = ["academorix", "oversight", "sites"];
