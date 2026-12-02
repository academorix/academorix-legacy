# @academorix/cli — agent rules

- Every repo tool is a command here: `academorix <group> <command>`. A new script is a new file under
  `src/core/commands/<group>/<name>.command.mjs` plus one line in `src/core/commands/index.mjs`. No loose scripts.
- **No root scripts (ACA-2999).** The root `package.json` holds only the standard entry points (`academorix`, `dev`, `build`,
  `typecheck`, `test`, `lint`, `format`, `verify`, `prepare`) and the few aliases a gate file (`.github/**`, `lefthook.yml`, the box
  gate scripts) still calls by name: `config/root-scripts.config.mjs` lists them, each exactly `pnpm academorix <command>`.
  `academorix check root-scripts` fails on any other script and on an alias no gate file calls any more; it runs inside
  `academorix verify`. The old names still work as `academorix <old:name>` through `config/legacy-scripts.config.mjs`, so add
  a command's old name there only when a script of that name existed.
- Plain Node ESM, no build step: CI and the build box run it from a checkout. Use `node:` built-ins;
  the only dependency is `yaml` (the agents sync reads .agents YAML).
- **Structure commands** (`academorix structure <area>`) follow one protocol, `runStructure()` in
  `src/core/functions/structure-plan.function.mjs`: `--plan` writes the reviewable map to
  `.generated/structure/<area>.json` (committed), `--apply` applies that map and is idempotent (a
  second run changes nothing), `--check` fails while the tree differs from the map. A newer base is
  handled with `--apply --replan`. Moves use `git mv` through the move engine
  (`packages/academorix/cli/src/core/structure/functions/move-engine.function.mjs`), never `fs.rename`.
- **`structure check --strict` is the layout gate** (blocking in `ci.yml`): it reads zero on the tree. Its rules live in
  `src/core/structure/layout-*.function.mjs` and `stale-paths.function.mjs`, its lists (what a unit root and its `src/` may hold, the
  framework-required names, the kind folders, the owner moves) in `src/config/structure/layout-rules.config.mjs`. A new exception is
  one reviewed line in that config plus a row in `apps/academorix/docs/src/internal/standards/repo-layout.md`; never a rule bent in code. A move command that moves a
  path also adds it to the moved paths the `stale-path` rule reads (the window path map, the plan JSON, or `OWNER_MOVES`).
- **The apps restructure is replayable.** Every one-off pass is recorded in
  `src/config/structure/apps-layout.json`: `rules`, `fixups` (exact text, written against what the engine leaves
  before the formatter runs) and `regenerate` steps (a generated file a move makes stale, rebuilt by its own tool).
  The hand-written unit files of an app (AGENTS.md, CHANGELOG.md, README.md, turbo.jsonc: files the standard asks for that a move
  does not make) are its `authored` list: the tip owns them and the replay lays them over the base.
  No hand edit stays outside it. `structure apps-replay --base <commit>` replays `--apply` on a scratch clone of the
  base and exits 1 unless the result equals the tip byte for byte; run it after any change to the layout or the engine.
  A layout change that sends an already moved file on is planned with `structure apps --plan --app <name> --from <base>`
  (that app's moves are re-planned from the base commit's files, so every move still runs from the base path to the final one).
- **The Window B m1 replay is recorded.** Every edit made by hand when the area tips were combined sits in
  `src/config/structure/codemods/replay/m1-replay.json`, per area and replay step (`at`): exact text (`{ file, from, to }`;
  a `from` that is the ours side of a conflict block resolves that block), recorded results by content hash
  (`{ file, blob }`), deletions, and `resolve` rules that take one side of every block under a path.
  `structure replay --area <area> [--step <step>]` applies them (idempotent; `--check` writes nothing and fails while one is
  pending or no longer fits), so a replay never waits for a person to resolve a recorded spot again.
  `structure replay --onto <commit> --from <a> --to <b>` carries a development range onto the restructured tree: the move map
  is git's rename detection from `<a>` (copies of one file paired by their paths), a new file goes where its folder's files
  went, each file merges three-way with development's side winning a line both changed (listed in `--report`; a JSON key
  the restructure deleted stays deleted), the rewriter re-points what the carried lines name (specifiers, the climb to the
  root and paths joined to it, file and folder URLs, registry strings, repo paths of moved files and folders), and the run
  fails while a carried file lacks development's lines, a line it brought names a stale path, or a line development removed
  is still in a file the restructure made. `--record <file>` adds the edits no move map derives: the `transplant` area of
  a replay record (`src/config/structure/codemods/replay/m1-transplant.json` for m1), each with its `why`, made on
  development's side before the merge and on the result after it, plus `verbatimPaths` (files whose repo paths are fixture
  data, left as development wrote them).
- Proof rule for every move: no behaviour change. The API inventory and the generated client stay
  unchanged and imports resolve.
- Commands never read `.env*`, keys or tokens, never print a secret and never push or force.
- Tests live in `__tests__/`, mirroring `src/`, and run with `node --test`.
- Names: lowercase kebab-case; files are `<name>.<kind>.mjs` (`command`, `function`, `config`, `contract`).

## PII

None. The CLI handles file paths and repo metadata only.
