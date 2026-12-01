# 0051 — Service and package structure as built; ADR 0048 amended

- Status: Accepted for path A (owner, 16 Nov 2026, relayed by the design lane). Decision 1 superseded by
  [ADR 0072, One layout for every repo](0072-one-layout-for-every-repo.md) (owner, 19 Nov 2026).
- Date: 2026-11-16
- Deciders: the owner; Claude (design)
- Supersedes: ADR 0010 decisions 2, 3 and 6 and its 2026-10-14 amendment. Amends ADR 0048 (two changes below)
- Sources: `STACKRA-DECISION-2026-11-15.md` 1.2 and 5.5, `STACKRA-STUDY-2026-11-15.md` 5.2

## Context

ADR 0010 split `@academorix/domain` into eight packages and gave each service `api/`, `domain/`, `data/` and a
`module.ts` factory. None of that was done: services are flat, `@academorix/domain` is one package with 24
folders and 1,463 importers. ADR 0048 (modules: thin services, logic in packages) replaced part of 0010 and
is right on what stays in a service, on the dependency rules, and on splitting `@academorix/domain` by folder
behind a re-export. The decision study recommended deferring the split; the owner's word of 16 Nov ("all
day 1") schedules it instead.

## Decision

1. **Services stay flat.** No `api/`, `domain/`, `data/` folders and no `module.ts` factory are required. New
   services are born from `tools/scripts/new-service.mjs`, whose `--check` reports drift from the template.
2. **`@academorix/domain` is split by folder, not into packages,** keeping `@academorix/domain` as a re-export
   so no importer changes (ADR 0048 section 5). It is scheduled in wave 3 of the platform foundations plan,
   moved by script (`tools/scripts/codemods/move.mjs`) and proven by an unchanged inventory and generated client.
3. **ADR 0048 change 1: a use-case takes the tenant-bound EntityManager, not a repository port.** Ports stay for
   what is truly outside: the publisher, the clock, other services, providers. The service opens the transaction
   and sets the tenant; the use-case receives an `em` already bound and cannot open another.
4. **ADR 0048 change 2: the endpoint declaration is part of the module standard.** An exposed endpoint is
   declared with `defineEndpoint` and run by `run` (ADR 0050). `apps/academorix/docs/src/internal/standards/modules.md` carries the section.
5. **Boundary rules stay, as report-only checks** (`tools/scripts/boundaries.mjs` and `pnpm structure:check`):
   the core never imports an add-on, an add-on imports only public contracts, one add-on never imports another,
   no package imports `services/` or `apps/`, `packages/figentra/*` imports no product package.
6. **`apps/academorix/docs/src/internal/standards/package.md` is rewritten** to the packages that exist.

## Consequences

- No structural churn in services before launch beyond the scaffold and the checks.
- Use-case tests that need a database stay in the Encore suite.

## Open for the owner

Use-cases in a package, or in a `modules/<name>/` folder inside the service with a "no `encore.dev` import" lint
rule? Decided after the first service on `run` (facilities) shows which is simpler.
