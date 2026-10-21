# Service and package boundaries

Source: owner rule `~/.claude/rules/module-boundary.md`, ADR
[0010](../../docs/adr/0010-package-and-service-structure.md), ADR
[0026](../../docs/adr/0026-shared-platform-packages-home-and-scopes.md), `services/README.md`,
`docs/standards/package.md`, `docs/standards/repository.md`. Those win if this copy drifts.

- **Placement test:** would a second product with no athletes, matches or coaches need this verbatim?
  Yes → a platform/shared home. Needs renaming to make sense elsewhere → the Academorix domain.
- **Dependency direction is one-way.** Domain code may import platform code; platform code never
  imports domain code. `@stackra/*` (framework tier) never imports `@figentra/*` or `@academorix/*`.
- **No service imports another service's internals.** Cross-service calls go through
  `~encore/clients/<service>`; shared types through the contracts package. One exception: a `Topic`
  may be imported from another service's `events.ts` so the subscriber can declare its own `Subscription`.
- **A service owns** its `encore.service.ts`, its one `SQLDatabase`, its entities and migrations, its
  topics, its public API and its tests. Another service reads its DB only read-only via
  `SQLDatabase.named()` and only where the plan names it.
- **Cross-service writes:** call the owner's API, or publish a typed, versioned event and let the owner
  react (`docs/standards/backend-events.md`, `docs/standards/event-versioning.md`). No distributed
  transactions — order steps so a partial failure is safe and reconcilable.
- **Shared packages hold factories, apps hold definitions.** No product literal (`"academorix"`,
  `"en" | "ar"`, project ids, brand URLs) in a shared package; expose `define*()` factories.
- Three things that look alike and are not: platform billing (we bill an academy) · academy revenue
  (an academy bills a parent) · payments (the rail + ledger both use).
- The cross-tenant person id is the **Figentra ID** (`per_…`).
