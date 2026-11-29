# Academorix

A multi-tenant sports-academy platform: one Encore.ts backend, a family / coach / athlete mobile app,
an academy console, an operator console, public sites and a marketing site. pnpm + Turborepo monorepo.

Read [`AGENTS.md`](AGENTS.md) (the rules every change follows) first; open work lives in Linear;
[`CONTRIBUTING.md`](CONTRIBUTING.md) covers branches and commits.

| Folder                | What it holds                                                                                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `services/`           | the backend, one Encore.ts application (`@academorix/backend`): [`services/README.md`](services/README.md) is its document (layout, run it, conventions, secrets) |
| `apps/`               | `console` (academy console, desktop through Tauri), `mobile` (Expo), `operator` (staff console), `oversight`, `sites` (academy public sites), `web` and `studio` (marketing site and its Sanity Studio), `docs` (Help Centre), `pitch` |
| `workers/`            | `video-analysis`, the batch worker for match video                                                                                                             |
| `packages/academorix` | product packages: `api` (the contract and typed client), `domain`, `brand`, `emails`, `footbar`, `oversight-api`, `venue`                                       |
| `packages/figentra`   | generic packages: `db`, `iam`, `audit`, `identity`, `tenancy`, `settings`, `theming` and others                                                                |
| `docs/adr/` | the architecture decision records, cited by path from code, AGENTS.md files and Linear |
| `apps/docs/src/internal/` | internal documents, never built into the Help Centre: standards (`apps/docs/src/internal/standards/ui.md`, `apps/docs/src/internal/standards/repository-preset.md`), specs, runbooks, policies                                                        |
| `tools/`, `ci/`       | scripts, bots and the CI pipeline                                                                                                                              |
| `infra/`, `tests/`    | infrastructure code; end-to-end tests                                                                                                                          |

Check the whole repository with `pnpm verify`; the app's typecheck is
`pnpm --filter @academorix/mobile typecheck` (`AGENTS.md` "Verify").
