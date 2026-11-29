# State of the repository

Updated 2026-11-16 (build box, branch `chore/standardize-2026-11-16`). This file is the repo's current state and agent index (Stackra neutral template).

- **Product:** Academorix (pilot academy Oryx). pnpm 12.16.1 + Turborepo monorepo: `apps/*`, `services` (Encore.ts), `workers/*`, `packages/*`.
- **Standard:** the Stackra neutral preset (root layout, hooks, catalogs). Declared differences: Encore.ts services, HeroUI Pro, root `tests/`, `tsconfig.base.json` (see `package.json` `stackra.layout.allow` and `docs/standards/repository-preset.md`).
- **Versions:** every dependency version lives in `pnpm-workspace.yaml` (`catalog:` / `catalog:<name>`); `pnpm catalog:check` fails otherwise.
- **Where work stands:** `docs/history/REMAINING-TASKS.md`. **Rules for agents:** `AGENTS.md`. **Build box, lanes, checks:** the build lane's hand-overs.
