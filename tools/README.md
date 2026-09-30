# tooling/

Repository machinery — **not a pnpm workspace**, no `package.json`, nothing here is published or imported by an
app or a service. Every script is dependency-free Node (`node tooling/scripts/<name>.mjs`) so CI can run it before
`pnpm install`.

```text
tooling/scripts/                 repo scripts, wired from the root package.json / lefthook.yml / .gitlab-ci.yml
  validate-repository.mjs        workspace contract (README/AGENTS/CHANGELOG, task sets, catalog-only versions)
  inventory.mjs                  services/inventory.json from the code (`pnpm inventory`, `--check` in CI)
  i18n.mjs                       i18n barrels + key types per workspace (`pnpm i18n`)
  changeset-status.mjs · changeset-version-mr.mjs · tag-released-packages.mjs   release flow (Changesets → MR → tags)
  mcp.sh                         MCP server launcher used by .mcp.json (loads the vault or .env; agents never read it)
  architecture/package-structure.mjs   ADR-0166 package layout audit (`pnpm architecture:packages`)
  secrets/doctor.mjs             secret invariants, names only
  ci/                            generate.mjs (renders .gitlab/ci/<deployable>.yml — CI_SCRIPTS in .gitlab-ci.yml), deploy helpers, coverage summary
  brand/                         brand asset generation/validation for apps/*/brand
  lib/workspace.mjs              shared workspace-graph helper
tooling/scaffolding/             generators + the stubs they render
  encore-service.mjs             `pnpm gen:service <figentra|academorix>/<name> …` (marker-based `--regen`)
  stubs/encore-service/          the Encore service stub; later next-app/, vite-console/, expo-app/, package/
```

App-local and package-local scripts stay where they belong (`apps/docs/scripts`, `packages/os/api-client/scripts`).
