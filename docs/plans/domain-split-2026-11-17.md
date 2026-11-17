# Splitting @academorix/domain by folder (F25)

Date: 2026-11-17. Item F25 of `docs/plans/platform-foundations-2026-11-16.md`. Decisions: ADR 0048 section 5 and ADR 0051 decision 2.
State: **tool and map built and proven by a dry run; the move is not applied on this branch.**

## What was decided, and what was defaulted

Defaulted (owner away, lane recommendation): the codemod and the move map are built and proven here, and the
move itself is **not** applied on this branch. Six lanes edit files under `packages/academorix/domain/src`
today, and a move of 158 files would conflict with every one of them. The build lane applies it at a merge point,
with one command, then every lane rebases onto the result.

One naming deviation: the brief asked for `tools/scripts/codemods/move.mjs`, but that file already exists. It is
the general ADR 0010 mover (any file or folder, any package) and other documents point at it, so it is left
untouched. The domain split lives next to it as `tools/scripts/codemods/move-domain.mjs`. It is a separate tool
because it must also keep `src/index.ts` exporting every public name, check that, rewrite the package's
`exports` and tsdown entries, and run on an in-memory tree for its tests.

## The files

- `tools/scripts/codemods/move-domain.mjs`: the codemod. `--dry-run` is the default and writes nothing.
- `tools/scripts/codemods/move-domain.test.mjs`: `node:test` on an in-memory fixture package (not run on the box; the check lane runs it).
- `tools/scripts/data/domain-move-map.json`: the move map, one entry per file, plus a note for each new folder.

## How the tool works

1. Reads the map: each top-level file of `src/` and its new path under `src/`. `src/index.ts` and `src/domain.test.ts` stay.
2. Rewrites, in every tracked text file:
   - each relative specifier in a quoted string (`import`, `export … from`, `import()`, `vi.mock`, `require`), resolved against the old tree and rebuilt from the file's new place;
   - `@academorix/domain/src/<path>` deep imports and `academorix/domain/src/<path>` repository paths (scripts, workers, READMEs, config);
   - `${DIR}/file.ts` templates in a file that declares `const DIR = ".../domain/src"`;
   - the domain package's `package.json` `exports` (`src/` and `dist/` forms) and its tsdown entries: only `./integrations` moves, to `src/connectors/integrations.ts` and `dist/connectors/integrations.*`;
   - bare `name.ts` mentions in the package's `AGENTS.md` and `README.md`;
   - relative links and backtick paths in Markdown.
3. Leaves history documents alone (`docs/adr/`, `docs/plans/`, `.claude/`, `REMAINING-TASKS.md`, `CHANGELOG.md`): they keep the path they were written with.
4. Writes a README for each new folder (its note from the map plus a managed block listing what moved in), adds the same block to the existing folders that receive a file, and adds a managed folder table to the package README. Blocks are replaced on a second run, never duplicated.
5. `src/index.ts` keeps one `export * from` per module in its old order; only the specifiers change. The public import `@academorix/domain` and the subpaths `@academorix/domain/ids` and `@academorix/domain/integrations` do not change for any consumer.
6. Proofs before anything is written (`blockers()`; `--apply` refuses to run if any is non-empty): the map is valid (sources exist, targets free and unique, extensions kept, no move onto an index file, every new folder has a note); the static set of names exported from each entry point is identical before and after; every specifier the tool wrote resolves to the file intended; no specifier that resolved before resolves nowhere now.
7. `--apply` runs `git mv` for every file (history follows), then writes the rewritten files. The dry run exits 1 when there is a blocker.

Commands:

```
node tools/scripts/codemods/move-domain.mjs                 # dry run, text
node tools/scripts/codemods/move-domain.mjs --markdown      # dry run, the summary below
node tools/scripts/codemods/move-domain.mjs --json          # dry run, everything
node tools/scripts/codemods/move-domain.mjs --apply         # the move
node tools/scripts/codemods/move-domain.mjs --map <file>    # another map
```

## The map

86 source files and 72 test files move (158 in all). A test goes to the folder of the module it tests; tests that
test the whole package or a folder (`competition.test.ts`, `development.test.ts`, `goals.test.ts`, `shares.test.ts`)
go to the matching folder, and `domain.test.ts` stays at the top with `index.ts`. The full map is
`tools/scripts/data/domain-move-map.json`. The grouping follows ADR 0048 section 5 step 1: core first, then the
subjects the existing folder notes already use. Eighteen folders are new; four existing folders (`commerce`,
`scheduling`, `development`, `competition`) receive files that clearly belong to them.

| Folder | New or existing | Source files that move in | Tests |
| --- | --- | --- | --- |
| `academy/` | new | `custom-attributes`, `seasons`, `structure` | 3 |
| `accounts/` | new | `entities`, `organizations`, `signin-realm`, `signup` | 4 |
| `ai/` | new | `ai-credits`, `ai-hints`, `ai-permissions`, `ai-provider-status`, `ai-top-ups`, `assistant-ask`, `assistant-blocks`, `assistant`, `guide-anchors`, `guide-plan`, `ui-actions`, `ui-routes` | 9 |
| `avatars/` | new | `avatar-builder`, `avatar-config`, `avatar-seasons`, `avatars`, `brand-contrast`, `default-avatars`, `role-avatars`, `staff-photos` | 8 |
| `cards/` | new | `card-config`, `card-settings`, `card-specials`, `player-card` | 2 |
| `commerce/` | existing | `resident-pricing` | 1 |
| `competition/` | existing | (tests only) | 1 |
| `connectors/` | new | `integrations`, `wearables` | 2 |
| `core/` | new | `actor`, `billing`, `cities`, `data-regions`, `ids`, `records`, `risk`, `scopes`, `sport-illustrations`, `sports`, `tenancy` | 7 |
| `development/` | existing | `coach-insights` | 4 |
| `errors/` | new | `error-code-shape`, `error-codes-academy-care`, `error-codes-platform`, `error-codes-services`, `error-codes` | 0 |
| `growth/` | new | `marketing`, `referrals` | 2 |
| `imports/` | new | `guardian-import`, `history-import`, `staff-import`, `team-import` | 4 |
| `notifications/` | new | `channel-router`, `gap-intents`, `notification-policy`, `notifications`, `pilot-intents` | 6 |
| `onboarding/` | new | `journey-engine`, `onboarding-guide`, `onboarding` | 3 |
| `people/` | new | `athlete-drafts`, `athletes`, `people`, `staff-assignments` | 2 |
| `platform/` | new | `background-jobs`, `search`, `short-links` | 3 |
| `platform-billing/` | new | `academy-plans`, `founding-offers`, `organization-billing`, `price-books`, `pricing-catalogue` | 5 |
| `scheduling/` | existing | `schedule` | 0 |
| `sport-rules/` | new | `belts`, `swim` | 0 |
| `ui/` | new | `app-icons`, `dashboard-layouts`, `dismissals`, `table-layouts` | 4 |
| `website/` | new | `site-v2`, `site` | 2 |

Folder names are plain nouns on purpose (a later step may turn each into a module package, ADR 0048 proposes
`@academorix/module-<name>`; naming stays open there).

## Dry run on the current tree (2026-11-17, branch claude/platform-foundations-c7c5a4)

Command: `node tools/scripts/codemods/move-domain.mjs --markdown`. It took about one second and wrote nothing.

- files moved: 158
- files rewritten: 226 (461 specifiers and paths)
- names that would stop being exported: **0**
- names added to an entry point: 0
- specifiers rewritten to the wrong file: 0
- specifiers broken by the move: 0
- problems in the map: 0

#### Entry points (names exported before and after)

- packages/academorix/domain/src/generated/id-types.ts: 243 -> 243
- packages/academorix/domain/src/index.ts: 4147 -> 4147
- packages/academorix/domain/src/integrations.ts: 14 -> 14

#### Files per destination folder

- academy/: 6
- accounts/: 8
- ai/: 21
- avatars/: 16
- cards/: 6
- commerce/: 2
- competition/: 1
- connectors/: 4
- core/: 18
- development/: 5
- errors/: 5
- growth/: 4
- imports/: 8
- notifications/: 11
- onboarding/: 6
- people/: 6
- platform/: 6
- platform-billing/: 10
- scheduling/: 1
- sport-rules/: 2
- ui/: 8
- website/: 4

#### Rewritten per workspace

- apps/console: 2 files, 2 specifiers
- apps/web: 3 files, 7 specifiers
- docs: 12 files, 16 specifiers
- packages/academorix/domain: 205 files, 427 specifiers
- tests: 1 files, 2 specifiers
- tools: 3 files, 7 specifiers

#### Folder imports and cycles (non-test files, after the move)

- distinct folder-to-folder imports: 106
- groups of folders that import each other: 1
  - 13 folders: academy, accounts, ai, avatars, cards, competition, core, development, generated, people, scheduling, studio, video
- folders that core imports from: academy (1), accounts (1), ai (1), cards (1), competition (1), development (1), studio (3), video (1)

#### Needs a human (a path built from the bare source folder)

- none

#### Left alone on purpose (history documents that still name an old path)

- 11 file(s)


Reading the numbers:

- Outside the package, the move rewrites only 2 console files, 3 web files, 1 e2e file, 3 tool scripts and 12 documents. The 1,463 importers of `@academorix/domain` are not among them: they import the package name, which does not change.
- Entry point `src/integrations.ts` is reported under its old path; after the move it is `src/connectors/integrations.ts`.
- The name count is a static count (declarations, `export *`, named re-exports, renames). It is a tripwire, not a proof; the typecheck below is the proof.

## Risks

1. **Six lanes edit these files now.** Apply at a merge point with a clean tree; every other lane then rebases. Git follows the renames (files keep most of their content), but a lane with unmerged edits to an old path should merge or rebase first. New top-level files other lanes add after the map was made are listed under "Top-level files not in the map" and simply stay at the top until added to the map.
2. **A file and a folder with one name.** Several folders share a name with a module that moves into them (`people/people.ts`, `onboarding/onboarding.ts`, `notifications/notifications.ts`, `avatars/avatars.ts`). That is allowed; the proof checks that every rewritten specifier resolves to the intended file. A hand-written extensionless import of the old name in code the tool cannot see would fail loudly at typecheck.
3. **Paths the tool cannot see.** Paths built from pieces (`join(root, "packages", …)`) or templates other than `${DIR}/file`. The tool prints every line that still names the bare source folder under "Needs a human" (none today). After the move, also search the repository for `domain/src/` followed by a file name with no folder (for example `git grep -nE "domain/src/[a-z0-9-]+(\.test)?\.ts"`) and read any hit that names an old top-level file.
4. **Build output.** tsdown is unbundled and mirrors folders, so `dist/` gains folders and `./integrations` points at `dist/connectors/integrations.*`. Build the package and check that file exists; check that `@academorix/domain/integrations` still resolves from `apps/console`.
5. **Folder cycles.** Today 13 folders import each other (listed above), and `core` imports types from `academy`, `accounts`, `ai`, `cards`, `competition`, `development`, `studio` and `video` (`sports.ts` reads the per-sport configs; `scopes.ts` reads academy structure). They are file-level acyclic, so a move is safe, but they must be settled before any folder becomes its own package (ADR 0048 section 5 step 1). The dry run prints this list so the work can be tracked.
6. **Formatting.** Longer specifiers can push a line past the print width. Run `pnpm exec oxfmt` on the changed files (or `pnpm --filter @academorix/domain format` plus the other touched workspaces) in the same commit.
7. **Generated files.** `generated/id-types.ts` (header path) and `generated/guide-manifest.ts` (import path) are rewritten by the tool; their generators read the new paths from the rewritten scripts. Their `--check` must pass, which proves both agree.
8. **Bundle size.** The barrel is unchanged (same `export *` lines, same order, `sideEffects: false`), so no change is expected. Prove it, because the console budget is locked and Metro shakes barrels less well than Vite.
9. **History documents** that name an old path (11 files) are left on purpose.
10. **Structure inventory.** `pnpm structure:inventory` counts files per folder, so its counts change legitimately; the API inventory must not.

## The command for the build lane

At a merge point, on a clean tree with every lane's work merged:

```
cd <worktree>
node tools/scripts/codemods/move-domain.mjs                       # dry run: exit 0 and "Blockers" absent
node tools/scripts/codemods/move-domain.mjs --apply               # git mv of 158 files, 226 files rewritten
pnpm exec oxfmt $(git diff --name-only HEAD | grep -E '\.(ts|tsx|mjs|json|md)$')
git add -A packages/academorix/domain apps tools docs tests && git commit -m "refactor(domain): split @academorix/domain by folder (F25)"
```

If the dry run lists new top-level files, add them to `tools/scripts/data/domain-move-map.json` first, or leave them.

## The proof to run after

All of these, and the move is not merged unless every one is green:

1. `pnpm typecheck` (turbo, every workspace) and `pnpm --filter @academorix/backend typecheck`: the error count is the same as before the move.
2. Tests of every workspace: `pnpm --filter @academorix/domain test`, the services suite, the console and web tests, and `node --test tools/scripts/codemods/move-domain.test.mjs`.
3. Generated client identical: `pnpm gen:client:check`, `pnpm gen:contract:check`, `pnpm gen:hooks:check`, `pnpm settings:gen:check`.
4. Inventory unchanged: `pnpm api:inventory` output identical to the one from before the move, `pnpm api:catalogue:check`, `pnpm api:services:check`, `node tools/scripts/api-compat.mjs --base HEAD` reports nothing.
5. Generated domain files: `pnpm ids:types:check`, `pnpm guides:check`, `pnpm addons:facts:check`.
6. Build and bundles: `pnpm --filter @academorix/domain build` (and `dist/connectors/integrations.mjs` exists), `pnpm --filter @academorix/console build`, `pnpm budget:console` with a size no larger than before, and the mobile bundle measured before and after (ADR 0048 risk 4).
7. `pnpm lint` (oxlint `import/no-cycle` stays an error) and `pnpm format:check`.
8. `node tools/scripts/repo-check.mjs --limit=2` shows no new finding.

After the move the map has done its job: every source it names is gone from the top of `src/`, so a second run reports the map's sources as missing. Archive the map and the tool's plan row then.

## Not done here

- The move itself (defaulted, see the top).
- Per-folder `index.ts` barrels and per-folder packages (ADR 0048 steps 2 and 3): the folder move is the first half of step 2 only.
- The folder notes that F28 will generate: this tool writes only a short managed block and a note per new folder.
