# Academorix backend (`@academorix/backend`)

One Encore.ts application (`encore.app`, local id only until it is linked to Encore Cloud)
over Postgres, with MikroORM v6 on each service's own `SQLDatabase` connection.

```text
services/
  encore.app            the one app; global CORS lives here (a service never sets CORS)
  lib/                  shared wiring: AuthData, authz, idempotency, errors, audit message, cache cluster, contracts
  platform/             identity, iam, tenancy, audit, config, settings, files, notifications, presence,
                        live, activity, support, ai, person-registry, onboarding, ocr, verification,
                        wallet, webhooks, website
  academy/              structure, people, scheduling, attendance, facilities, competition, calendar-sync, front-desk
  coaching/             development, studio, studio-sync, wearables
  care/                 safety, medical, documents
  money/                commerce, finance
  comms/                messaging, marketing, site-sync
  insights/             reports, assistant
  scripts/              test.mjs (turbo ↔ encore test), seed-dev.mjs, gen-client.mjs, settings-gen.ts
packages/figentra/db             @academorix/db — MikroORM helpers shared by every service
```

The domain folders are only a filing scheme: Encore identifies a service by
`new Service("<name>")`, so service, database, topic and endpoint names are the folder's leaf name
and do not change when a service moves between folders.

Each service owns: `encore.service.ts`, `db.ts` (one `SQLDatabase`), `entities.ts`
(`defineEntity`, no decorators), `orm.ts`, `migrations/` (plain SQL, applied by Encore),
`events.ts` when it publishes a topic, `cache.ts` (keyspaces), `README.md`, `AGENTS.md`
(with a PII table), `isolation.test.ts` and `migrations.test.ts`.

## Run it

Needs the Encore CLI and Docker (OrbStack) for local Postgres + Redis.

```bash
pnpm install
pnpm --filter @academorix/backend dev            # encore run → http://127.0.0.1:4000, dashboard :9400
ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/backend seed:dev   # demo world (local / development only)
pnpm --filter @academorix/backend test           # encore test (all services; zero secrets)
pnpm --filter @academorix/backend typecheck      # encore gen wrappers + tsc
pnpm --filter @academorix/backend gen:client     # typed client → packages/academorix/api/src/generated/ (commit it)
pnpm --filter @academorix/backend gen:client:check   # CI: fails when the committed client is stale
```

## Frontends against the local backend

Both apps default to the fixture adapter. The HTTP adapter (`@academorix/api/http`,
`createHttpClient`) serves each contract method from its Encore endpoint where one is mapped
(`packages/academorix/api/src/http/routes.ts`) and from the fixture otherwise, signed in as the same person
(the dev seed loads the fixture world, so the demo accounts exist on both sides). A service's
mapped methods go over http once it is switched on — by default `tenancy`, `identity`, `audit`,
`people`, `scheduling`, `attendance`; `pnpm api:coverage` prints what is http, ready (mapped,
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
EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://<your-LAN-ip>:4000 pnpm mobile
#    (localhost works in the iOS simulator; EXPO_PUBLIC_API_SERVICES widens like the console's)

# end-to-end check of the adapter: its own `encore run` on a free port in the `smoke-http`
# namespace, seed, sign-in as owner + coach, every migrated method, a write round trip
pnpm --filter @academorix/api smoke:http              # add --record to refresh the contract recordings
```

Sign in with a demo account's email and the password you seeded (`reem@elite.academy` owner,
`daniel@elite.academy` coach). A fresh session enters its first academy on the first `me()`.
Local CORS (`encore.app`) and Better Auth's trusted origins include the console dev server
(`:3200`).

`seed:dev` loads the demo world (`lib/seed/demo-world.ts`: Elite Sports Academy and Ace Tennis
Club — scope trees, the demo users, memberships, grants, and on the first run for Elite: teams,
staff, athletes, memberships, sessions) through the services. Where seed data may load is one rule,
`lib/seed/policy.ts` against Encore's environment: the demo world locally and in the Encore
development environment only; staging holds at most one labelled test academy, created on
explicit request (private `tenancy.seedTestAcademy`); production never seeds. The world is loaded once, when Elite is created: a
database seeded by an older seed has the academy but no athletes (use a fresh Encore namespace,
as the smoke test does). Without a demo password, local tools get a session from
`POST /dev/sign-in` (`identity/dev-sign-in.ts`: Encore's local cloud in a development / test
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

**Query guard.** An endpoint file (`**/api*.ts`) never queries through the global `orm.em`;
`tools/scripts/guard-queries.mjs` (run by the services lint, `pnpm queries:check`) fails on it.
A table that is global by design (`known_tenants`, a cron index) is marked
`// guard-queries: global <reason>` on the line or up to two lines above.

**Logs.** Log through `requestLog(log, "<service>", auth)` from
`@academorix/backend-kit/request-log`: it stamps `service`, `tenantID` and `activeScopePath`
from AuthData (never request input). Example: `care/documents/api.ts`.

**Coach scoping.** A console / staff read covers the paths where the caller holds its permission
unconditionally plus the team nodes of their `coach` / `head_coach` grants (`lib/coach-scope.ts`,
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
typed request / response wire types (`lib/contracts`, `*/wire.ts`), checked against the client
contract by `lib/contracts.test.ts`. Cross-tenant misses are `not_found`. Lists are cursor-
paginated (limit ≤ 100). Writes take an `Idempotency-Key` header, deduped for 24h per tenant
in the cache (best effort; money keeps its own durable table).

**Money** will be a double-entry ledger in integer minor units — no mutable balance column.

**Services ↔ packages.** Rules live in packages (`@academorix/domain`, `iam`, `audit`,
`identity`); services hold wiring. Services never import each other's internals: they call
`~encore/clients` or publish typed, versioned events. The one allowed cross-service import is
a `Topic` from another service's `events.ts`.

**Events.** `audit-recorded` v1 (audit), `scope-changed` + structure `team-changed` / `season-changed` / `age-rule-changed` / `window-changed` / `staff-changed` v1 (tenancy — a team IS a scope node, `tenancy/structure.ts`), `grant-changed` v1 (iam), `invoice-issued-for-registration` v1 (commerce), `session-changed` / `trial-session-changed` / `roster-changed` v1 (scheduling), `athlete-updated` / `lead-changed` v1 (people), `athlete-registered` / `enrollment-changed` / `guardian-linked` / `offer-changed` / `lead-message-requested` v1 (people), `card-updated` / `award-issued` v1 (development), `fixture-changed` v1 (competition), `report-digest-requested` v1 (reports), `safety-alert` / `consent-changed` v1 (safety), `medical-status-changed` / `medical-accessed` v1 (medical), `file-uploaded` v1 (files), `flag-override-changed` v1 (config), `studio-record-changed` v1 (studio → presence), `record-changed` v1 (tenancy / people / scheduling → live; ids only), `presence-fanout` / `studio-sync-fanout` / `site-sync-fanout` (internal fan-out hops, `lib/realtime/relay.ts`). Each service publishes
audit events from its own `audit-publish.ts`. Who subscribes to what: the events table in `docs/standards/backend-events.md`. Handlers are exported and
called directly in `*/wiring.test.ts`; they are idempotent upserts (`lib/retry.ts` retries a
concurrent-insert conflict once) and snapshot topics carry a `revision` so a late redelivery
never wins. The interim `sync*` internal endpoints stay for the dev seed and tests.

**Workspace packages are bundled.** `services/tsconfig.json` (and the tsconfigs of `db`, `iam`,
`audit`, `api`) map `@academorix/*` imports to source, so Encore's bundler compiles them into
the app instead of leaving Node to load TypeScript at runtime. Third-party deps those packages
use at runtime (`rrule`, `zod`, …) must be listed in this package's `dependencies`.

## Secrets (names only — a human sets every value)

| Name                            | Service       | Required             | Purpose                                                                                                                           |
| ------------------------------- | ------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `BetterAuthSecret`              | identity      | outside local / test | signs sessions, cookies and tokens                                                                                                |
| `GoogleClientSecret`            | identity      | optional             | Google sign-in (client id: `signIn.google` in `lib/env-config.ts`)                                                                                          |
| `AppleClientSecret`             | identity      | optional             | Sign in with Apple (client id: `signIn.apple` in `lib/env-config.ts`)                                                                                       |
| `MicrosoftClientSecret`         | identity      | optional             | Microsoft sign-in (client id: `signIn.microsoft` in `lib/env-config.ts`)                                                                                    |
| `FootbarClientSecret`           | wearables     | optional (Footbar)   | server-side OAuth code exchange + refresh                                                                                         |
| `FootbarTokenEncryptionKey`     | wearables     | outside local / test | token keyring `<kid>:<base64 32 bytes>[,…]` (first encrypts)                                                                      |
| `FootbarWebhookPathToken`       | wearables     | optional (Footbar)   | unguessable path segment of the unsigned webhook                                                                                  |
| `GoogleCalendarClientSecret`    | calendar-sync | optional             | Google Calendar OAuth                                                                                                             |
| `MicrosoftCalendarClientSecret` | calendar-sync | optional             | Microsoft Graph calendar OAuth                                                                                                    |
| `CloudflareApiToken`            | tenancy       | optional (domains)   | Cloudflare for SaaS custom hostnames for verified academy domains (ADR 0014 §7); unset = no certificate                         |
| `ContextDevApiKey` | tenancy | optional (brand import) | context.dev (formerly Brand.dev) API key: reads an academy's public website brand for `POST /tenancy/branding/import-preview` (plan 2026-11-11 item 12); unset = brand import not configured; not live until the owner signs `docs/policies/dpia-brand-import-context-dev.md` |
| `CalendarTokenEncryptionKey`    | calendar-sync | outside local / test | calendar token keyring                                                                                                            |
| `SettingsEnvelopeKey`           | settings      | outside local / test | keyring `<kid>:<base64 32 bytes>[,…]` that seals each academy's data key for `secret` settings (spec 049)                         |
| `IntercomIdentitySecret`                  | support       | optional (chat)      | Intercom Messenger API secret: signs `intercom_user_jwt` (HS256, 1 h; spec 046); unset = no Messenger                            |
| `SlackOpsWebhook` | support | optional (ops) | Slack incoming-webhook URL: tenant lifecycle posts (sign-up, plan change, suspension, dispute, failed payout; ids only, row 20.41); unset = no posts |
| `BetterStackHeartbeatNotifications` | notifications | optional (production only) | Better Stack heartbeat URL, pinged every 5 min while the delivery path is healthy (notifications DB answers; no delivery or workflow-outbox row pending over 10 min); unset = no ping |
| `BetterStackHeartbeatEmergency` | safety | optional (production only) | Better Stack heartbeat URL, pinged every 5 min while emergency alerts can fan out (safety DB answers; no stored alert unfinished after 2 min); unset = no ping |
| `BetterStackHeartbeatScheduler` | config | optional (production only) | Better Stack heartbeat URL, pinged hourly: the cron scheduler is running; unset = no ping |
| `EsriApiKey` | facilities | optional | Esri API key: satellite imagery on the venue maps (owner item E2), read through `readAppSecret`, sent only to signed-in `facilities.view` members on an Academorix origin; unset = `available: false`, the map keeps its own base style |
| `DiditApiKey` | verification | before KYC goes live | Didit API key: creates verification sessions (row 17.4) |
| `DiditWebhookSecret` | verification | before KYC goes live | verifies Didit's signed webhook; unset = every webhook answers 401 |
| `DiditKycWorkflowId` | verification | before KYC goes live | the Didit workflow id that runs the KYC checks |
| `AppleWalletPassTypeId`, `AppleWalletTeamId` | wallet | optional (Apple Wallet) | the Pass Type ID (`pass.…`) and the Apple team that owns it (row 2.21) |
| `AppleWalletCertificate`, `AppleWalletPrivateKey`, `AppleWalletWwdrCertificate` | wallet | optional (Apple Wallet) | PEMs that sign each .pkpass; any unset = no Apple pass offered |
| `GoogleWalletIssuerId`, `GoogleWalletServiceAccountEmail`, `GoogleWalletPrivateKey` | wallet | optional (Google Wallet) | signs the "Add to Google Wallet" JWT; any unset = no Google link |
| `SanityOpsToken` | website | optional (content bridge) | Sanity **Editor** token (project `8h1qe8ww`, dataset `production`) the Ops > Website Pages / Structure / Redirects screens read and publish with; unset = those screens answer `website_content_unavailable` (503), the public site is unaffected; local work and tests use no token |
| `PickupCodePepper`              | safety        | outside local / test | HMAC key for one-time pickup code hashes (codes are never stored)                                                                 |
| `SesAccessKeyId`, `SesSecretAccessKey` | notifications | only with `email.provider = ses` | Amazon SES sending (default provider stays Resend); empty or `off` = SES off |
| `ResendApiKey`                  | notifications | for real email       | all email, incl. sign-up verification + magic links (identity → notifications); unset ⇒ skipped, links go to the local dev outbox |

`encore secret set --type <local|dev|prod> BetterAuthSecret`. Tests need none.

**Tests never call real providers; local secrets are ignored under `encore test`.** Every secret is
read through `readAppSecret()` (`lib/secrets.ts`), which returns undefined when
`appMeta().environment.type === "test"` — so Stripe, Resend, Twilio, WhatsApp, Footbar, calendar
OAuth, the AI providers and every keyring take their fake / dev-key path even when a value is set
for Local. `encore run` still reads them (local dev may use Stripe test keys). A test that needs the
real-provider code path injects it explicitly. `lib/secrets.test.ts` fails when a file calls a
declared `secret()` directly.

## Tests

`encore test` provisions a Postgres per service and runs Vitest. Every service has:

- `isolation.test.ts` — tenant B gets zero rows / `not_found` for tenant A's data on list, get,
  update and delete (revoke), a raw query outside `withTenant` sees zero rows (RLS fail-closed),
  and an ORM query outside it is refused;
- `migrations.test.ts` — RLS enabled + forced with a tenant policy on every tenant-owned table,
  the global-by-design tables are exactly the known list, and entities match migrations.

`iam/scope-predicate.explain.test.ts` pins the scope predicate's plan: BitmapOr over GiST index
scans (Postgres 18.3). Recorded observation: `scope_path <@ ANY($1::ltree[])` also reached the
GiST index there; `$1::ltree[] @> scope_path` seq-scans.

## Adding a product service (template for the module agents)

1. `services/<name>/`: `encore.service.ts`, `db.ts` (`new SQLDatabase("<name>", { migrations: "./migrations" })`),
   `entities.ts`, `orm.ts` (`serviceOrm({ connectionString: () => db.connectionString, entities })`),
   `cache.ts` (an idempotency keyspace on `lib/cache-cluster`), `audit-publish.ts`, `README.md`,
   `AGENTS.md` (PII table), `isolation.test.ts`, `migrations.test.ts`.
2. Entities: `id: publicIdPk("<kind>")`, `...scopedColumns()` (or `tenantColumns()`),
   `filters: scopedFilters()` (or `tenantFilters()`). Add the id prefix to `@academorix/domain`'s
   `ID_PREFIX` first.
3. Migration: plain SQL; end each tenant-owned table with the `tenantTableSql({ table,
ltreeColumns: ["scope_path"] })` output (RLS ENABLE + FORCE, policy, GiST).
4. Handlers: `const a = tenantCaller()` → `requirePermission(a, "<perm>", path)` →
   `withScope(orm, a, em => …)` (reads) / `idempotent(store, { tenant: a.tenantID, actor:
   idempotencyActor(a), op, key }, …)` (writes) → `recordAudit(a, a.tenantID, …)`. Wire types
   field-for-field with the `@academorix/api` contract, and a line in `lib/contracts.test.ts`.
   Idempotency (`lib/idempotency.ts`, issue register C-37): authorise BEFORE `idempotent()` in new
   code and wherever the stored body is sensitive (a replay answers from the store without running
   the callback, so a check inside it is skipped; with per-caller keys the replay is only the
   caller's own earlier answer, so the ~180 older callbacks that still authorise inside are a
   sweep, not an open leak: `node tools/scripts/idem-sweep.mjs` lists them, heuristically, and the
   list must only shrink); the key is per caller (`actor` is required, so two members reusing one key never share an
   answer); never store a signed or expiring link in the result — return a stable outcome and sign
   the link after the helper returns, and only while the file is still `pending`
   (`tenancy/staff-photos.ts`, `files` `requestUpload`, video-analysis `signedUploadStart`); the
   durable money tables (`commerce` / `finance` `writeOp`) mix the caller into the request hash
   too, and a system or job caller needs a STABLE identity (fixed user id / label) or its own
   retry is refused.
5. Rules stay in `@academorix/domain`; the service maps them onto rows.
6. Subscribe to `scope-changed` if the service stores `scope_path`.
