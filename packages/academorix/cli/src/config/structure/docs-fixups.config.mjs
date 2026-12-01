// Academorix file contract:
// Purpose: the edits the generic reference rewrite of `academorix structure docs` cannot make: a glob or a prose line that names the whole docs/ folder (no single new home covers it), and the standard's own words about where documents live.
// Boundary: data only; each entry names its file by the path it has after the move and its `from` as the text reads after the rewrite; applied once (an entry whose `from` is gone is skipped, so a second run changes nothing). Where the first apply (the ADRs still at docs/adr) wrote a text that changes now, a second entry reads that text as the rewrite leaves it, so a replay on the tree from before the move and a run on the tree after the first apply end with the same bytes. The CI path filters on the root `docs/**` stay as they are: they match nothing once the folder is gone (every internal document, the ADRs included, sits under apps/**), and services/runway.yaml mirrors backend.yml's filter, so retiring them is a change of its own.
// Runtime: node
// Governing contract: .generated/structure/docs.json

const INTERNAL = "apps/academorix/docs/src/internal";
const REMOVED_AT = "cbc6fc6270";

/** Section 8 of the standard: where the internal documents live, the ADRs among them (no root docs folder). */
const INTERNAL_ROW = `| Internal documents | \`${INTERNAL}/\`, the internal collection of \`apps/academorix/docs\` (Window B, ACA-2841), with fixed folders: \`adr/\`, \`standards/\`, \`runbooks/\`, \`specs/\`, \`security/\`, \`product/\` (design, sales), \`policies/\` (legal, privacy, DPIAs), \`release/\`, \`api/\`, \`privacy/\`, \`guides/\`, \`integrations/\`, \`oversight/\`, \`blueprints/\`, \`domain-connect/\`. No loose files. The architecture decision records live in \`${INTERNAL}/adr/\` like every other internal document: there is no root docs folder. Plans live in Linear and history in git: the plans and history folders of the old root \`docs/\` were deleted (\`${REMOVED_AT}\` still holds them). |`;

/** The root README's row of the internal documents, up to the standards it names. */
const README_ROW = `| \`${INTERNAL}/\` | internal documents, never built into the Help Centre: the architecture decision records (\`adr/\`), standards (`;

/** @type {{ file: string, from: string, to: string, note: string, all?: boolean }[]} */
export const fixups = [
  // ---- kept files ----------------------------------------------------------------------------------------------------
  {
    file: `${INTERNAL}/product/community-word-lists/make.mjs`,
    from: 'const root = join(here, "..", "..", "..", "..");',
    to: 'const root = join(here, "..", "..", "..", "..", "..", "..");',
    note: "the word-list generator finds the repository root six folders up from its new home",
  },
  // ---- CI filters ----------------------------------------------------------------------------------------------------
  {
    file: ".github/workflows/previews.yml",
    from: "'^(docs/|\\.claude/)|\\.md$'",
    to: `'^(docs/|${INTERNAL}/|\\.claude/)|\\.md$'`,
    note: "a change to the internal documents alone still needs no console preview",
  },
  {
    file: ".github/workflows/frontends.yml",
    from: "      - apps/academorix/docs/**\n      - apps/academorix/ops/**\n",
    to: `      - apps/academorix/docs/**\n      - "!${INTERNAL}/**"\n      - apps/academorix/ops/**\n`,
    note: "an internal document is not part of the Help Centre: editing one deploys nothing",
  },
  {
    file: "apps/academorix/landing/scripts/__tests__/legal-record-private.test.mjs",
    from: "(CI path filters on docs/** only trigger runs)",
    to: `(CI path filters on ${INTERNAL}/** only trigger runs)`,
    note: "comment: the legal folders' new home",
  },
  // ---- agent rules ------------------------------------------------------------------------------------------------
  {
    file: ".agents/claude/agents/console-builder.md",
    from: "`docs/**`",
    to: `\`${INTERNAL}/**\``,
    note: "the folders a console builder never edits",
  },
  {
    file: ".agents/claude/agents/console-builder.md",
    from: `\`pnpm-lock.yaml\`, \`${INTERNAL}/adr/**\`, \`${INTERNAL}/**\``,
    to: `\`pnpm-lock.yaml\`, \`${INTERNAL}/**\``,
    note: "the rule as the first apply wrote it: the ADRs are internal documents now",
  },
  {
    file: ".claude/agents/console-builder.md",
    from: "`docs/**`",
    to: `\`${INTERNAL}/**\``,
    note: "the generated copy of .agents/claude/agents/console-builder.md",
  },
  {
    file: ".claude/agents/console-builder.md",
    from: `\`pnpm-lock.yaml\`, \`${INTERNAL}/adr/**\`, \`${INTERNAL}/**\``,
    to: `\`pnpm-lock.yaml\`, \`${INTERNAL}/**\``,
    note: "the generated copy, as the first apply wrote it",
  },
  // ---- the standard and the overviews that say where documents live ----------------------------------------------
  {
    file: "README.md",
    from: "| `docs/`               | standards (",
    to: README_ROW,
    note: "the root overview table: docs/ moved into apps/academorix/docs, the ADRs included",
  },
  {
    file: "README.md",
    from: `| \`${INTERNAL}/adr/\` | the architecture decision records, cited by path from code, AGENTS.md files and Linear |\n| \`${INTERNAL}/\` | internal documents, never built into the Help Centre: standards (`,
    to: README_ROW,
    note: "the root overview table as the first apply wrote it: the ADR row joins the internal one",
  },
  {
    file: "README.md",
    from: "), ADRs, specs, plans, runbooks ",
    to: "), specs, runbooks, policies ",
    note: "the root overview table: plans live in Linear, the ADRs lead the row",
  },
  {
    file: "apps/academorix/docs/AGENTS.md",
    from: `\`src/internal/README.md\`); the architecture decision records stay at \`${INTERNAL}/adr\`.`,
    to: "`src/internal/README.md`), the architecture decision records too (`src/internal/adr/`).",
    note: "the app's guide: the ADRs are internal documents",
  },
  {
    file: "apps/academorix/docs/README.md",
    from: `The architecture decision records are not here: they stay at \`${INTERNAL}/adr\`.`,
    to: "The architecture decision records are internal documents too, in `src/internal/adr/`.",
    note: "the app's README: the ADRs are internal documents",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: "Moves: `REMAINING-TASKS.md` to `cbc6fc6270:docs/history/` (Linear is the work list);",
    to: "Moves: `REMAINING-TASKS.md` goes (Linear is the work list; git keeps the history);",
    note: "section 1: the history folder is gone",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: "`tools/`, `infra/`, `docs/`, `assets/`, `.agents/`,\n`.claude/`, `.github/`. Nothing else.",
    to: `\`tools/\`, \`infra/\`, \`assets/\`, \`.agents/\`,\n\`.claude/\`, \`.github/\`. Nothing else: there is no root docs folder (every document lives in \`${INTERNAL}/\`, section 8).`,
    note: "section 1: no root docs folder (the owner's rule, 30 Nov)",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: "| Internal documents | `docs/` with fixed folders: `adr/`, `standards/`, `runbooks/`, `plans/`, `specs/`, `product/` (design, sales), `policies/` (legal, privacy), `history/` (reviews, audits, trains, old lists). No loose files. One `release/` folder (`releases/` merges into it). |\n| The public help site | `apps/academorix/docs`. Internal documents never go there. |",
    to: `${INTERNAL_ROW}\n| The public help site | \`apps/academorix/docs\`: the public collection is \`apps/academorix/docs/src/content/docs\`. The public build excludes the internal collection; \`apps/academorix/docs/scripts/check-public-build.mjs\` fails the build if any internal document reaches it, and \`apps/academorix/docs/__tests__/public-pages.test.mjs\` fails if a page that is public today is lost. |`,
    note: "section 8: the homes of documents",
  },
  {
    file: `${INTERNAL}/standards/repo-layout.md`,
    from: `| Internal documents | \`${INTERNAL}/\`, the internal collection of \`apps/academorix/docs\` (Window B, ACA-2841), with fixed folders: \`standards/\`, \`runbooks/\`, \`specs/\`, \`security/\`, \`product/\` (design, sales), \`policies/\` (legal, privacy, DPIAs), \`release/\`, \`api/\`, \`privacy/\`, \`guides/\`, \`integrations/\`, \`oversight/\`, \`blueprints/\`, \`domain-connect/\`. No loose files. The architecture decision records are the one exception: they stay at \`${INTERNAL}/adr/\`, because code, AGENTS.md files and Linear cite them by that path. Plans live in Linear and history in git: the plans and history folders of the root \`docs/\` were deleted (\`${REMOVED_AT}\` still holds them). |`,
    to: INTERNAL_ROW,
    note: "section 8 as the first apply wrote it: the ADRs join the internal collection",
  },
  {
    file: `${INTERNAL}/standards/repository.md`,
    from: "docs/                 adr/, standards/, plans/",
    to: `${INTERNAL}/  adr/, standards/, runbooks/, specs/, policies/ (internal documents; no root docs folder)`,
    note: "the layout block",
  },
  {
    file: `${INTERNAL}/standards/repository.md`,
    from: `${INTERNAL}/adr/             architecture decision records (the only root docs folder)\n${INTERNAL}/  standards/, runbooks/, specs/, policies/ (internal documents)`,
    to: `${INTERNAL}/  adr/, standards/, runbooks/, specs/, policies/ (internal documents; no root docs folder)`,
    note: "the layout block as the first apply wrote it",
  },
  {
    file: `${INTERNAL}/policies/legal/company-facts.md`,
    from: "Dated records under `docs/` (outside",
    to: `Dated records under \`${INTERNAL}/\` (outside`,
    note: "where dated records live now",
  },
  {
    file: `${INTERNAL}/policies/legal/company-facts.md`,
    from: `Dated records under \`${INTERNAL}/\` and \`${INTERNAL}/adr/\` (outside`,
    to: `Dated records under \`${INTERNAL}/\` (outside`,
    note: "where dated records live, as the first apply wrote it",
  },
  {
    file: "packages/academorix/cli/src/core/scripts/structure/repo-layout-check.script.mjs",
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
  // ---- the secret scan ---------------------------------------------------------------------------------------------
  {
    file: "packages/academorix/domain/src/processors.ts",
    from: `"services/platform/identity/uae-pass.ts, services/platform/identity/secrets.ts, ${INTERNAL}/adr/0011",`,
    to: `"services/platform/identity/uae-pass.ts, ${INTERNAL}/adr/0011, services/platform/identity/secrets.ts",`,
    note: "the UAE PASS evidence lists ADR 0011 before secrets.ts, so the secret scan (gitleaks generic-api-key) does not read the longer ADR path as the value of a key",
  },
];
