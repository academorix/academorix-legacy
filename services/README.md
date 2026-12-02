# Academorix backend (`@academorix/backend`)

One Encore.ts application (`encore.app`, local id only until it is linked to Encore Cloud)
over Postgres, with MikroORM v6 on each service's own `SQLDatabase` connection.

```text
services/
  encore.app            the one app; global CORS lives here (a service never sets CORS)
  <product>/<service>/  every Encore service sits at services/<product>/<service>; the product folders are the
                        products of .generated/product-map.json:
    academorix/         assistant, attendance, calendar-sync, development, marketing, messaging, onboarding,
                        people, reports, scheduling, structure, wearables
    care/               documents, medical, safety
    comms/              showcase (new on development; not yet in a product folder)
    community/          community
    competitions/       competition
    desk/               front-desk
    id/                 identity, person-registry
    oversight/          handshake, oversight (Academorix Oversight: authority figures, ACA-845)
    pay/                commerce, finance, wallet
    planner/            planner
    platform/           activity, ai, audit, config, files, forms, iam, live, notifications, ocr, presence,
                        settings, support, tenancy, verification, webhooks, and service-kit (the shared
                        wiring, no Encore service: AuthData, authz, idempotency, errors, audit message,
                        cache cluster, contracts; imported as `#lib/...`)
    showcase/           mediaday
    sites/              site-sync, website
    studio/             studio, studio-sync
    venue/              facilities
    vision/             video-analysis
    workforce/          workforce
  scripts/              test.mjs (turbo ↔ encore test), seed-dev.mjs, gen-client.mjs, settings-gen.ts
packages/figentra/db             @academorix/db — MikroORM helpers shared by every service
```

The product folders place a service by the product it belongs to (`apps/academorix/docs/src/internal/standards/repo-layout.md` section 3). Encore
identifies a service by `new Service("<name>")`, so service, database, topic and endpoint names are the folder's
leaf name and do not change when a service moves between product folders.

Each service owns `encore.service.ts` (the one Encore entry file), `README.md`, `AGENTS.md` (with its PII table),
`CHANGELOG.md`, `assets/` where it has seed data or catalogues, and `src/` with `infra/` (one file per Encore
resource kind), `database/` (the one `SQLDatabase` beside its `migrations/`, `orm.ts`, `entities/`),
`modules/<module>/` (`actions/<name>.action.ts`, `functions/<name>.function.ts`, `listeners/`, `events/`,
`services/`, each with its `__tests__/`) and `__tests__/` for the tests of the service as a whole (isolation,
migrations, wiring).

## Run it

Needs the Encore CLI and Docker (OrbStack) for local Postgres + Redis.

```bash
pnpm install
pnpm --filter @academorix/backend dev            # encore run → http://127.0.0.1:4000, dashboard :9400
ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/backend seed:dev   # demo world (local / development only)
pnpm --filter @academorix/backend test           # encore test (all services; zero secrets)
pnpm --filter @academorix/backend typecheck      # encore gen wrappers + tsc
pnpm gen                                         # from the repo root: typed client, contract, hooks + Refine map (commit them)
pnpm academorix gen api --check                                   # from the repo root (CI): names each stage whose committed output is stale
```

## Frontends against the local backend

Both apps default to the fixture adapter. The HTTP adapter (`@academorix/api/http`,
`createHttpClient`) serves each contract method from its Encore endpoint where one is mapped
(`packages/academorix/api/src/core/http/routes.ts`) and from the fixture otherwise, signed in as the same person
(the dev seed loads the fixture world, so the demo accounts exist on both sides). A service's
mapped methods go over http once it is switched on — by default `tenancy`, `identity`, `audit`,
`people`, `scheduling`, `attendance`; `pnpm academorix api coverage` prints what is http, ready (mapped,
still on the fixture) and fixture-only.

```bash
# 1. backend + seed. The demo password comes from your shell (a human sets it; never write it
#    down). Seeded without one, the demo accounts are passwordless.
pnpm --filter @academorix/backend dev                                     # encore run → :4000
ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/backend seed:dev

# 2. console (Better Auth cookie session, credentials: include) — use localhost, not 127.0.0.1,
#    so the session cookie is same-site with the console
VITE_API_MODE=http VITE_API_URL=http://localhost:4000 pnpm --filter @academorix/console dev
#    optional: VITE_API_SERVICES=all   (every mapped service over http; see api:coverage)

# 3. mobile (bearer session token in SecureStore → short-lived JWT, refreshed on 401)
EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://<your-LAN-ip>:4000 pnpm academorix mobile dev
#    (localhost works in the iOS simulator; EXPO_PUBLIC_API_SERVICES widens like the console's)

# end-to-end check of the adapter: its own `encore run` on a free port in the `smoke-http`
# namespace, seed, sign-in as owner + coach, every migrated method, a write round trip
pnpm --filter @academorix/api smoke:http              # add --record to refresh the contract recordings
```

Sign in with a demo account's email and the password you seeded (`reem@elite.academy` owner,
`daniel@elite.academy` coach). A fresh session enters its first academy on the first `me()`.
Local CORS (`encore.app`) and Better Auth's trusted origins include the console dev server
(`:3200`).

`seed:dev` loads the demo world (`platform/service-kit/seed/demo-world.ts`: Elite Sports Academy and Ace Tennis
Club — scope trees, the demo users, memberships, grants, and on the first run for Elite: teams,
staff, athletes, memberships, sessions) through the services. Where seed data may load is one rule,
`platform/service-kit/seed/policy.ts` against Encore's environment: the demo world locally and in the Encore
development environment only; staging holds at most one labelled test academy, created on
explicit request (private `tenancy.seedTestAcademy`); production never seeds. The world is loaded once, when Elite is created: a
database seeded by an older seed has the academy but no athletes (use a fresh Encore namespace,
as the smoke test does). Without a demo password, local tools get a session from
`POST /dev/sign-in` (`id/identity/src/modules/identity/actions/dev-sign-in.action.ts`: Encore's local cloud in a development / test
environment only — `not_found` anywhere else); the apps' password field needs the password.

## Conventions (non-negotiable)

**Two-layer tenant isolation, plus an ORM guard.**

1. Database: every tenant-owned table has `tenant_id uuid NOT NULL`, `ENABLE` **and** `FORCE
ROW LEVEL SECURITY`, and a policy on `current_setting('app.tenant_id', true)` (template:
   `tenantTableSql()` in `@academorix/db`). Unset ⇒ zero rows. The runtime role
   (`encore-service`) is neither the owner nor BYPASSRLS; FORCE covers the owner too.
2. Application: every query on a tenant-owned table runs inside `withTenant(orm, ctx, em => …)`
   or `withScope(…)`: a forked EntityManager, one transaction, `set_config('app.tenant_id', …,
true)` from AuthData. `withScope` adds the scope predicate over `grantedPaths` (or the
   validated active scope): an OR-expansion of `scope_path <@ $n::ltree`; no grants ⇒ `false`.
3. ORM: tenant-owned entities carry a default-on `tenant` filter with required arguments, so a
   query outside `withTenant` throws instead of running; scoped entities add a `scope` filter.

Tenant and scope come only from AuthData. The one client header read, `X-Scope-Path`, is kept
only inside a granted path.

**Query guard.** An endpoint file (`**/api*.action.ts`) never queries through the global `orm.em`;
`packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs` (run by the services lint, `pnpm academorix check queries`) fails on it.
A table that is global by design (`known_tenants`, a cron index) is marked
`// guard-queries: global <reason>` on the line or up to two lines above.

**Logs.** Log through `requestLog(log, "<service>", auth)` from
`@academorix/backend-kit/request-log`: it stamps `service`, `tenantID` and `activeScopePath`
from AuthData (never request input). Example: `care/documents/src/modules/documents/actions/api.action.ts`.

**Coach scoping.** A console / staff read covers the paths where the caller holds its permission
unconditionally plus the team nodes of their `coach` / `head_coach` grants (`platform/service-kit/coach-scope.ts`,
`staffReadScope`) — never every granted path, so a coach who is also a parent (a tenant-wide
guardian grant) sees only their teams. Coach grants live on the team node; nothing grants a coach
tenant-wide.

**Scope tree.** `tenancy.scopes.path` is `ltree` with a GiST index; a node's primary key is its
scope id. Tables that belong to a node carry `scope_id` + a denormalised `scope_path` (GiST)
and follow `scope-changed` (`moved`) events.

**Ids.** UUIDv7 primary keys (`uuidv7()`); every id at the API boundary is a prefixed public id
(`ath_…`, `scp_…`) via `PublicIdType` — a native `uuid` column the entity sees as the public
id. A wrong prefix is rejected before SQL runs; internal UUIDs never leave the API.

**Endpoints.** `auth: true` by default (public ones say why). One `api()` per operation with
typed request / response wire types (`platform/service-kit/contracts`, `*/wire.ts`), checked against the client
contract by `platform/service-kit/__tests__/contracts.test.ts`. Cross-tenant misses are `not_found`. Lists are cursor-
paginated (limit ≤ 100). Writes take an `Idempotency-Key` header, deduped for 24h per tenant
in the cache (best effort; money keeps its own durable table). A credential in a request or
response (a token, code, password, secret, cookie or a link that carries one) means
`sensitive: true`, so Encore keeps no payload in traces; `packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs`
enforces it (`apps/academorix/docs/src/internal/standards/security.md` section 2).

**Money** is a double-entry ledger in integer minor units (`services/pay/commerce/src/modules/commerce/services/ledger.service.ts`): no
entity stores a balance or an amount paid; both are sums over the ledger.

**Services ↔ packages.** Rules live in packages (`@academorix/domain`, `iam`, `audit`,
`identity`); services hold wiring. Services never import each other's internals: they call
`~encore/clients` or publish typed, versioned events. The one allowed cross-service import is
a `Topic` from another service's `events.ts`.

**Events.** `audit-recorded` v1 (audit), `scope-changed` + structure `team-changed` / `season-changed` / `age-rule-changed` / `window-changed` / `staff-changed` v1 (tenancy — a team IS a scope node, `platform/tenancy/src/modules/tenancy/actions/structure.action.ts`), `grant-changed` v1 (iam), `invoice-issued-for-registration` v1 (commerce), `session-changed` / `trial-session-changed` / `roster-changed` v1 (scheduling), `athlete-updated` / `lead-changed` v1 (people), `athlete-registered` / `enrollment-changed` / `guardian-linked` / `offer-changed` / `lead-message-requested` v1 (people), `card-updated` / `award-issued` v1 (development), `fixture-changed` v1 (competition), `report-digest-requested` v1 (reports), `safety-alert` / `consent-changed` v1 (safety), `medical-status-changed` / `medical-accessed` v1 (medical), `file-uploaded` v1 (files), `flag-override-changed` v1 (config), `studio-record-changed` v1 (studio → presence), `record-changed` v1 (tenancy / people / scheduling → live; ids only), `presence-fanout` / `studio-sync-fanout` / `site-sync-fanout` (internal fan-out hops, `platform/service-kit/realtime/relay.ts`). Each service publishes
audit events from its own `audit-publish.ts`. Who subscribes to what: the events table in `apps/academorix/docs/src/internal/standards/backend-events.md`. Handlers are exported and
called directly in `*/wiring.test.ts`; they are idempotent upserts (a
concurrent-insert conflict is retried once) and snapshot topics carry a `revision` so a late redelivery
never wins. The interim `sync*` internal endpoints stay for the dev seed and tests.

**Workspace packages are bundled.** `services/tsconfig.json` (and the tsconfigs of `db`, `iam`,
`audit`, `api`) map `@academorix/*` imports to source, so Encore's bundler compiles them into
the app instead of leaving Node to load TypeScript at runtime. Third-party deps those packages
use at runtime (`rrule`, `zod`, …) must be listed in this package's `dependencies`.

## Secrets (names only — a human sets every value)

The names, the service that reads each, when it is needed, and how to generate, set and rotate a value are in
[`apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`](../apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md) (the wallet, verification,
ad-conversion and single sign-on secrets are in its "Secrets read by one service" section).
`pnpm academorix secrets doctor` prints the complete list of declared names from the code (names only).
A human sets every value; staging needs `--env staging` (runbook "How to set a secret"). Tests need none.

Also read by the code and not yet listed in that runbook:

| Name | Service | Required | Purpose |
| ---- | ------- | -------- | ------- |
| `BetterStackHeartbeatNotifications` | notifications | optional (production only) | Better Stack heartbeat URL, pinged every 5 min while the delivery path is healthy (notifications DB answers; no delivery or workflow-outbox row pending over 10 min); unset = no ping |
| `BetterStackHeartbeatEmergency` | safety | optional (production only) | Better Stack heartbeat URL, pinged every 5 min while emergency alerts can fan out (safety DB answers; no stored alert unfinished after 2 min with no live hand-off attempt); unset = no ping |
| `BetterStackHeartbeatScheduler` | config | optional (production only) | Better Stack heartbeat URL, pinged hourly: the cron scheduler is running; unset = no ping |
| `BetterStackHeartbeatLatePickups` | safety | optional (production only) | Better Stack heartbeat URL, pinged after every finished run of `safety-late-pickups` (5 min); unset = no ping (ACA-2933) |
| `BetterStackHeartbeatCommerceRelay` | commerce | optional (production only) | Better Stack heartbeat URL, pinged after every finished run of `commerce-outbox-relay` (1 min); unset = no ping (ACA-2933) |
| `BetterStackHeartbeatReconcile` | commerce | optional (production only) | Better Stack heartbeat URL, pinged after every finished run of `commerce-reconcile` (daily 04:30 UTC); unset = no ping (ACA-2933) |
| `BetterStackHeartbeatAccountErase` | identity | optional (production only) | Better Stack heartbeat URL, pinged after every finished run of `identity-erase-deleted-accounts` (hourly); unset = no ping (ACA-2933) |
| `BetterStackHeartbeatMedicalFlags` | medical | optional (production only) | Better Stack heartbeat URL, pinged after every finished run of `medical-alert-flag-republish` (hourly); unset = no ping (ACA-2933) |
| `BetterStackHeartbeatMessagingRetention` | messaging | optional (production only) | Better Stack heartbeat URL, pinged after every finished run of `messaging-retention` (daily 03:30 UTC); unset = no ping (ACA-2933) |
| `BetterStackHeartbeatPubsubCanary` | config | optional (production only) | Better Stack heartbeat URL, pinged when a Pub/Sub canary (published every 5 min on `monitoring-canary`) reaches its subscriber within 15 min AND safety's `safety-dsl-rota` routing is healthy (no delay, retry or dead letter past its limit; `apps/academorix/docs/src/internal/runbooks/incident.md` §5b); unset = no ping (ACA-2933) |
| `EsriApiKey` | facilities | optional | Esri API key: satellite imagery on the venue maps (owner item E2), read through `readAppSecret`, sent only to signed-in `facilities.view` members on an Academorix origin; unset = `available: false`, the map keeps its own base style |

**Tests never call real providers; local secrets are ignored under `encore test`.** Every secret is
read through `readAppSecret()` (`platform/service-kit/secrets.ts`), which returns undefined when
`appMeta().environment.type === "test"` — so Stripe, Resend, Twilio, WhatsApp, Footbar, calendar
OAuth, the AI providers and every keyring take their fake / dev-key path even when a value is set
for Local. `encore run` still reads them (local dev may use Stripe test keys). A test that needs the
real-provider code path injects it explicitly. `platform/service-kit/__tests__/secrets.test.ts` fails when a file calls a
declared `secret()` directly.

## Tests

`encore test` provisions a Postgres per service and runs Vitest. Every service has:

- `isolation.test.ts` — tenant B gets zero rows / `not_found` for tenant A's data on list, get,
  update and delete (revoke), a raw query outside `withTenant` sees zero rows (RLS fail-closed),
  and an ORM query outside it is refused;
- `migrations.test.ts` — RLS enabled + forced with a tenant policy on every tenant-owned table,
  the global-by-design tables are exactly the known list, and entities match migrations.

`platform/iam/src/__tests__/scope-predicate.explain.test.ts` pins the scope predicate's plan: BitmapOr over GiST index
scans (Postgres 18.3). Recorded observation: `scope_path <@ ANY($1::ltree[])` also reached the
GiST index there; `$1::ltree[] @> scope_path` seq-scans.

## Adding a product service (template for the module agents)

1. `services/<product>/<name>/`: `encore.service.ts`, `src/database/database.ts` (`new SQLDatabase("<name>", { migrations: "./migrations" })`,
   re-exported by `src/infra/database.ts`), `src/database/entities/entities.ts`, `src/database/orm.ts`
   (`serviceOrm({ connectionString: () => db.connectionString, entities })`), `src/infra/cache.ts` (an idempotency keyspace on
   `platform/service-kit/cache-cluster`), `src/modules/<module>/` with its actions and `__tests__/`, `README.md`, `AGENTS.md`
   (PII table), `CHANGELOG.md`, and in `src/__tests__/` the `isolation.test.ts` and `migrations.test.ts`. The product is the
   product of `.generated/product-map.json`; `pnpm academorix gen service` writes the layout.
2. Entities: `id: publicIdPk("<kind>")`, `...scopedColumns()` (or `tenantColumns()`),
   `filters: scopedFilters()` (or `tenantFilters()`). Add the id prefix to `@academorix/domain`'s
   `ID_PREFIX` first.
3. Migration: plain SQL; end each tenant-owned table with the `tenantTableSql({ table,
ltreeColumns: ["scope_path"] })` output (RLS ENABLE + FORCE, policy, GiST).
4. Handlers: `const a = tenantCaller()` → `requirePermission(a, "<perm>", path)` →
   `withScope(orm, a, em => …)` (reads) / `idempotent(store, { tenant: a.tenantID, actor:
   idempotencyActor(a), op, key }, …)` (writes) → `recordAudit(a, a.tenantID, …)`. Wire types
   field-for-field with the `@academorix/api` contract, and a line in `platform/service-kit/__tests__/contracts.test.ts`.
   Idempotency (`platform/service-kit/idempotency.ts`, issue register C-37): authorise BEFORE `idempotent()` in new
   code and wherever the stored body is sensitive (a replay answers from the store without running
   the callback, so a check inside it is skipped; with per-caller keys the replay is only the
   caller's own earlier answer, so the older callbacks that still authorise inside are a
   sweep, not an open leak: `pnpm academorix api idem-sweep [path]` lists them, heuristically,
   and the list must only shrink; `services/platform` is clear (ACA-830), and a callback whose
   not-found is only the row's own existence says `idem-sweep: checked`); the key is per caller (`actor` is required, so two members reusing one key never share an
   answer); never store a signed or expiring link in the result — return a stable outcome and sign
   the link after the helper returns, and only while the file is still `pending`
   (`platform/tenancy/src/modules/staff/actions/staff-photos.action.ts`, `files` `requestUpload`, video-analysis `signedUploadStart`); the
   durable money tables (`commerce` / `finance` `writeOp`) mix the caller into the request hash
   too, and a system or job caller needs a STABLE identity (fixed user id / label) or its own
   retry is refused.
5. Rules stay in `@academorix/domain`; the service maps them onto rows.
6. Subscribe to `scope-changed` if the service stores `scope_path`.
