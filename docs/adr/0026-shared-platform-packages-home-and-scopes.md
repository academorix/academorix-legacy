# 0026 — Shared platform packages: one home, three scopes, npm

- Status: Superseded by ADR 0052. Owner decided D1–D4 on 2026-10-17 (home figentra/os, `@stackra` public, rename `@figentra-os` now, no DI-framework adoption yet), D5 (Legal + Retail first, Academorix last) and D6 (read-only npm token per product, set by a human)
- Superseded by: ADR 0052, 2026-11-16
- Date: 2026-10-17
- Deciders: the owner; architecture-guardian review
- Plan: [`docs/plans/platform-packages-plan.md`](../plans/platform-packages-plan.md)
- Related: ADR 0010 (package and service structure), ADR 0018/0019 (generator, endpoint registry), ADR 0025
  (desktop kit, amended here), Legal OS ADR 0002 (copied packages), figentra/platform ADR 0002 and HUM-O23 (registry)

## Context

The same platform code exists three times:

- Academorix's 13 `packages/figentra/*` are product-free in intent but named `@academorix/*`.
- Legal OS copied all 13 as `@juristra/*`, plus `services/lib`, and re-wrote six platform services.
- Retail OS wrote its own `contracts`, `api-client`, `analytics`, `branding`, `documents` and `market`.

The figentra repo (`github.com/figentra/os`) has 56 `@figentra-os/*` framework packages and 4 tooling presets,
and no product depends on any of them. Rows 14.10–14.13 already plan to publish the Academorix platform tier as
`@figentra/encore-*`. Separately, the agent rules call the figentra repo retired in favour of Basalt, but no Basalt
checkout or reference exists.

Owner decision HUM-O23 (2026-10-16) set the registry: private packages on registry.npmjs.org under the paid
`@figentra` org, published by trusted publishing. A private npm package must sit under its org's scope.

## Decision

1. **Home.** All shared packages live in `github.com/figentra/os`. The owner confirmed on 2026-10-17 (D1) that there is no separate
   Basalt repository. No product repo hosts shared code, because a product's merge trains
   and freezes must not block the others.
2. **Three scope tiers, dependencies one way.**
   - `@stackra/*`: DI/reflection core (contracts, container, support, pagination, pipeline …).
   - `@figentra/*`: the platform. Frontend logic, Encore libraries, compose service packages, the generator,
     tooling presets, console feature packages, desktop/devices.
   - Product scopes `@academorix/*`, `@retail-os/*`, `@juristra/*`: definitions, domain, brand data, generated
     clients. Never published.

   Direction: `@stackra` ← `@figentra` ← product, enforced by `@figentra/oxlint-config/boundaries`.
   `@figentra-os/*` is retired. The core moves to `@stackra/*`, and each other package is renamed `@figentra/*`
   when a product first adopts it.
3. **Shared packages hold factories, products hold definitions.** A shared package ships no product literal:
   no brand word, no locale union, no scope tree, no permission catalog, no id prefix table. It exposes `define*()`
   and the product passes its definition in. Packages split `core` / `web` / `native`. No React component is
   shared across web and native.
4. **Share code, never services.** Each product keeps exactly one Encore app. A shared library never declares an
   Encore resource; the product's service declares it and passes it in. Shared service logic ships as a
   `kind-encore-service` package that `figentra encore compose` writes into each product's own app, so each product
   runs its own instance with its own database.
5. **Consumption by npm semver, not git or copies.** Products depend on `@figentra/<pkg>@^<major>`, read with a
   read-only token from Infisical `/ci` (set by a human), and get updates through Renovate. Packages ship built
   ESM + types. Until a package is published, the existing copy stays pinned with a drift check, and no new
   copy is made.
6. **Winners.** For every package that exists in more than one product, the Academorix code is the winner,
   because it is the only version in production. Named pieces of the Retail and Legal versions are merged in
   (plan §3). The `@figentra-os/*` rewrites of the same ideas are not adopted by this decision.
7. **Order.** Legal OS and Retail OS consume first. Academorix switches last, after v1.0 ships and the merge train
   closes.
8. **ADR 0025 amendment.** The desktop packages are `@figentra/desktop` and `@figentra/devices`, published to
   registry.npmjs.org (HUM-O23), not `@figentra-os/*` on `npm.figentra.com`.

## Alternatives considered

- **Keep copying with drift checks (Legal OS ADR 0002, today).** Every fix is ported by hand into each copy, and
  Retail would make a fourth. Rejected as the end state; kept only as the bridge until a package is published.
- **Host shared code in the Academorix repo.** Rejected: the most active product repo would become everyone's
  dependency, with its freezes.
- **Git dependencies on the figentra repo.** Rejected: pnpm installs subfolder packages from git poorly, every
  consumer rebuilds, and lockfiles pin commits, not versions.
- **Keep the `@figentra-os` scope.** Rejected: it needs a second paid npm org, and the rules already name the tiers
  `@stackra` / `@figentra`. Renaming is cheap only while nothing consumes it.
- **Move products onto the `@figentra-os` DI framework now.** Deferred (decision D4): that is a rewrite of
  production code, not an extraction.
- **A shared Encore app or platform services deployed once for all products.** Rejected by the one-Encore-app-per-
  product rule, by tenant isolation (each product's tenants in its own databases), and because one outage would
  take down three products.

## Consequences

- About 23k copied lines leave Legal OS, and Retail OS never writes its own tenancy, identity, iam or audit.
- Each package needs a build step and literal stripping before it is published (row 14.10). Some type errors
  hidden by TS-source exports will surface.
- Fixes to an extracted package land in the figentra repo first. During the Academorix freeze, a weekly
  upstream port plus the drift check keep the two in line.
- The figentra repo gains a release workflow and the `@stackra` rename. Its application tier (definition, IR,
  compiler, runtime, SDUI) stays out of the shared set until an ADR says otherwise.
- The agent rules files must stop calling the figentra repo retired (D1).

## Revival trigger

Revisit if Encore ships multi-package app assembly (row 14.9), which would make compose unnecessary. Revisit also
if a fourth product needs a different backend than Encore, or if npm private packages stop being viable for CI
reads.
