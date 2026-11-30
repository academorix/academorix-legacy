# @academorix/cli — agent rules

- Every repo tool is a command here: `academorix <group> <command>`. A new script is a new file under
  `src/core/commands/<group>/<name>.command.mjs` plus one line in `src/core/commands/index.mjs`. No loose scripts.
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
- Proof rule for every move: no behaviour change. The API inventory and the generated client stay
  unchanged and imports resolve.
- Commands never read `.env*`, keys or tokens, never print a secret and never push or force.
- Tests live in `__tests__/`, mirroring `src/`, and run with `node --test`.
- Names: lowercase kebab-case; files are `<name>.<kind>.mjs` (`command`, `function`, `config`, `contract`).

## PII

None. The CLI handles file paths and repo metadata only.
