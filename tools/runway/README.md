# tools/runway

The one tool CI is meant to call (`plan`, `check`, `shadow`, `secrets-check`, later `build` and `deploy` through drivers). It reads the
root `runway.yaml` (what the whole project needs) and the `runway.yaml` beside every deployable unit, and works out what changed and what
would deploy. **It is in shadow mode: it reports and deploys nothing.** The real deploys are still `backend.yml`, `frontends.yml` and the
other workflows until the switches (design, section 11, step 5).

- Design: `docs/plans/runway-standard-design-2026-11-17.md`. First build: `docs/plans/deploy-units-2026-11-16.md`.
- Schemas: `ci/schemas/runway.root.schema.json`, `runway.v2.schema.json` (units), `runway.schema.json` (version 1 units, until migrated).
- Entry point: `node tools/runway/bin/runway.mjs <command>`. Older entry points keep working: `ci/scripts/check-runway.mjs`, `ci/scripts/deploy-plan.mjs`.
- Modules: `ci/scripts/runway-lib.mjs` (files, schema validator, globs), `ci/scripts/check-runway.mjs` (version 1 rules and the rule loader),
  `ci/scripts/deploy-plan.mjs` (the collector), and here in `src/`: `rules.mjs` (account, region and data class, needs, image pins, managed
  services), `derive.mjs` (the workspace dependency graph that replaces hand-written trigger lists), `shadow.mjs`, `secrets.mjs`.
- Tests sit in `ci/scripts/*.test.mjs` so `pnpm ci:scripts:test` runs them.
- Not a Stackra Runway: a reduced tool of our own that borrows the file name and the `secrets` / `health` / `environments` shape.

Why `src/` and `bin/` are here and not in `ci/scripts/`: the tool has more than one command and is meant to be called by CI as a whole; the three
files of the first build stay where they are until a mechanical move, so their paths (used by `deploy-plan.yml`) do not change.
