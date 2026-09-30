---
title: Versions
description: "JS/TS dependency versions live only in pnpm-workspace.yaml catalogs, never as literals in a member's package.json; toolchain versions live only in mise.toml."
always: false
applies_to: ["**/package.json", "pnpm-workspace.yaml", "mise.toml"]
manual: false
---

# Versions

Verified against `pnpm-workspace.yaml` and every existing member's `package.json`.

- Every JS/TS version lives in `pnpm-workspace.yaml`, under the default `catalog:` or a
  named catalog (`catalog:build`, `catalog:quality`, `catalog:release`) — never as a
  literal version string in a member's own `package.json`.
- A member references a catalog entry as `"catalog:"` (default catalog) or
  `"catalog:<name>"` (named catalog), e.g. `"typescript": "catalog:build"`,
  `"@types/node": "catalog:"`.
- Adding a new dependency: add or reuse a catalog entry in `pnpm-workspace.yaml` first,
  then reference it as `catalog:...` in the member. Do not add a caret-range literal
  "temporarily" — check for an existing catalog entry before assuming one doesn't exist.
- If no catalog entry fits (e.g. a tool with no other consumer yet, or one this repo
  doesn't want version-pinned centrally), use an explicit range in that member's
  `package.json` and say so in the PR/report — don't invent a catalog entry for a
  single consumer speculatively.
- Toolchain (not package) versions — Node, pnpm, Go, Python, uv — are pinned once in
  `mise.toml`, not in `pnpm-workspace.yaml` catalogs and not in `go.mod`/`pyproject.toml`
  version constraints beyond what those ecosystems require.
- `pnpm-workspace.yaml`'s `allowBuilds` and `minimumReleaseAgeExclude` entries are
  security approvals (which packages may run install scripts, which are exempt from the
  minimum-release-age supply-chain guard) — treat adding an entry there as seriously as
  adding a new dependency, not as routine config.
