// Academorix file contract:
// Purpose: the decisions of `academorix structure docs` (Window B, ACA-2841): which root docs/ folder becomes which internal collection of apps/academorix/docs/src (every folder, the ADRs included: no root docs/ folder is left), what is deleted, which files of the deleted folders are kept because live code, a test, an ADR or an AGENTS.md references them, and which files merge into another.
// Boundary: data only; the planner (core/structure/docs-plan.function.mjs) turns it and the tracked tree into .generated/structure/docs.json.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)

/** The root folder whose files all move: nothing of it stays (no root docs/ folder). */
export const DOCS_ROOT = "docs";

/** The internal collection: read in the repository, never part of the public Help Centre build. */
export const INTERNAL_ROOT = "apps/academorix/docs/src/internal";

/** The public collection: the Help Centre articles Fumadocs builds (apps/academorix/docs/source.config.ts). */
export const PUBLIC_ROOT = "apps/academorix/docs/src/content/docs";

/**
 * The commit that still holds the deleted folders. A reference to a deleted document is written `<commit>:<path>`,
 * which `git show` reads as it stands (Linear holds the plans; git keeps the history).
 */
export const REMOVED_AT = "cbc6fc6270";

/**
 * Every root docs/ folder that moves, as an internal collection, with what it holds. No root folder is served publicly
 * today and none becomes public: the Help Centre is `apps/academorix/docs/src/content/docs`, the legal pages of the landing are
 * generated into TypeScript modules from docs/policies/legal (the markdown itself is never served), and
 * docs/guides/README.md says the pilot guides are handed to academy staff and are not the Help Centre. A restructure
 * never changes what is public (apps/academorix/docs/scripts/public-pages.test.mjs pins it).
 * The architecture decision records are a collection like the others (the owner's rule, 30 Nov, ACA-2841: no root
 * docs/ folder; it replaces the ruling of 29 Nov that kept them at docs/adr).
 * A folder that is in neither this table nor DELETED stops the planner, so a new folder needs a decision first.
 */
export const INTERNAL_COLLECTIONS = {
  adr: "the architecture decision records",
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
 * Files and folders of the deleted folders that are kept, because live code, a test, an ADR or an AGENTS.md names them
 * (CTO ruling, 29 Nov, ACA-2841): everything else in docs/plans and docs/history is deleted, the plans live in Linear.
 * A kept file goes to the internal collection, never to a public one. A folder entry covers every file under it.
 * `referencedBy` names, for every entry, the files that read or pin it (the build record of the wave lists them again,
 * and docs-plan.test.mjs checks that each of them exists and names the new home).
 */
export const RESCUES = [
  {
    from: "docs/plans/member-standard-maps",
    to: `${INTERNAL_ROOT}/standards/member-standard-maps`,
    why: "tool data: structure check-maps, move-unit, move-wave, module-readmes, unit-check, propose-map and product-move read the module maps",
    referencedBy: [
      "packages/academorix/cli/src/core/scripts/structure/check-maps.script.mjs",
      "packages/academorix/cli/src/core/scripts/structure/module-readmes.script.mjs",
      "packages/academorix/cli/src/core/scripts/structure/move-unit.script.mjs",
      "packages/academorix/cli/src/core/scripts/structure/move-wave.script.mjs",
      "packages/academorix/cli/src/core/scripts/structure/product-move.script.mjs",
      "packages/academorix/cli/src/core/scripts/structure/propose-map.script.mjs",
      "packages/academorix/cli/src/core/scripts/structure/unit-check.script.mjs",
      "packages/academorix/cli/__tests__/structure/check-maps.test.mjs",
      "packages/academorix/cli/__tests__/structure/unit-check.test.mjs",
    ],
  },
  {
    from: "docs/plans/member-standard-2026-11.md",
    to: `${INTERNAL_ROOT}/standards/member-standard-2026-11.md`,
    why: "the unit standard (version 2): the governing contract the file-contract headers of the services and CLI name",
    referencedBy: [
      "packages/academorix/cli/src/core/structure/functions/move-engine.function.mjs",
      "packages/academorix/cli/src/core/api/functions/encore-databases.function.mjs",
      "packages/academorix/cli/src/core/scripts/structure/unit-check.script.mjs",
      "packages/academorix/cli/__tests__/structure/move-engine.test.mjs",
      "packages/academorix/cli/__tests__/api/encore-databases.test.mjs",
      "services/platform/support/src/contracts/testing/test-world.ts",
    ],
  },
  {
    from: "docs/plans/member-standard-inventory-2026-11.md",
    to: `${INTERNAL_ROOT}/standards/member-standard-inventory-2026-11.md`,
    why: "the counts the unit standard cites; `units inventory --doc` writes its tables",
    referencedBy: [
      "AGENTS.md",
      "packages/academorix/cli/src/core/scripts/structure/unit-inventory.script.mjs",
    ],
  },
  {
    from: "docs/plans/structure-inventory.md",
    to: `${INTERNAL_ROOT}/standards/structure-inventory.md`,
    why: "written by `structure inventory`, the read-only layout scan the repository standard names",
    referencedBy: [
      "packages/academorix/cli/src/core/scripts/structure/structure-inventory.script.mjs",
    ],
  },
  {
    from: "docs/plans/mobile-parity-screenshot-list-2026-11-17.md",
    to: `${INTERNAL_ROOT}/specs/050-mobile-e2e/mobile-parity-screenshot-list-2026-11-17.md`,
    why: "written by apps/academorix/mobile scripts/parity-list.mjs from the route inventory of spec 050",
    referencedBy: ["apps/academorix/mobile/scripts/parity-list.mjs"],
  },
  {
    from: "docs/plans/landing-analytics-audit-2026-11-17.md",
    to: `${INTERNAL_ROOT}/security/landing-analytics-audit-2026-11-17.md`,
    why: "a privacy audit that apps/academorix/landing scripts/landing-ui-pins.test.mjs pins (row F3, its residual risk)",
    referencedBy: ["apps/academorix/landing/scripts/__tests__/landing-ui-pins.test.mjs"],
  },
  {
    from: "docs/plans/identity-verification-kyc-kyb.md",
    to: `${INTERNAL_ROOT}/integrations/identity-verification-kyc-kyb.md`,
    why: "a carve-out file of the company-name guard (the KYB plan): the repository scan must read it",
    referencedBy: ["apps/academorix/landing/scripts/company-name-rule.mjs"],
  },
  {
    from: "docs/plans/kyc-phase-0-decisions.md",
    to: `${INTERNAL_ROOT}/integrations/kyc-phase-0-decisions.md`,
    why: "a carve-out file of the company-name guard, and the fixture its test plants a line into",
    referencedBy: [
      "apps/academorix/landing/scripts/company-name-rule.mjs",
      "apps/academorix/landing/scripts/__tests__/company-name.test.mjs",
    ],
  },
  {
    from: "docs/plans/stackra-and-brand-engine-recommendation.md",
    to: `${INTERNAL_ROOT}/product/stackra-and-brand-engine-recommendation.md`,
    why: "a living document the company-name test reads: it must name the company by its registered name",
    referencedBy: ["apps/academorix/landing/scripts/__tests__/company-name.test.mjs"],
  },
  {
    from: "docs/history/reviews/community-word-lists/make.mjs",
    to: `${INTERNAL_ROOT}/product/community-word-lists/make.mjs`,
    why: "a carve-out file of the company-name guard (a place name in a test sentence)",
    referencedBy: ["apps/academorix/landing/scripts/company-name-rule.mjs"],
  },
  {
    from: "docs/history/reviews/community-word-lists/pack-ar.md",
    to: `${INTERNAL_ROOT}/product/community-word-lists/pack-ar.md`,
    why: "a carve-out file of the company-name guard (generated from make.mjs: the same test sentence)",
    referencedBy: ["apps/academorix/landing/scripts/company-name-rule.mjs"],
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
    path: "apps/academorix/landing/scripts/company-name-rule.mjs",
    keep: "live",
    why: "its scopes classify paths; the entries for docs/plans and docs/history name path classes",
  },
  {
    path: "apps/academorix/landing/scripts/__tests__/company-name.test.mjs",
    keep: "live",
    why: "fixtures of the company-name scopes, rewritten exactly as the rule is",
  },
  {
    path: "packages/academorix/cli/src/core/scripts/structure/tidy.script.mjs",
    keep: "live",
    why: "its skip prefix for docs/history/archive is a path class, not a link",
  },
  {
    path: "packages/academorix/cli/src/core/structure/codemods/rules/functions/apps.function.mjs",
    keep: "none",
    why: "the WB-5 apps rule: its doc homes are the record of that run",
  },
  {
    path: "packages/academorix/cli/src/core/structure/codemods/rules/functions/docs.function.mjs",
    keep: "none",
    why: "the WB-6 docs-homes rule: it names the paths it moved on purpose",
  },
  {
    path: "packages/academorix/cli/__tests__/structure/apps-rule.test.mjs",
    keep: "none",
    why: "fixtures of the WB-5 apps rule",
  },
  {
    path: "packages/academorix/cli/src/core/structure/functions/tools-plan.function.mjs",
    keep: "none",
    why: "the tools move: its committed plan (.generated/structure/tools.json) was made with these exclusions",
  },
  {
    path: "packages/academorix/cli/src/core/structure/functions/tools-apply.function.mjs",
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
    path: "packages/academorix/cli/src/commands/structure/docs.command.mjs",
    keep: "none",
    why: "the docs move: its words name the old folders on purpose",
  },
  {
    path: "packages/academorix/cli/src/core/structure/functions/docs-plan.function.mjs",
    keep: "none",
    why: "the docs move: the planner's words and the note of the map name the old folders on purpose",
  },
  {
    path: "packages/academorix/cli/src/core/structure/functions/docs-apply.function.mjs",
    keep: "none",
    why: "the docs move: the index of the internal collection names the deleted folders on purpose",
  },
  {
    path: "packages/academorix/cli/src/core/structure/functions/docs-rewrite.function.mjs",
    keep: "none",
    why: "the docs move: its examples name old docs paths",
  },
  {
    path: "packages/academorix/cli/__tests__/structure/docs-applied.test.mjs",
    keep: "none",
    why: "the docs move: it names the old folders on purpose",
  },
  {
    path: "apps/academorix/docs/__tests__/public-pages.test.mjs",
    keep: "none",
    why: "the docs move: it names the old docs paths the map is keyed by",
  },
  {
    path: "apps/academorix/docs/__tests__/internal-collection.test.mjs",
    keep: "none",
    why: "the docs move: it checks that the root docs folder is gone",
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
  {
    path: "packages/academorix/cli/__tests__/structure/docs-rule.test.mjs",
    keep: "none",
    why: "fixtures of the WB-6 docs-homes rule: an ADR at either home",
  },
  {
    path: "packages/academorix/cli/__tests__/structure/repo-layout-check.test.mjs",
    keep: "none",
    why: "fixtures of the layout check: a root docs folder is a finding",
  },
];

/** Tracked files the rewrite never reads: records, generated locks, applied history and binaries. */
export const SKIP_PATTERNS = [
  /^pnpm-lock\.yaml$/,
  /(^|\/)migrations\//, // applied history: Encore checks what ran
  /(^|\/)CHANGELOG\.md$/, // release records
  /^\.generated\/structure\//, // the committed plans of the structure moves
  /^packages\/academorix\/cli\/src\/config\/structure\/codemods\/move-plans\//, // plans of earlier moves
  /^packages\/academorix\/cli\/src\/config\/structure\/codemods\/replay\//, // the replay records: each step's exact text, old paths on purpose
  /^\.agents\/skills\//, // third-party skill texts
  /^packages\/academorix\/cli\/__tests__\/structure\//, // the structure tests: their fixtures name the old paths on purpose
  /(^|\/)SHA256SUMS$/,
  /\.(png|jpe?g|gif|webp|avif|svg|ico|icns|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|mp3|mp4|mov|webm|wav|m4a|patch|lockb|wasm|glb|gltf|bin|riv|lottie|keystore|jks|p8|p12|der|xcf|psd|sketch|fig)$/i,
];
