# services: agent notes

The Academorix backend: one Encore.ts application (`encore.app`) with every service under
`services/<product>/<service>/`, the shared wiring in `services/platform/service-kit/` (imported as `#lib/...`) and the
tools that build, test and generate the app in `services/scripts/`. `README.md` explains the app; the PII table of the
repository is in the root `AGENTS.md` and each service holds its own in its `AGENTS.md`.

## Rules for every service

1. **Place a service by its product.** `services/<product>/<service>/` with a product key of
   `.generated/product-map.json`; the service folder is the leaf name of `new Service("<name>")`, so a move between
   product folders changes no service, database, topic or endpoint name. A new service is written by
   `pnpm academorix gen service`.
2. **Layout** (`apps/academorix/docs/src/internal/standards/repo-layout.md` section 3): `encore.service.ts` at the service root; `src/` holds
   `infra/`, `database/`, `modules/<module>/`, `config/`, `contracts/` and `__tests__/`, nothing else. A file in a
   kind folder carries its kind: `actions/<name>.action.ts`, `functions/<name>.function.ts`,
   `listeners/<name>.listener.ts`, `events/<name>.event.ts`, `services/<name>.service.ts`. A test is
   `<name>.test.ts` inside the `__tests__/` beside what it tests. `pnpm academorix structure check --strict` reads all of it.
3. **Services do not import each other.** Call `~encore/clients`, or publish and subscribe to typed, versioned events.
   A service of one product that reaches into another product's code is a new cross-product import and fails the
   boundary check (`pnpm academorix check boundaries`); the existing ones are the baseline in `.generated/`.
4. **Tenant and scope come from the session**, never from a request; every tenant-owned table has RLS ENABLE + FORCE and
   every query runs inside `withTenant` / `withScope`.
5. **Secrets** are read through `readAppSecret()` (`platform/service-kit/secrets.ts`); tests never call real providers.
6. **Encore tests** run on the box runner (`encore test`), never from an agent's shell; write them with the change.
7. **Generated files** (`src/service.declaration.ts` outputs, the Encore client under `packages/academorix/api`, the
   catalogues) are never edited by hand: change the source and run the generator (`pnpm academorix merge regen`).

## Where things are

| What | Where |
| --- | --- |
| Shared wiring (AuthData, authz, idempotency, errors, cache cluster, contracts) | `platform/service-kit/` |
| Test runner, shards and weights | `scripts/test.mjs`, `scripts/test-shards.ts`, `scripts/test-weights.json` |
| Typed client generator | `scripts/gen-client.mjs` (`gen:client`, `gen:client:check`) |
| Help corpus generators | `scripts/help-corpus-gen.ts`, `scripts/public-help-corpus-gen.ts` |
| Vitest config | `vitest.config.ts` |
