// Academorix file contract:
// Purpose: the decisions of `academorix structure docs` (Window B, ACA-2841): which root docs/ folder becomes which collection of apps/docs/src, what is deleted, what is rescued from the deleted folders because a tool or a test reads it, and which files merge into another.
// Boundary: data only; the planner (core/structure/docs-plan.function.mjs) turns it and the tracked tree into .generated/structure/docs.json.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)

/** The folder that is emptied. */
export const DOCS_ROOT = "docs";

/** The internal collection: read in the repository, never part of the public Help Centre build. */
export const INTERNAL_ROOT = "apps/docs/src/internal";

/** The public collection: the Help Centre articles Fumadocs builds (apps/docs/source.config.ts). */
export const PUBLIC_ROOT = "apps/docs/content/docs";

/**
 * The commit that still holds the deleted folders. A reference to a deleted document is written `<commit>:<path>`,
 * which `git show` reads as it stands (Linear holds the plans; git keeps the history).
 */
export const REMOVED_AT = "cbc6fc6270";

/**
 * Every root docs/ folder that moves, as an internal collection, with what it holds. No root folder is public Help
 * Centre content: docs/guides/README.md says the pilot guides are handed to academy staff and are not the Help Centre.
 * A folder that is in neither this table nor DELETED stops the planner, so a new folder needs a decision here first.
 */
export const INTERNAL_COLLECTIONS = {
  adr: "architecture decision records",
  api: "the generated API catalogues (actions, events, measures, add-ons, residency) and the release baseline",
  blueprints: "generic how-tos that are not Academorix-specific",
  "domain-connect": "the Domain Connect template for custom domains",
  guides: "the pilot guides handed to academy staff (not the Help Centre)",
  integrations: "provider contracts and onboarding notes",
  oversight: "Oversight conformance and inspection records",
  policies: "legal texts (hash-pinned), DPIAs, retention and the processor register",
  privacy: "the generated field classes",
  product: "design references and sales material",
  release: "release notes and store answers",
  runbooks: "operating procedures",
  security: "the threat model, the pen-test pack and security audits",
  specs: "product specifications",
  standards: "engineering, UI and content standards",
};

/** Folders that are deleted: Linear is their home and git keeps their history. */
export const DELETED = ["plans", "history"];

/**
 * Files and folders of the deleted folders that are not plans or history: a tool reads or writes them, or a test pins
 * them. Each moves to the home its kind belongs in; a folder entry covers every file under it.
 */
export const RESCUES = [
  {
    from: "docs/plans/member-standard-maps",
    to: "packages/academorix/cli/src/config/structure/member-standard-maps",
    why: "tool data: structure check-maps, move-unit, move-wave, module-readmes and product-move read the module maps",
  },
  {
    from: "docs/plans/member-standard-2026-11.md",
    to: `${INTERNAL_ROOT}/standards/member-standard-2026-11.md`,
    why: "the unit standard (version 2): the governing contract the file-contract headers name",
  },
  {
    from: "docs/plans/member-standard-inventory-2026-11.md",
    to: `${INTERNAL_ROOT}/standards/member-standard-inventory-2026-11.md`,
    why: "the counts the unit standard cites; `units inventory --doc` writes its tables",
  },
  {
    from: "docs/plans/structure-inventory.md",
    to: `${INTERNAL_ROOT}/standards/structure-inventory.md`,
    why: "written by `structure inventory`, the read-only layout scan docs/standards/repository.md names",
  },
  {
    from: "docs/plans/mobile-parity-screenshot-list-2026-11-17.md",
    to: `${INTERNAL_ROOT}/specs/050-mobile-e2e/mobile-parity-screenshot-list-2026-11-17.md`,
    why: "written by apps/mobile scripts/parity-list.mjs from the route inventory of spec 050",
  },
  {
    from: "docs/plans/landing-analytics-audit-2026-11-17.md",
    to: `${INTERNAL_ROOT}/security/landing-analytics-audit-2026-11-17.md`,
    why: "a privacy audit that apps/landing scripts/landing-ui-pins.test.mjs pins (row F3, its residual risk)",
  },
];

/**
 * Duplicates: the first file is removed and every reference to it names the second (an old docs path, so it follows the
 * second file's own move).
 */
export const MERGES = [
  {
    from: "docs/runbooks/EAS-REACT-NATIVE-PLAYBOOK.md",
    into: "docs/blueprints/mobile-app-publishing.md",
    why: "a three-line pointer: the generic EAS how-to is the publishing blueprint",
  },
  {
    from: "docs/history/MOBILE-RELEASE.md",
    into: "docs/runbooks/mobile-release.md",
    why: "a three-line pointer to the mobile release runbook",
  },
];

/**
 * Files whose old docs paths are not references: rules and tests that classify paths, and the records of earlier moves.
 * `live` = the paths of moved files are rewritten, the paths of deleted files stay as they are (they are path classes,
 * not links); `none` = the file is left exactly as it is.
 */
export const KEEP_OLD_PATHS = [
  {
    path: "apps/landing/scripts/company-name-rule.mjs",
    keep: "live",
    why: "its scopes classify paths; the entries for docs/plans and docs/history name path classes",
  },
  {
    path: "apps/landing/scripts/company-name.test.mjs",
    keep: "live",
    why: "fixtures of the company-name scopes, rewritten exactly as the rule is",
  },
  {
    path: "packages/academorix/cli/src/scripts/structure/tidy.script.mjs",
    keep: "live",
    why: "its skip prefix for docs/history/archive is a path class, not a link",
  },
  {
    path: "packages/academorix/cli/src/core/structure/codemods/rules/apps.function.mjs",
    keep: "none",
    why: "the WB-5 apps rule: its doc homes are the record of that run",
  },
  {
    path: "packages/academorix/cli/src/core/structure/codemods/rules/docs.function.mjs",
    keep: "none",
    why: "the WB-6 docs-homes rule: it names the paths it moved on purpose",
  },
  {
    path: "packages/academorix/cli/__tests__/structure/apps-rule.test.mjs",
    keep: "none",
    why: "fixtures of the WB-5 apps rule",
  },
  {
    path: "packages/academorix/cli/src/core/structure/tools-plan.function.mjs",
    keep: "none",
    why: "the tools move: its committed plan (.generated/structure/tools.json) was made with these exclusions",
  },
  {
    path: "packages/academorix/cli/src/core/structure/tools-apply.function.mjs",
    keep: "none",
    why: "the tools move: its skip list is part of the committed plan's record",
  },
  {
    path: "packages/academorix/cli/src/config/tools-fixups.config.mjs",
    keep: "none",
    why: "the tools move: fixups applied once, by their recorded text",
  },
  {
    path: "packages/academorix/cli/src/config/tools-map.config.mjs",
    keep: "none",
    why: "the tools move: its old-name table",
  },
  {
    path: "packages/academorix/cli/src/config/structure/docs-homes.config.mjs",
    keep: "none",
    why: "this file: it names the old paths on purpose",
  },
  {
    path: "packages/academorix/cli/src/config/structure/docs-fixups.config.mjs",
    keep: "none",
    why: "the fixups of this move, matched by their exact text",
  },
  {
    path: "packages/academorix/cli/__tests__/structure/docs-plan.test.mjs",
    keep: "none",
    why: "fixtures of this move",
  },
  {
    path: "packages/academorix/cli/__tests__/structure/docs-rewrite.test.mjs",
    keep: "none",
    why: "fixtures of this move",
  },
];

/** Tracked files the rewrite never reads: records, generated locks, applied history and binaries. */
export const SKIP_PATTERNS = [
  /^pnpm-lock\.yaml$/,
  /(^|\/)migrations\//, // applied history: Encore checks what ran
  /(^|\/)CHANGELOG\.md$/, // release records
  /^\.generated\/structure\//, // the committed plans of the structure moves
  /^packages\/academorix\/cli\/src\/config\/structure\/codemods\/move-plans\//, // plans of earlier moves
  /^\.agents\/skills\//, // third-party skill texts
  /(^|\/)SHA256SUMS$/,
  /\.(png|jpe?g|gif|webp|avif|svg|ico|icns|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|mp3|mp4|mov|webm|wav|m4a|patch|lockb|wasm|glb|gltf|bin|riv|lottie|keystore|jks|p8|p12|der|xcf|psd|sketch|fig)$/i,
];
