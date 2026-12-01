# Package standard

Decision: [ADR 0010](../adr/0010-package-and-service-structure.md), decisions 2, 3 and 6 superseded by
[ADR 0051](../adr/0051-service-and-package-structure.md) (services stay flat; `@academorix/domain` splits by
folder behind a re-export, not into packages). Scaffold with
`pnpm academorix new package <dir> <@academorix/name> "<one-line purpose>"`; check with
`pnpm academorix check package-shape` (warnings today, a CI failure once every package complies).

## Where code goes

| Code | Package |
| --- | --- |
| Pure rules both apps and services need | `packages/academorix/domain/src/<group>/`, exported from `@academorix/domain` |
| Pure server helpers two or more services need | `packages/figentra/backend-kit` → `@academorix/backend-kit` |
| Pure logic only one service needs | not a package: a file in the service |
| A database, endpoint, event, cache, auth context | not a package: the service |

Groups: `core`, `platform`, `academy`, `coaching`, `care`, `money`, `comms`, `insights` — the same as
`services/<group>/`. A group folder of `@academorix/domain` imports only `core`, never another group (report-only
check, ADR 0051).

The packages today: `packages/figentra/` holds `analytics`, `audit`, `backend-kit`, `collaboration`, `db`,
`forms`, `i18n`, `iam`, `identity`, `pdf`, `settings`, `tenancy`, `theming`, `workflows` (product-free in intent,
named `@academorix/*`, kept in this repository by ADR 0052); `packages/academorix/` holds `api`, `brand`, `domain`,
`emails`, `footbar`. No package depends on `@stackra/*` or `@stackra-pro/*`; a file copied from elsewhere names
its source path, commit and licence in the package's `NOTICE`.
Packages never import from `services/`, `apps/` or another package's `src/` (only its `exports`).

## Layout

```
packages/<path>/
  package.json        name, "type": "module", "private": true, exports, imports, scripts (below)
  tsconfig.json       extends the repo base
  tsdown.config.ts    the dist/ build: one entry per export
  vitest.config.ts    the `academorix-source` condition for tests
  turbo.jsonc          only when the package has build steps beyond the defaults
  README.md           what it is for, its public surface, how to test it
  AGENTS.md           rules for agents + a PII table (write "none" when there is none)
  src/
    index.ts          the public surface: re-exports only, no logic
    contracts/        types, interfaces, constants, enums — no runtime behaviour beyond constants
    core/             the logic, one concern per file, tests beside the code (`*.test.ts`)
    testing/          fakes, builders and fixtures other packages' tests may use (export "./testing")
```

Small packages may skip `contracts/` or `testing/`; `src/index.ts` and `src/core/` are always there.

## package.json

```jsonc
{
  "name": "@academorix/<name>",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "sideEffects": false,
  "main": "./dist/index.mjs",
  "types": "./dist/index.d.mts",
  "exports": {
    ".": {
      "academorix-source": "./src/index.ts", // dev tools, typecheck and tests read the source
      "types": "./dist/index.d.mts",
      "default": "./dist/index.mjs" // builds read dist/ (tsdown)
    },
    "./testing": {
      // only when src/testing exists
      "academorix-source": "./src/testing/index.ts",
      "types": "./dist/testing/index.d.mts",
      "default": "./dist/testing/index.mjs"
    }
  },
  "imports": { "#contracts": "./src/contracts/index.ts", "#core/*": "./src/core/*.ts" },
  "scripts": {
    "build": "tsdown",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "lint": "oxlint -c ../../../../../../.oxlintrc.jsonc .",
    "format": "oxfmt -c ../../../../../../.oxfmtrc.jsonc .",
    "format:check": "oxfmt -c ../../../../../../.oxfmtrc.jsonc --check ."
  }
}
```

Every export is hybrid (structure-v2 Wave D): `academorix-source` points at the `.ts` source and `default` at
`dist/`, built by `tsdown.config.ts` (unbundled ESM + `.d.mts`, one entry per export). The condition is on in
`packages/academorix/typescript-config/base.json`, the app tsconfigs, Vite (console, operator), Metro (mobile), Vitest (each
`vitest.config.ts`) and `packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs` (Node scripts); the Next apps get the same mapping as
aliases from `packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs`. A package with tests that import another workspace package
keeps a `vitest.config.ts` with the condition. CSS, JSON and asset exports stay plain file paths.

Dependencies come from the catalog (`"zod": "catalog:"`). A literal product value (a brand name, a
locale list, a URL) is a finding in a shared package: expose a `define*()` factory and let the app hold the
definition.

## Services (superseded: services stay flat, ADR 0051)

New services are scaffolded with `node tools/scripts/new-service.mjs <group>/<name>`, and its `--check` reports
drift from the template. The layout below was ADR 0010's target and is kept for the record only.

```
services/<group>/<service>/
  encore.service.ts   the Encore entry (required by Encore; no main.ts)
  module.ts           plain factory wiring the service's dependencies (a Nest-style module, no container)
  api/                endpoints only, thin: validate, call domain/, map errors
  domain/             pure logic built on the packages, tested without a database
  data/               db.ts, entities, migrations
  events.ts jobs.ts cache.ts   one file per Encore primitive (service checklist)
  README.md AGENTS.md isolation.test.ts
```
