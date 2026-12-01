---
title: Workspace layout
description: "Three native workspaces (pnpm, go.work, uv) orchestrated by Turborepo; where a new package/app/service goes, and the tier dependency direction enforced by turbo.jsonc boundaries."
always: false
applies_to:
  [
    "pnpm-workspace.yaml",
    "go.work",
    "pyproject.toml",
    "turbo.jsonc",
    "**/package.json",
    "apps/**",
    "packages/**",
    "services/**",
    "tools/**",
  ]
manual: false
---

# Workspace layout

Verified against `pnpm-workspace.yaml`, `go.work`, `pyproject.toml`, `turbo.jsonc`, and
every existing member, as of this writing.

## Three native workspaces, one orchestrator

| Language   | Workspace tool                                | Members glob / list                                                                           |
| ---------- | --------------------------------------------- | --------------------------------------------------------------------------------------------- |
| TypeScript | pnpm (`pnpm-workspace.yaml`)                  | `apps/*`, `packages/os/*`, `packages/tooling/*`, `packages/figentra/*`, `services/figentra/*` |
| Go         | `go.work`                                     | `./tools/go` (no Go service yet)                                                              |
| Python     | uv (`pyproject.toml` → `[tool.uv.workspace]`) | none yet — the table is empty until the scaffolder adds a member                              |

Turborepo (`turbo.jsonc`) understands only `package.json` scripts. A Go or Python member
is a real language package **plus** a two-line `package.json` shim whose scripts delegate
to the native toolchain — it has no npm `dependencies` of its own.

## Where a new member goes

Run `pnpm scaffold <kind> <name> [--root=<root>]` rather than copying an existing member
by hand — it picks the right root, scope, tier tag and task set, and prints the manual
steps it cannot perform (`go work use`, the uv workspace, `pnpm install`).
`tools/scaffold/README.md` has the full kind table.

A kind is the template's path under `tools/scaffold/templates/`, two levels deep:
`<group>/<name>`. The group is the destination family and carries what is constant
across it; the name carries what varies — the framework under `apps/`, the runtime
under `services/`, and `<language>-<shape>` under `packages/`, where both vary.

| Kind                                      | Lands in                            | Archetype  | For                                                     |
| ----------------------------------------- | ----------------------------------- | ---------- | ------------------------------------------------------- |
| `packages/ts-lib`                         | `packages/figentra` ⋅ `packages/os` | `platform` | a technical capability, flat — one `src/index.ts`       |
| `packages/ts-platform`                    | `packages/figentra` ⋅ `packages/os` | `platform` | the same, structured — `core/` + ecosystem entry points |
| `packages/ts-domain`                      | `packages/figentra` ⋅ `packages/os` | `domain`   | a business capability — ADR-0004's four layers          |
| `packages/ts-tooling`                     | `packages/tooling`                  | `tooling`  | a shared config preset                                  |
| `packages/go-lib`                         | `packages/figentra` ⋅ `packages/os` | `platform` | a Go library                                            |
| `services/go`                             | `services/figentra`                 | —          | a Go command                                            |
| `services/py`                             | `services/figentra`                 | —          | a Python service                                        |
| `services/encore`                         | `services/figentra`                 | —          | an Encore service                                       |
| `apps/vite` ⋅ `apps/next` ⋅ `apps/native` | `apps`                              | —          | a Vite SPA, a Next app, an Expo app                     |

An **archetype** is a package's shape, chosen once when it is created (ADR-0036);
`scaffold.mjs` refuses a `packages/*` manifest that does not declare one. Only the three
binding archetypes have a template — ADR-0036 names nine and holds six at Reference,
because no member of them exists. A service and an app are not packages and have no
archetype.

Scope follows the **root**, not the kind: `packages/os/*` and `packages/tooling/*` are
`@stackra/*`; everything else is `@figentra/*`.

- **Platform primitive** (would a _different product_ need this verbatim? then it is not
  product code) → `packages/os/<name>/`, scope `@stackra`, tag `tier:lib`. The authoritative
  member list is ADR-0007.
- **Product package** → `packages/figentra/<name>/`, scope `@figentra`, tag `tier:lib`.
  Pick by archetype, not by size: **domain** (`packages/ts-domain`, ADR-0004's four
  layers) when it owns a business capability; **platform** when it provides a technical
  capability to other packages — flat (`packages/ts-lib`) for one API over one
  `src/index.ts`, structured (`packages/ts-platform`) for `core/` plus ecosystem entry
  points and subpath `exports`.
- **Shared build/quality preset** (tsconfig, lint config, etc.) → `packages/tooling/<name>/`,
  scope `@stackra`, tag `tier:config`.
- **Go service** → `services/figentra/<name>/` with its own `go.mod` declaring
  `module figentra/services/figentra/<name>`; add `use ./services/figentra/<name>` to
  `go.work`; add a shim `package.json`; tag `tier:service`.
- **Python service** → `services/figentra/<name>/` with its own `pyproject.toml`; add it to
  `[tool.uv.workspace].members` in the root `pyproject.toml`; add a shim `package.json`;
  tag `tier:service`.
- **Deployable app** (has a build, a host, a URL — e.g. this docs site) → `apps/<name>/`,
  tag `tier:app`. Picked up automatically by the existing `apps/*` glob in
  `pnpm-workspace.yaml` — do not add a new glob entry for it.

## A service and its package are a pair (ADR-0031)

**Every service has a package of the same name under the same product.**

```text
services/figentra/identity/    →  packages/figentra/identity/
services/academorix/academy/   →  packages/academorix/academy/
```

- `packages/<product>/<name>` holds the **four layers** — the capability itself.
- `services/<product>/<name>` holds **wiring only**: entry point, configuration,
  infrastructure declarations, deployment.

The test for which tree a line belongs in: _would this still be true if the capability
were delivered a different way?_ Yes → the package. No → the service.

A package may exist with no service (a library nothing deploys). **A service with no
package is a finding** — it means the business logic went into the runtime, where it can
only be tested by starting that runtime and cannot be reached from a second surface.

Nothing checks this today. It is a review obligation.

## Apps nest by product too

`apps/<product>/<name>`, the same shape as services — `apps/academorix/console`,
`apps/figentra/landing`. A product-neutral app (the docs site) stays flat at
`apps/<name>`. Both globs are in `pnpm-workspace.yaml`.

**Each product owns an npm scope.** `apps/academorix/console` is
`@academorix/console`; `apps/figentra/console` is `@figentra/console`. Two products
may share a member name — the scope tells them apart, so nothing needs qualifying.
`packages/os/*` and `packages/tooling/*` are `@stackra` (shared framework tier, owned
by no product). `pnpm scaffold` derives the scope from the path; adding a product means
creating its directory, not editing the scaffolder.

## Platform primitives vs product code (ADR-0031)

A capability with **no product meaning** — OAuth, cache, queue, scheduler, HTTP, logging —
goes to `packages/os/*`, scope `@stackra`. The test is ADR-0024's, applied literally:
would a second, unrelated product need this verbatim?

`packages/os` is **flat today**. When ADR-0007's frontend arm lands and there is a
second group to contrast with, backend primitives group under `packages/os/primitives/`
— not `infrastructure/` (that word is already a layer inside every package, and
`os/infrastructure/cache/src/infrastructure/` is one word meaning two things), and not
`framework/` (these are capabilities you call, not a thing you build inside). Do not
create the level before there is a second group; a taxonomy with one category is not a
taxonomy.

`packages/tooling/*` is neither: it is `tier:config`, depended on by both, and never
groups under `primitives/`.

## Tier dependency direction

Enforced by Turborepo's `boundaries` + per-member `tags` in `turbo.jsonc`:

- `tier:config` depends on nothing workspace-local.
- `tier:lib` may depend on `tier:config` and other libs; never on `tier:service`.
- `tier:service` has no outgoing restriction.
- `tier:app` may depend on `tier:config` and `tier:lib`; never on `tier:service` — talk to
  a service over the wire. (Per-member tag files are `turbo.jsonc`, not `turbo.jsonc`,
  because `mint validate` otherwise misparses a plain `.json` file as an OpenAPI candidate.)

## Layer direction _inside_ a package

Enforced by `no-restricted-imports` in `.oxlintrc.jsonc`, keyed on the layer directory.
`core` imports none of the three layers above it; `application` imports neither
`infrastructure` nor `presentation`, and neither may import React, Encore, `pg` or an ORM.
A port belongs to `application/ports/`, never to `infrastructure/`. ADR-0004 has the shape
and the reasoning; `tools/scaffold/templates/packages/ts-domain` generates it.

## Docs and specs — one location each

- Documentation lives only at `apps/academorix/help/`. No root `docs/` directory — see
  `SETUP-CHECKLIST.md`, "One docs tree."
- Specs are authored at `.agents/specs/<NNN>-<slug>/`, not a root `specs/` directory.
  `.claude/specs/` is a projection — one symlink per spec, written by `pnpm academorix agents sync`
  — so the path in ADR-0002's title still resolves. See
  `apps/academorix/help/src/internal/adr/0002-specs-live-under-claude.md` and `.claude/README.md`.
- The skills that _write_ those specs are not in this repository: they ship with the
  `sdlc` plugin — see `apps/academorix/help/src/internal/adr/0030-spec-engine-ships-as-a-plugin.md`.
