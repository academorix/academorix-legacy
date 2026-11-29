// Academorix file contract:
// Purpose: the edits the generic reference rewrite of `academorix structure docs` cannot make: a glob or a prose line that names the whole docs/ folder (no single new home covers it), the standard's own words about where documents live, and the wiring that keeps the internal collection out of the public Help Centre build.
// Boundary: data only; each entry names its file by the path it has after the move and its `from` as the text reads after the rewrite; applied once (an entry whose `from` is gone is skipped, so a second run changes nothing).
// Runtime: node
// Governing contract: .generated/structure/docs.json

const INTERNAL = "apps/docs/src/internal";

/** @type {{ file: string, from: string, to: string, note: string, all?: boolean }[]} */
export const fixups = [
  // ---- CI filters: apps/** already covers the internal documents ------------------------------------------------
  {
    file: ".github/workflows/backend.yml",
    from: "      - apps/**\n      - docs/**\n",
    to: "      - apps/**\n",
    note: "the push filter: apps/** covers apps/docs/src/internal",
  },
  {
    file: ".github/workflows/seed-coverage.yml",
    from: "      - apps/**\n      - docs/**\n",
    to: "      - apps/**\n",
    note: "the pull request filter: apps/** covers apps/docs/src/internal",
  },
  {
    file: "services/runway.yaml",
    from: "    - apps/**\n    - docs/**\n",
    to: "    - apps/**\n",
    note: "paths.extra copies backend.yml's push filter, which loses docs/** above",
  },
  {
    file: "services/runway.yaml",
    from: "apps/**, docs/**, tools/**",
    to: "apps/**, tools/**",
    note: "the notes quote backend.yml's filter",
    all: true,
  },
  {
    file: "services/runway.yaml",
    from: "backend.yml's push paths include apps/** and docs/**,",
    to: "backend.yml's push paths include apps/** (the internal documents under apps/docs/src/internal with it),",
    note: "the notes quote backend.yml's filter",
  },
  {
    file: "services/runway.yaml",
    from: "(apps/**, docs/**, tests/**, tools/**",
    to: "(apps/**, tests/**, tools/**",
    note: "the notes quote backend.yml's filter",
  },
  {
    file: "services/runway.yaml",
    from: "for every change under apps/, docs/, tests/,",
    to: "for every change under apps/, tests/,",
    note: "the notes quote backend.yml's filter",
  },
  {
    file: ".github/workflows/previews.yml",
    from: "'^(docs/|\\.claude/)|\\.md$'",
    to: `'^(${INTERNAL}/|\\.claude/)|\\.md$'`,
    note: "a change to the internal documents alone still needs no console preview",
  },
  {
    file: ".github/workflows/frontends.yml",
    from: "      - apps/docs/**\n      - apps/ops/**\n",
    to: `      - apps/docs/**\n      - "!${INTERNAL}/**"\n      - apps/ops/**\n`,
    note: "an internal document is not part of the Help Centre: editing one deploys nothing",
  },
  {
    file: "packages/academorix/cli/src/scripts/ci/changed-files.script.mjs",
    from: ".github/**, ci/**, docs/** data or a root manifest,",
    to: ".github/**, ci/** or a root manifest,",
    note: "the internal documents sit in the apps/docs workspace now, which turbo maps",
  },
  {
    file: "apps/landing/scripts/legal-record-private.test.mjs",
    from: "(CI path filters on docs/** only trigger runs)",
    to: `(CI path filters on ${INTERNAL}/** only trigger runs)`,
    note: "comment: the legal folders' new home",
  },
  // ---- agent rules ------------------------------------------------------------------------------------------------
  {
    file: ".agents/claude/agents/console-builder.md",
    from: "`docs/**`",
    to: `\`${INTERNAL}/**\``,
    note: "the folder a console builder never edits",
  },
  {
    file: ".claude/agents/console-builder.md",
    from: "`docs/**`",
    to: `\`${INTERNAL}/**\``,
    note: "the generated copy of .agents/claude/agents/console-builder.md",
  },
  // ---- the standard and the overviews that say where documents live ----------------------------------------------
  {
    file: "README.md",
    from: "| `docs/`               | standards (",
    to: `| \`${INTERNAL}/\` | internal documents, never built into the Help Centre: standards (`,
    note: "the root overview table",
  },
  {
    file: "README.md",
    from: "), ADRs, specs, plans, runbooks ",
    to: "), ADRs, specs, runbooks, policies ",
    note: "the root overview table: plans live in Linear",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: "Moves: `REMAINING-TASKS.md` to `cbc6fc6270:docs/history/` (Linear is the work list);",
    to: "Moves: `REMAINING-TASKS.md` goes (Linear is the work list; git keeps the history);",
    note: "section 1: the history folder is gone",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: "`tools/`, `infra/`, `docs/`, `assets/`,",
    to: "`tools/`, `infra/`, `assets/`,",
    note: "section 1: no root docs/ folder",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: "| Internal documents | `docs/` with fixed folders: `adr/`, `standards/`, `runbooks/`, `plans/`, `specs/`, `product/` (design, sales), `policies/` (legal, privacy), `history/` (reviews, audits, trains, old lists). No loose files. One `release/` folder (`releases/` merges into it). |\n| The public help site | `apps/docs`. Internal documents never go there. |",
    to: `| Internal documents | \`${INTERNAL}/\`, the internal collection of \`apps/docs\` (Window B, ACA-2841), with fixed folders: \`adr/\`, \`standards/\`, \`runbooks/\`, \`specs/\`, \`security/\`, \`product/\` (design, sales), \`policies/\` (legal, privacy, DPIAs), \`release/\`. No loose files. Plans live in Linear and history in git (\`docs/plans\` and \`docs/history\` were deleted). |\n| The public help site | \`apps/docs\`: the public collection is \`apps/docs/content/docs\`. The public build excludes the internal collection; \`apps/docs/scripts/check-public-build.mjs\` fails the build if any internal document reaches it. |`,
    note: "section 8: the homes of documents",
  },
  {
    file: `${INTERNAL}/standards/repository.md`,
    from: "docs/                 adr/, standards/, plans/",
    to: `${INTERNAL}/  adr/, standards/, runbooks/, specs/ (internal documents)`,
    note: "the layout block",
  },
  {
    file: `${INTERNAL}/runbooks/ci.md`,
    from: "`services/`, `packages/`, `apps/`, `docs/`, `tools/`,",
    to: "`services/`, `packages/`, `apps/` (with the internal documents), `tools/`,",
    note: "backend.yml's filter",
  },
  {
    file: `${INTERNAL}/policies/legal/company-facts.md`,
    from: "Dated records under `docs/` (outside",
    to: `Dated records under \`${INTERNAL}/\` (outside`,
    note: "where dated records live now",
  },
  {
    file: "packages/academorix/cli/src/scripts/structure/repo-layout-check.script.mjs",
    from: '"REMAINING-TASKS.md": "moves to cbc6fc6270:docs/history/ (section 1)",',
    to: '"REMAINING-TASKS.md": "goes: Linear is the work list and git keeps the history (section 1)",',
    note: "the hint followed the standard's section 1",
  },
  {
    file: "packages/academorix/cli/__tests__/structure/repo-layout-check.test.mjs",
    from: ".message, /docs\\/history/);",
    to: ".message, /Linear is the work list/);",
    note: "the hint's test",
  },
  // ---- the Help Centre: the internal collection never reaches the public build -----------------------------------
  {
    file: "apps/docs/AGENTS.md",
    from: "The root `AGENTS.md` rules apply here; for the look, `apps/docs/src/internal/standards/ui.md`.\n",
    to: "The root `AGENTS.md` rules apply here; for the look, `apps/docs/src/internal/standards/ui.md`.\n\nInternal documents (ADRs, runbooks, security, policies, DPIAs, specs, standards) live in `src/internal/` (index:\n`src/internal/README.md`). Nothing in the site imports them, `source.config.ts` builds only `content/docs/`, and\n`scripts/check-public-build.mjs` fails `pnpm build` when one of them reaches the output. Never link a public article\nto one.\n",
    note: "the unit guide names the internal collection",
  },
  {
    file: "apps/docs/package.json",
    from: '"build": "next build",',
    to: '"build": "next build && node scripts/check-public-build.mjs",',
    note: "every build proves the exclusion",
  },
  {
    file: "apps/docs/next.config.mjs",
    from: '  transpilePackages: ["@academorix/brand"],\n',
    to: '  transpilePackages: ["@academorix/brand"],\n  // The internal documents (src/internal) never ship: no server bundle traces them.\n  outputFileTracingExcludes: { "*": ["./src/internal/**"] },\n',
    note: "the internal folder stays out of every traced bundle",
  },
  {
    file: "apps/docs/styles/globals.css",
    from: '@source not "../.source";\n',
    to: '@source not "../.source";\n/* The internal documents (src/internal) are never part of the site, not even as class names. */\n@source not "../src/internal";\n',
    note: "Tailwind does not scan the internal collection",
  },
  {
    file: "apps/docs/turbo.jsonc",
    from: '      "dependsOn": ["^build"],\n      "outputs": [".next/**", "!.next/cache/**", ".source/**"],\n',
    to: '      "dependsOn": ["^build"],\n      // An internal document is not an input of the site (scripts/check-public-build.mjs proves it is not in it).\n      "inputs": ["$TURBO_DEFAULT$", "!src/internal/**"],\n      "outputs": [".next/**", "!.next/cache/**", ".source/**"],\n',
    note: "editing an internal document does not rebuild the Help Centre",
  },
];
