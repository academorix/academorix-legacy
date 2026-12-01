# 0010 — Package and service structure: one vocabulary, script-driven moves

- Status: Accepted; decisions 2, 3, 6 and the 2026-10-14 amendment superseded by ADR 0051
- Superseded by: ADR 0051 (decisions 2, 3, 6 and the 2026-10-14 amendment), 2026-11-16
- Date: 2026-10-14
- Deciders: the owner
- Builds on: the services grouping (#90), Figentra OS's package shape (`figentra-os/packages/os/*`)

## Context

`services/` now groups the Encore services into seven domain folders (`platform`, `academy`, `coaching`,
`care`, `money`, `comms`, `insights`). The rest of the tree has no such shape:

- `@academorix/domain` is one package of 178 source files and ~30 domain folders with a single `.` export,
  imported from 710 files across apps, services and packages. Every app re-typechecks all of it, and
  nothing stops one domain's code reaching into another's.
- The 16 packages each have their own layout (README or not, `scripts/`, `spec/`, `css/`, no shared
  template), so every new package is designed from scratch and reviewers have no checklist.
- `services/lib` mixes Encore-bound code (`~encore/auth`, the `CacheCluster`, `APIError`) with 15 pure
  helpers that have no Encore import at all.
- Services have no internal layout beyond "one file per Encore primitive" (`docs` service checklist).

Figentra OS already solved the package shape (`src/{core,contracts,testing}`, `#internal` imports, subpath
exports, README/AGENTS/CHANGELOG), but it is a separate repo and only `@figentra/cli` is published, so
academorix cannot depend on its runtime packages (container, logger, config) today.

Launch is Monday 2026-10-19; a structural move that touches the apps' imports must not land in launch week.

## Decision

1. **One vocabulary.** The seven service groups, plus `core`, are the domain groups everywhere: a concept
   lives at `services/<group>/<service>` and `packages/academorix/domain/<group>`.

2. **Where code lives is decided by who imports it.**

   | Code | Lives in |
   | --- | --- |
   | Pure rules both apps and services need | `packages/academorix/domain/<group>` → `@academorix/domain-<group>` |
   | Pure logic one service needs | that service's `domain/` folder |
   | Pure server helpers two or more services need | `packages/figentra/backend-kit` → `@academorix/backend-kit` |
   | Anything touching a database, endpoint, event, cache or the auth context | the service, always |

   Packages never import services; apps never import service code; a package never owns a database or an
   endpoint.

3. **`@academorix/domain` splits into eight packages, not one per folder:** `domain-core` (ids, entities,
   sports, terminology, scopes) and `domain-{platform,academy,coaching,care,money,comms,insights}`. Groups
   import only `domain-core`; an oxlint `no-restricted-imports` rule enforces the direction. Thirty
   one-folder packages would cost thirty package/tsconfig/turbo files for little more isolation.
   Migration: the eight packages are created, `@academorix/domain` becomes a re-export shim for one release,
   a codemod rewrites the 710 importers to the new packages (symbol by symbol), and the shim is deleted.

4. **`@academorix/backend-kit`** takes the Encore-free files of `services/lib` (audit, auth-data, grants,
   coach-scope, retry, token-crypto, stripe-signature, schema-checks, env-config, dev-only, support-access,
   synthetic-auth, system-audit, settings-client, academy-email-palette, `contracts/`, the pure seed
   files). `services/lib` keeps only what imports `~encore/*` or declares Encore infrastructure, or throws
   `APIError` (authz, impersonation, read-only, cache-cluster, idempotency, rate-limit, errors, relations,
   plan-limits, realtime, the Encore-bound seed files).

5. **Package standard** (`apps/academorix/docs/src/internal/standards/package.md`), a lighter copy of Figentra OS's:
   `src/index.ts` (the public surface), `src/contracts/` (types and constants only), `src/core/` (logic),
   `src/testing/` (fakes and fixtures, exported as `./testing`), explicit `exports`, `#internal` imports,
   and `README.md`, `AGENTS.md` (with a PII table), `package.json`, `tsconfig.json`, `turbo.jsonc`, tests
   beside the code. `tools/scripts/new-package.mjs` scaffolds it; `tools/scripts/check-package-shape.mjs`
   reports drift — warnings first, failing in CI once the existing packages comply.

6. **Service standard: Nest/Figentra OS shape, no container yet.** `encore.service.ts` stays the entry
   (Encore requires it; a `main.ts` would be a second, fake entry). Inside a service: `api/` (endpoints,
   thin), `domain/` (pure logic on the packages), `data/` (`db.ts`, entities, migrations), the
   one-file-per-primitive files (`events.ts`, `jobs.ts`, `cache.ts`), and `module.ts` — a plain factory that
   wires the service's dependencies by hand, the shape of a Nest / Figentra OS module without the
   container. `backend-kit` gets a logger with `@figentra-os/logger`'s API over `encore.dev/log`.
   Adopting `@figentra-os/container` later replaces one factory per service and one import; handlers do not
   change. The container and other Figentra OS runtime packages are **not** adopted before launch: Encore
   already provides logging, config, secrets and tracing, and the dependency is unpublished.

7. **Moves are scripts, not agents.** `tools/scripts/codemods/move.mjs` moves files or folders and
   rewrites every relative import (resolved against the old tree, re-relativised from the new location)
   and, when the target is a package, turns it into the package's specifier. Every move is proven the way
   the services grouping was: typecheck, the full test suites, the generated client identical once
   services are ordered the same, the API inventory unchanged.

8. **Order.** Before launch: this ADR, the standard, the scaffolder, the shape check (warnings), the
   codemod tools, `backend-kit` (backend only, proven by the full backend suite). Launch week: no
   structural moves. The day after launch: the `domain` split, shim, codemod, shim removal. v1.1: service
   internals into `api/`, `domain/`, `data/` + `module.ts`, one group per PR.

## Consequences

- One place to look for any concept; reviewers check a package or service against a written standard and
  a script, not taste.
- The domain split is a one-day, script-driven change with a re-export shim, so the mobile and console
  builds keep working at every step.
- Eight more `package.json`s, and every app depends on the domain packages it uses instead of one.
- The service-internal layout lands per group in v1.1, so services are mixed (old and new layout) for a
  while; `check-package-shape` does not cover services until then.

## Revival trigger

Adopt the Figentra OS container, logger and config packages once they are published to npm.figentra.com
with a stable 1.x and Encore's request context can be bridged into the container's scopes.

## Amendment 2026-10-14 (structure v2)

Plan: `cbc6fc6270:docs/plans/structure-v2.md`. Where this section conflicts with the Decision above, it wins.

- **Family folders** (replaces "one flat `packages/`"): `packages/figentra/*` is generic and product-free
  (analytics, audit, backend-kit, collaboration, db, forms, i18n, iam, identity, settings, tenancy, theming);
  `packages/academorix/*` holds product packages (api, brand, domain, emails, footbar). Package names stay
  `@academorix/*` until something is published. `figentra` never imports `academorix` and holds no product
  literal; `pnpm structure:check` reports both (report-only until the move lands).
- **Domain packages (replaces decision 3's eight `domain-*` packages as the end state):** later, one package
  per domain under `packages/academorix/<domain>`, holding the service logic and a `figentra.yaml`
  (`kind-encore-service`, not `cloud.yaml`).
- **Services are generated from package manifests** (replaces decision 6's `api/ domain/ data/ + module.ts`
  layout): `figentra encore compose` regenerates `services/<group>/<name>/` from the package. Encore stays
  **Model A**: one Encore app (`services/`, `kind-encore-app`). Until compose ships, services keep their
  current layout and no `module.ts` is introduced.
- **Hybrid exports** (replaces "keep source"): one `exports` map with runtime subpaths `./react` `./native`
  `./node` `./testing`, no deep `src/` imports. Later each package adds an `academorix-source` condition
  (`./src/index.ts`) for dev and typechecking, and `dist/` (tsdown) for CI and builds.
- **Config law:** packages declare schema and defaults; apps and services inject values; packages never read
  `process.env`.
- **`tools/` keeps its name** (scripts, codemods).
- **Order:** Wave A (this amendment, `apps/academorix/docs/src/internal/standards/repository.md`, report-only checks, inventory) now;
  Wave B (scripted move into families) after launch; Waves C/D (compose pilots, hybrid exports) post-launch.

## Amendment 2026-11-26 (Wave C status; UI primitives, row 12.23)

Row 12.23 asked for a package structure for domains and UI primitives (`packages/domains/*`, tables,
drawers, dashboards) together with Wave C. This section records what holds now.

- **Wave C is not run as written.** Services generated from package manifests (`figentra encore compose`) and
  `packages/domains/*` belong to the 2026-10-14 amendment, which ADR 0051 superseded: services stay flat and
  `@academorix/domain` is split by folder behind its own re-export, not into `packages/domains/*` or
  `domain-*` packages. No `packages/domains/` folder is created.
- **UI primitives live with the one app that uses them.** The console's list, overlay and form building blocks
  are folders under `apps/console/src/components/dashboard/`, each with an `index.ts` as its public surface:

  | Folder | Holds |
  | --- | --- |
  | `crud/` | tables and lists (`ResourceTable`, board and calendar layouts, filters, saved views, row and bulk actions), `ResourceForm`, `ResourceDetail`, `ConfirmDialog`, CSV export |
  | `drawer/` | the overlay system (route drawers, stacked drawers, focus sheets, the unsaved-changes guard) |
  | `bulk/` | bulk sheets shared by several lists (message, assign coach) |
  | `pickers/` | every dropdown (`SelectField`, entity, enum, scope and team pickers) |
  | `refine/` | the data, access-control, auth and notification providers |

  Dashboards (overview pages and their cards) stay inside their feature folder; they are compositions of
  these primitives, not primitives.
- **Imports go through the folder's `index.ts`.** A screen imports `../crud`, `../drawer` and so on, never
  a file inside the folder; files inside a folder import each other directly. Existing deep imports are
  moved to the folder import when their screen is next touched; no big-bang rewrite.
- **Promotion to a package is decided by who imports it** (the rule ADR 0051 keeps): a primitive moves to
  `@academorix/ui` (`./web` export, `packages/academorix/ui`) only when a second app (operator, oversight or
  the landing) needs it, and it leaves Refine and console routing behind when it moves. Generic,
  product-free pieces go to `packages/figentra/*` (for example `@academorix/forms`).
