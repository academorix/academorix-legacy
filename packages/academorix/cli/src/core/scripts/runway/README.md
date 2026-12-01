# packages/academorix/cli/src/core/scripts/runway

The one tool CI is meant to call (`plan`, `check`, `shadow`, `secrets-check`, later `build` and `deploy` through drivers). It reads the
root `runway.yaml` (what the whole project needs) and the `runway.yaml` beside every deployable unit, and works out what changed and what
would deploy. **It is in shadow mode: it reports and deploys nothing.** The real deploys are still `backend.yml`, `frontends.yml` and the
other workflows until the switches (design, section 11, step 5).

- Design: `cbc6fc6270:docs/plans/runway-standard-design-2026-11-17.md`. First build: `cbc6fc6270:docs/plans/deploy-units-2026-11-16.md`.
- Schemas: `packages/academorix/cli/src/config/runway/runway.root.schema.json`, `runway.v2.schema.json` (units), `runway.schema.json` (version 1 units, until migrated).
- Entry point: `pnpm academorix runway <command>`. Older entry points keep working: `packages/academorix/cli/src/core/scripts/check/check-runway.script.mjs`, `packages/academorix/cli/src/core/scripts/ci/deploy-plan.script.mjs`.
- Modules: `packages/academorix/cli/src/core/runway/functions/runway-lib.function.mjs` (files, schema validator, globs), `packages/academorix/cli/src/core/scripts/check/check-runway.script.mjs` (version 1 rules and the rule loader),
  `packages/academorix/cli/src/core/scripts/ci/deploy-plan.script.mjs` (the collector), and here in `src/`: `rules.mjs` (account, region and data class, needs, image pins, managed
  services), `derive.mjs` (the workspace dependency graph that replaces hand-written trigger lists), `shadow.mjs`, `secrets.mjs`.
- Tests sit in `tools/ci/*.test.mjs` so `pnpm academorix test ci` runs them.
- Not a Stackra Runway: a reduced tool of our own that borrows the file name and the `secrets` / `health` / `environments` shape.

Why `src/` and `bin/` are here and not in `tools/ci/`: the tool has more than one command and is meant to be called by CI as a whole; the three
files of the first build stay where they are until a mechanical move, so their paths (used by `deploy-plan.yml`) do not change.
