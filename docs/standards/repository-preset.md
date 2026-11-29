# Repository standard

Adopted 16 Nov 2026 by owner decision: this repository follows the Stackra **neutral** preset (root layout, hooks, catalogs, members), not the Stackra programming model. Source: Stackra `repo-checks` (`LAYOUT_TEMPLATES`, ADR 0526 and 0528), `.agents/rules/*` and `lefthook.yml` in figentra/stackra.

Rules: only the root entries of the template, plus those declared in `package.json` `stackra.layout.allow` with a reason; every version in `pnpm-workspace.yaml` catalogs (`catalogMode: strict`); hooks pre-commit (oxfmt, oxlint, gitleaks) and commit-msg (commitlint), nothing heavy in git hooks; gitleaks and commitlint fail closed (a missing tool refuses the commit; CTO ruling 28 Nov, `tools/scripts/hooks-fail-closed.test.mjs`); tools pinned in `mise.toml`.

**Declared differences (each owner-approved or pending):** Encore.ts services use `encore.dev` directly (the legacy repo is not rebuilt on `stackra gen`); HeroUI Pro in console and mobile (own licence token); root `tests/` (cross-app Playwright journeys); root `tsconfig.base.json` (Expo, Encore and Vite members need per-package options until role presets are verified); `ci/`, `policy/`, `infra/` and `figentra.yaml` (this repo's platform gates and AWS code).
