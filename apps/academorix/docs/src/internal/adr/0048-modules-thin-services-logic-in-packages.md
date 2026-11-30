# 0048 — Modules: thin services, logic in packages

- Status: Proposed (owner direction 2026-11-15). No code moves before Oryx is live; the stages are in
  `cbc6fc6270:docs/plans/modules-and-addons-plan.md`.
- See: amended by ADR 0051 (EntityManager as the port; the endpoint declaration), 2026-11-16
- Date: 2026-11-15
- Deciders: the owner (direction); Claude (design)
- Builds on: ADR 0010 as amended on 2026-10-14 (structure v2), ADR 0026 (shared platform packages)
- Amends: ADR 0010 decision 2 (where one service's pure logic lives), decision 3 (how `@academorix/domain`
  splits) and the amendment's rule that services keep their layout until `figentra encore compose` ships
- Related: ADR 0047 (apps), ADR 0049 (add-on boundary), `apps/academorix/docs/src/internal/standards/modules.md`,
  `apps/academorix/docs/src/internal/standards/package.md`, `apps/academorix/docs/src/internal/standards/repository.md`, `cbc6fc6270:docs/plans/structure-v2.md`

## Context

The owner's direction, in his words: "like NestJS packages or modules and Laravel modules; each service
requires these modules from the packages so we make services lighter and hold each module's logic
separately".

What the worktree holds on 2026-11-15:

- **Services.** One Encore app (`services/`) with 44 services in seven groups: `academy` 8, `care` 3,
  `coaching` 5, `comms` 4, `insights` 2, `money` 2, `platform` 20. A service is a flat folder of files, one
  per concern. No service has an `api/`, `domain/` or `data/` folder or a `module.ts`: the layout of ADR 0010
  decision 6 was never adopted, and the amendment says not to introduce `module.ts` until compose ships.
- **Rules already sit in a package.** `services/money/commerce/README.md` says it for all of them: "Rules are
  `@academorix/domain` (`commerce/*`); this service maps them onto rows." What stays in the services today is
  more than mapping: transactions, lock order, outbox staging, provider calls and the use-case flow itself
  (see `services/money/commerce/AGENTS.md`).
- **`@academorix/domain` is one package.** `packages/academorix/domain/src` holds 434 files: 282 source
  files, 149 test files and 3 fixtures. 155 of them (84 source, 71 tests) sit at the top level; the rest are
  in 24 folders. It has two exports (`.` and `./integrations`), and `src/index.ts` is 103 lines of
  `export *`. 1,463 source files import it: 389 in `apps/console`, 292 in `apps/mobile`, 591 under
  `services/`, 137 in other packages, 54 in the other apps (grep for `from "@academorix/domain`). ADR 0010
  counted 178 files and 710 importers on 2026-10-14. The hand-over text for this record says 346 files in 19
  folders; the worktree's figures above are the ones to use.
- **ADR 0010's split did not happen.** Decision 3 planned eight `@academorix/domain-<group>` packages with a
  shim and a codemod. `packages/academorix/` holds `api`, `brand`, `domain`, `emails` and `footbar`. The
  amendment of the same day replaced that end state with "one package per domain under
  `packages/academorix/<domain>`, holding the service logic and a `figentra.yaml`", generated into services
  by `figentra encore compose` (structure v2 Wave C, `REMAINING-TASKS.md` row 14.23, open, waiting on
  compose). `apps/academorix/docs/src/internal/standards/package.md` still shows the `domain-<group>` table.
- **Encore and workspace packages.** `cbc6fc6270:docs/plans/structure-v2.md` records that Encore's parser ignores custom
  export conditions and that an Encore Cloud build has no `dist/`. `services/tsconfig.json` therefore keeps
  path entries for Encore: a wildcard `@academorix/*` to `packages/figentra/*/src/index.ts` and
  `packages/academorix/*/src/index.ts`, plus one explicit entry per subpath a service uses
  (`@academorix/identity/server`, `@academorix/settings/codegen` and others).
- **Checks that exist.** `turbo boundaries` with `app`, `lib` and `service` tags (`turbo.jsonc`, root script
  `pnpm boundaries`), `tools/scripts/check-package-shape.mjs` (`pnpm structure:check`, report-only family
  rules), oxlint `import/no-cycle` as an error. No workflow under `.github/workflows`, `lefthook.yml` or
  `ci/scripts` calls the first two.

The folders of `packages/academorix/domain/src` (all files, of which source files):

| Folder | Files | Source | Folder | Files | Source |
| --- | --- | --- | --- | --- | --- |
| `commerce` | 45 | 26 | `match` | 12 | 9 |
| `studio` | 35 | 24 | `scheduling` | 12 | 9 |
| `safety` | 21 | 15 | `competition` | 10 | 8 |
| `video` | 20 | 13 | `front-desk` | 9 | 7 |
| `finance` | 14 | 10 | `documents` | 8 | 6 |
| `reports` | 13 | 11 | `enrollment` | 8 | 7 |
| `development` | 12 | 10 | `facilities` | 8 | 7 |
| `messaging` | 8 | 5 | `community` | 7 | 5 |
| `squads` | 7 | 6 | `walkthroughs` | 7 | 5 |
| `stories` | 6 | 5 | `document-processing` | 5 | 4 |
| `identity-verification` | 5 | 4 | `global-id` | 3 | 2 |
| `medical` | 3 | 2 | `generated` | 1 | 1 |

Top level: 155 files (84 source), among them `ids.ts`, `sports.ts`, `tenancy.ts`, `scopes.ts`,
`academy-plans.ts`, `pricing-catalogue.ts`, `integrations.ts`, `safety.ts` and `people.ts`. Over a third of
the package belongs to no folder yet.

## Decision

### 1. A module is one package

A **module** is one product package that holds one domain's logic and public contract. A **service** is a
thin Encore shell that declares infrastructure and calls the module. One module per domain; a module may be
used by one service (the usual case) or by none yet (pure rules the apps need).

A module package holds:

| Part | What | Who may import it |
| --- | --- | --- |
| `src/contracts/` | The public contract: types, ids, DTOs, event payload types, error codes, permission keys, constants | everyone: apps, services, other modules |
| `src/core/` | Pure rules (what the domain folder holds today): no I/O, no clock read without an injected time | everyone, through `src/index.ts` |
| `src/app/` | Use-cases written against **ports** (`ports.ts`: repositories, publisher, clock, other modules' contracts). No database, no Encore import | the module's own service only, through the `./node` export |
| `src/testing/` | Fakes for the ports, builders, fixtures | tests, through `./testing` |

Exports follow `apps/academorix/docs/src/internal/standards/repository.md`: `.` (contracts and pure rules, safe for the console and the
mobile app), `./node` (use-cases, server only) and `./testing`. An app never imports `./node`.

Module packages are product packages: they live under `packages/academorix/`, are never published, and
follow `apps/academorix/docs/src/internal/standards/package.md` otherwise.

### 2. What must stay in the service

Encore finds infrastructure by parsing the service's own source. These are declared in the service folder,
at module top level, and never in a package:

- `encore.service.ts` (the `Service`), and every endpoint declaration: `api(...)`, `api.raw(...)`,
  `api.streamOut(...)` and the like, with path, method, `auth`, `expose`, `sensitive` and tags.
- Databases and their `migrations/` folder (`SQLDatabase`), with every RLS policy.
- Topics and subscriptions (`Topic`, `Subscription`) in `events.ts`, with the payload interface and its
  literal `version` beside the topic (`apps/academorix/docs/src/internal/standards/event-versioning.md` checks that file).
- Cron jobs (`CronJob`).
- Secrets (`secret("Name")`), read only through `readAppSecret()` (AGENTS.md rule 8).
- Cache keyspaces, object-storage buckets and the auth handler (to confirm against the Encore version in
  use that each of these has the same top-level rule; the repo declares all of them in services today).
- Calls to other services through `~encore/clients`, and reads of `~encore/auth`.

So the service keeps: declare, authenticate and authorise, open the tenant transaction, build the adapters
for the module's ports (a repository on the service's own ORM, a publisher on its outbox), call one
use-case, map the result to the wire type and failures to `APIError`.

### 3. Dependency rules

- A module imports its own files, another module's `.` export (contracts and pure rules, never `./node`),
  and platform packages (`packages/figentra/*`).
- A module never imports `services/`, `apps/`, `encore.dev` or `~encore/*`. A use-case that needs something
  Encore provides takes it as a port.
- A service imports its own module's `./node`. It reads another domain only through that domain's service
  (an endpoint or a topic) or the other module's `.` export. It never imports another service's files, as
  today (`apps/academorix/docs/src/internal/standards/backend-events.md`: "a subscriber imports only the `Topic` from the owner's
  `events.ts`").
- Apps import `.` only.
- Add-on modules have stricter rules (ADR 0049).

### 4. Relation to ADR 0010 and ADR 0026

**ADR 0010: builds on it and amends three points. It is not superseded.**

- Kept: one vocabulary (decision 1), `backend-kit` (decision 4), the package standard (decision 5), scripted
  moves with proofs (decision 7), and the rule that anything touching a database, endpoint, event, cache or
  the auth context is the service, always (decision 2, last row). This record restates that last rule.
- Amended, decision 2: "Pure logic one service needs" no longer goes to a `domain/` folder inside the
  service. It goes to that domain's module package, under `src/app/` when it is a use-case.
- Amended, decision 3: the eight `domain-<group>` packages, the one-release shim and the codemod of every
  importer are dropped for good. The amendment had already replaced the end state with one package per
  domain; this record sets how to get there: split by today's folders, and keep `@academorix/domain` as a
  re-export so no import breaks. Rewriting importers becomes optional, later work.
- Amended, the 2026-10-14 amendment: "Until compose ships, services keep their current layout" is relaxed. A
  service may become a thin shell by hand, one service at a time, when it is next touched (plan stage 4). If
  `figentra encore compose` ships (row 14.23), the module package is what it reads; a hand-thinned service is
  the shape compose would generate, so the two do not conflict. Decision 6's `api/`, `domain/`, `data/` and
  `module.ts` layout stays unadopted.

`apps/academorix/docs/src/internal/standards/package.md` is not edited by this record; its `domain-<group>` rows and "Services (target
layout)" section are stale against the amendment and this record, and are corrected when stage 3 starts.

**ADR 0026: builds on it, changes nothing in it.** Modules are product-scope packages, which 0026 says are
never published. They depend one way on the platform packages. 0026's rule 4 ("a shared library never
declares an Encore resource; the product's service declares it and passes it in") is the same pattern as the
ports here. A module that later proves product-free can be proposed as a `kind-encore-service` package under
0026; that is a separate decision.

### 5. The first step: split `@academorix/domain` along its folders

1. **Inventory first.** Assign each of the 155 top-level files to a folder or to `core` (ids, sports,
   terminology, tenancy, scopes, money). Record cross-folder imports; a cycle between two folders is settled
   before either moves.
2. **One package per folder**, moved with `tools/scripts/codemods/move.mjs` (ADR 0010 decision 7), `core`
   first, then the folders with the fewest inbound imports.
3. **`@academorix/domain` stays** and re-exports every new package from `src/index.ts` and
   `./integrations`. None of the 1,463 importers changes. New code may import the module package directly;
   nothing is forced to.
4. Each move is proven the way ADR 0010 requires: typecheck, the test suites, an identical generated client
   and an unchanged API inventory. Bundle sizes are compared before and after (risk 4).

This step moves pure rules only. No service changes.

Naming is open. The `services/tsconfig.json` wildcard resolves `@academorix/<name>` to
`packages/academorix/<name>/src/index.ts` with no new entry, but `@academorix/tenancy`, `identity`, `iam`,
`audit`, `forms`, `settings` and `analytics` are already platform packages, so a module for those domains
needs another name. Proposal for the build lane to confirm: folder `packages/academorix/modules/<name>`,
package `@academorix/module-<name>`, one `pnpm-workspace.yaml` glob and one `services/tsconfig.json` path
pattern for the family.

## Risks

1. **Encore's parser and workspace packages.** The parser follows `tsconfig` paths, not export conditions,
   and Encore Cloud builds have no `dist/` (`cbc6fc6270:docs/plans/structure-v2.md`). Every module and every subpath a
   service imports (`./node`) must resolve through `services/tsconfig.json`. An unmapped import stays
   external and `encore run` then loads an unbuilt `dist/`: that failure is on record in the tsconfig
   comment. Whether Encore's resolver accepts a path pattern with the `*` in the middle
   (`@academorix/module-*/node`) is to confirm with one pilot module before any plan depends on it.
2. **RLS and tenant context across the package boundary.** Tenant isolation rests on the service opening a
   transaction that sets `app.tenant_id` (`withTenant` in `@academorix/db`) with the tenant from AuthData. A
   module never opens a connection, never sets the tenant and never reads AuthData. A use-case receives ports
   already bound to the caller's transaction, and one use-case runs in one transaction. A repository port
   takes no tenant id parameter, so a module cannot ask for another tenant's rows. `isolation.test.ts` stays
   in the service and keeps testing through the endpoints, so it covers the module as well.
3. **The test cluster.** Use-cases behind ports can be tested in Vitest with fakes and no database, which
   takes load off the Encore suite (24 shards on `main`). The database-backed tests stay in the service. The
   affected-tests script (`ci/scripts/encore-affected.mjs`) traces imports within `services/`; how it treats
   a change in a module package is to confirm, so that a rule change still runs its service's Encore tests.
4. **Bundle size on the console and the mobile app.** Both import `@academorix/domain` in hundreds of files
   through one barrel. The split must not pull server use-cases into a client: `./node` is never re-exported
   from `.` or from `@academorix/domain`. The console has a locked budget
   (`ci/scripts/console-bundle-budget.json`, initial gzip 1,373,184 bytes); the mobile app has no equivalent
   check (to confirm), and Metro shakes barrels less well than Vite, so the mobile bundle is measured before
   and after the first split.
5. **Build and typecheck time.** Every workspace package builds with tsdown and `typecheck` depends on
   `^build`. Two dozen more packages mean two dozen more declaration builds; Wave D already met `TS7056` on
   large inferred types. Measure with the first three packages before splitting the rest.
6. **Hidden cycles.** The folders of one package may import each other freely today. `import/no-cycle` works
   on files, not folders. The inventory in step 1 finds folder cycles.
7. **Two shapes at once.** Services will be mixed (thin and thick) for a long time, as ADR 0010 already
   accepted. The module standard says which shape a touched service must leave behind.

## Consequences

- A module's logic can be read, tested and reviewed without Encore, a database or a running cluster.
- A service file becomes short enough that its endpoints, tables and events are visible at a glance, which is
  also what Encore's parser and a reviewer both need.
- The domain package stops growing as one unit; a change to one module rebuilds and re-tests that module and
  its dependents.
- More packages to keep in shape; `pnpm structure:check` and the boundary check (plan stage 5) carry that.
- No importer has to change, so the split can stop at any package without leaving the repo broken.

## Revival trigger

Revisit if `figentra encore compose` ships (row 14.23) or Encore ships multi-package app assembly (row
14.9): either could replace the hand-written shell. Revisit also if the pilot module shows that Encore's
parser cannot resolve module subpaths without a `dist/` build.
