# tenancy

Accounts, academies (tenants), business entities, each academy's scope levels and its scope
tree (`ltree`). Rules come from `@academorix/domain` (`checkScopePlacement`,
`previewScopeLevelChange`, `scopeLabelFromName`); this service maps them onto rows.

| Endpoint                    | Method | Path                                       | Auth     | Notes                                                                                                |
| --------------------------- | ------ | ------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------- |
| `context`                   | GET    | `/tenancy/context`                         | yes      | `TenancySnapshot` for `TenantProvider`                                                               |
| `saveScopeNode`             | POST   | `/tenancy/scopes`                          | yes      | create / rename / move; `structure.edit`; `Idempotency-Key`                                          |
| `setScopeLevels`            | POST   | `/tenancy/scope-levels`                    | yes      | `dryRun` preview or commit; `Idempotency-Key`                                                        |
| `account`                   | GET    | `/account`                                 | yes      | `settings.tenant.view`                                                                               |
| `accountAcademies`          | GET    | `/account/academies`                       | yes      |                                                                                                      |
| `businessEntities`          | GET    | `/account/entities`                        | yes      |                                                                                                      |
| `createBusinessEntity`      | POST   | `/account/entities`                        | yes      | `settings.tenant.edit`; `Idempotency-Key`                                                            |
| `updateBusinessEntity`      | PATCH  | `/account/entities/:id`                    | yes      | `Idempotency-Key`                                                                                    |
| `setBusinessEntityStatus`   | PUT    | `/account/entities/:id/status`             | yes      | idempotent transition                                                                                |
| `resolveScope`              | POST   | `/internal/tenancy/resolve-scope`          | internal | node path for services that denormalise `scope_path`                                                 |
| `tenantSummaries`           | POST   | `/internal/tenancy/tenant-summaries`       | internal |                                                                                                      |
| `provisionTenant`           | POST   | `/internal/tenancy/provision`              | internal | account + tenant + levels + root node                                                                |
| `workflowRuns`              | GET    | `/tenancy/workflows/runs`                  | yes      | background processes (`workflows.view`): this service's workflow runs |
| `workflowRun`               | GET    | `/tenancy/workflows/runs/:id`              | yes      | one run: steps, attempts, errors, facts (`workflows.view`) |
| `retryWorkflow`             | POST   | `/tenancy/workflows/runs/:id/retry`        | yes      | `workflows.manage`; audited; `Idempotency-Key` |
| `cancelWorkflow`            | POST   | `/tenancy/workflows/runs/:id/cancel`       | yes      | `workflows.manage`; finished steps undone; audited; `Idempotency-Key` |
| `tickWorkflows`             | POST   | `/internal/tenancy/workflows/tick`         | internal | cron every 1 min: adopt nodes stuck in provisioning, then due steps, outbox, retention |
| `seed`                      | POST   | `/dev/seed`                                | none     | demo world; **local / development only** (`lib/seed/policy.ts`; not_found elsewhere)                 |
| `seedTestAcademy`           | POST   | `/internal/tenancy/seed-test-academy`      | internal | one labelled test academy; staging (explicit operator call), local, development — never production   |
| `workspaceSlugAvailability` | GET    | `/signup/slug-availability`                | none     | format / reserved / taken + a suggestion; 120 / h per IP                                             |
| `createAcademy`             | POST   | `/signup/academy`                          | yes      | verified account → academy on a 15-day Pro trial (see below); `Idempotency-Key`; 3 / day per account, 10 / day per IP |
| `academyPlan`               | GET    | `/tenancy/plan`                            | yes      | the academy's plan, status (trialing / active / read_only), trial end, days left, limits, branch usage |
| `choosePlan`                | POST   | `/tenancy/plan/choose`                     | yes      | Starter / Pro / Business (`settings.billing.manage`); record-only where Stripe isn't configured (refused where it is); works while read-only |
| `academyBilling`            | GET    | `/tenancy/billing`                         | yes      | Stripe Billing subscription + invoices (invoices for `settings.billing.manage`); `configured: false` without a key |
| `subscribeAcademyPlan`      | POST   | `/tenancy/billing/subscribe`               | yes      | `settings.billing.manage`; Checkout the first time (trial carries over), then in-place change with proration; `Idempotency-Key`; read-only exempt |
| `billingPortal`             | POST   | `/tenancy/billing/portal`                  | yes      | `settings.billing.manage`; Stripe-hosted portal link (card, receipts, cancel); read-only exempt |
| `stripeBillingWebhook`      | POST (raw) | `/webhooks/stripe/billing`             | **public** | `StripeBillingWebhookSecret`; `customer.subscription.*`, `invoice.paid`, `invoice.payment_failed` → dunning → plan status |
| `planLimits`                | POST   | `/internal/tenancy/plan-limits`            | internal | the caller's plan id + status (people / iam enforce the limits)                                      |
| `planState`                 | POST   | `/internal/tenancy/plan-state`             | internal | whether a tenant is read-only — called by identity's authHandler                                     |
| `setAcademyPlan`            | POST   | `/internal/tenancy/plan`                   | internal | sales and tests (`status: "trialing"` starts a fresh trial)                                          |
| `trialSweep`                | POST   | `/internal/tenancy/trial-sweep`            | internal | cron hourly (`jobs.ts`): day-10 / day-14 reminders, `read_only` after day 15                         |
| `myOrganizations`           | GET    | `/me/organizations`                        | yes      | the switcher: organizations + academies in reach (`member` = can open); no active academy needed     |
| `createOrganization`        | POST   | `/organizations`                           | yes      | an empty organization the caller owns; verified account; 5 / day per user; `Idempotency-Key`          |
| `renameOrganization`        | PATCH  | `/organizations/:id`                       | yes      | organization owner / admin; audited in each academy; `Idempotency-Key`                               |
| `createOrganizationAcademy` | POST   | `/organizations/:id/academies`             | yes      | owner / admin; the sign-up flow inside the organization; 10 / day per user; `Idempotency-Key`        |
| `createStandaloneAcademy`   | POST   | `/academies`                               | yes      | a new organization + academy (= `/signup/academy`, same limits and idempotency namespace)             |
| `moveAcademyToOrganization` | POST   | `/organizations/:id/academies/move`        | yes      | owner of both organizations; own entities move along; `academy.moved`; `Idempotency-Key`             |
| `organizationMembersList`   | GET    | `/organizations/:id/members`               | yes      | owner / admin; name + email from identity                                                            |
| `addOrganizationMember`     | POST   | `/organizations/:id/members`               | yes      | owner (admin: viewers); by email; access applied per academy, `skipped` when a plan is full          |
| `updateOrganizationMember`  | PATCH  | `/organizations/:id/members/:userId`       | yes      | role / reach; never leaves the organization ownerless                                                |
| `removeOrganizationMember`  | DELETE | `/organizations/:id/members/:userId`       | yes      | remove, or leave with your own id; the organization's grants are revoked everywhere                  |
| `organizationHome`          | GET    | `/organizations/:id/home`                  | yes      | the roll-up across academies in reach; safeguarding count for owner / admin only                     |
| `refreshStaleRollups`       | POST   | `/internal/tenancy/rollups/refresh`        | internal | cron every 10 min (`org-jobs.ts`): dirty or hour-old roll-ups                                        |
| `backfillOrganizationOwners`| POST   | `/internal/tenancy/organizations/backfill-owners` | internal | cron every 6 h: owner of every academy of a memberless organization becomes its owner          |

**Creating a node** inserts it `provisioning` and, in the same transaction, starts the durable
`provision-scope-node` workflow (`workflows.ts`, `@academorix/workflows`, ADR 0030): announce
`scope-changed created` → activate → announce `activated`, both events through the workflow outbox
(published only after their step commits). A crash anywhere resumes from the stored step; activation
retries 5 times, then the node is withdrawn (archived + `archived`). The workflow tick adopts any node
left in `provisioning` for 2 minutes without a run (created before runs existed). Runs show in Settings →
Background processes.

**Moving a node** rewrites every path under it in one statement and publishes `moved` with
`oldPath`; iam (and every future service with a `scope_path` column) rewrites its copies.

Events: `scope-changed` v1, `trial-reminder` v1 (`events.ts`). Publishes `audit-recorded` v1 for every write.

**Self-serve sign-up** (`signup.ts`): a verified account (identity's `accountStatus`) founds an
academy — `provisionTenant` (country, language, currency from the country, sports; levels academy
→ branch → team), one "Main branch", the `tenant_plans` row (`pro`, `trialing`, `self_serve`, trial ends in 15 days), the founder's
membership (identity) and owner grant (iam's `grantFounder`, only while the academy has no grants),
the session switched into it (identity's `switchTenant`), and `academy.created` + `plan.changed`
audit events. Steps 2+ run with AuthData the server builds for the new tenant.

**Organizations** (BL 2.12, `organizations.ts`, `org-access.ts`, `rollups.ts`, `org-jobs.ts`;
ADR 0011): an organization is an `accounts` row; `account_members` (migration 12 + 13) says who
belongs to it — owner / admin / viewer, with a reach (`academy_ids`, null = every academy). Rules are
`@academorix/domain` `organizations.ts`. A role is layered on per-academy grants: in each academy in
reach the member gets the academy membership and one iam grant of the same role on the root, tagged
`origin_account_id` (`iam.syncOrganizationGrant`, AuthData bound to that academy); out of reach, or
removed, exactly those grants are revoked. The home reads `academy_rollups` (RLS, one row per
academy) under each academy's own tenant context: events mark rows dirty (`invoice-changed`,
`athlete-registered`, `enrollment-changed`, `safety-alert` `concern_raised` → `rollup_concerns`), the
cron recomputes them from `reports.academyRollupFigures`. Moving an academy moves its own business
entities (policy `business_entities_own_academy`, migration 13) and refuses while one is shared.

**Closing and erasing an academy** (`erasure.ts`, `erasure-run.ts`, migrations 14–15; policy
`docs/policies/tenant-erasure.md`, ADR 0013): `GET /tenancy/closure`, `POST /tenancy/close` (owner,
fresh authenticator code via identity `stepUpFresh` + the typed academy name) and
`POST /tenancy/close/cancel`; operators go through support (`/internal/tenancy/erasure/request|cancel`,
reason required). `closing` is read-only for 30 days (`lib/read-only.ts`), then the hourly
`tenancy-erasure-sweep` snapshots the retention settings (never below the floors), sets `erasing`
and publishes `tenancy.tenant-erasure-requested` v1 `due`; every service erases its own rows
(`lib/tenant-erasure.ts`), reports through `recordErasureStep`, and tenancy marks the academy
`erased` (an anonymised tombstone) once all have; kept financial / safeguarding / audit rows are
purged when the date each service reported arrives (`purge`).

**Plans** (`plans.ts`, `tenant_plans`, RLS ENABLE + FORCE): one row per academy; no row = an academy
we provisioned (no limits). Limits come from `@academorix/domain` `ACADEMY_PLANS` and are enforced
where things are created: branches here (`saveScopeNode`, `setScopeLevels`), athletes in people
(`placeChild`, import, reactivate), staff logins in iam (`createGrant` of a staff role). A refusal
is `failed_precondition` with field error `plan_limit` (`lib/plan-limits.ts`).

**Trial and read-only** (owner decision 2026-10-03, migration 6): no Free plan. Sign-up starts a
15-day trial on Pro (its limits; the athlete allowance is a stop while trialing). The hourly
`tenancy-trial-sweep` publishes `trial-reminder` v1 on day 10 and day 14 (once each,
`trial_reminder_day`) to the academy's `settings.billing.manage` holders — notifications sends it
in-app + email — and writes `read_only` once the trial has passed (the clock already counts it as
read-only before that). Read-only is enforced centrally: identity's authHandler sets
`AuthData.tenantReadOnly` from `planState`, and `lib/read-only.ts`'s `readOnlyGuard` middleware
(mounted by every service except identity) refuses every exposed, authenticated non-GET call with
`failed_precondition` "Choose a plan to keep working" + field error `plan_status`/`read_only`;
reads are untouched; `choosePlan` is exempt. Nothing is deleted. Migration 6 moved academies on
the retired Free plan to a fresh 15-day Pro trial counted from the migration.

## Console structure (BE-2, 2026-09-30) — `console.ts`

`GET /tenancy/structure` · `GET|POST /tenancy/seasons` · `GET /tenancy/seasons/:id` ·
`PUT /tenancy/seasons/:seasonId/status` · `GET /tenancy/sports` ·
`PUT /tenancy/sports/:sportKey/{enabled,terminology}` · `POST /tenancy/branches` ·
`GET /tenancy/regions` · `PUT /tenancy/regions/move` · `PUT /tenancy/regions/:regionId/archive` ·
`GET|POST /tenancy/teams` (`upsertTeam`: create a team node + profile + coaches) ·
`GET /tenancy/teams/:teamId` · `GET /tenancy/my-teams` · `GET /tenancy/staff` · internal
`joinStaff` (iam's accepted invite). Reads `structure.view`; writes `structure.edit`
(`teams.create` on the branch for teams). New tables `structure_regions` (commercial regions;
one derived from the country until saved) and `structure_nodes` (branch / organization profiles),
RLS ENABLE + FORCE. Season windows / age rules are not stored per season yet (answered empty).
Fixed: moving a scope node (`saveNode`) failed with "invalid positions" (ltree `subpath` on the
node itself).

## Tenant context, archive, invoicing map (OPS, 2026-10-03) — `tenant-context.ts`

| Method                  | Verb | Path                                  | Notes                                                        |
| ----------------------- | ---- | ------------------------------------- | ------------------------------------------------------------ |
| `saveBillingRegion`     | POST | `/tenancy/billing-regions`            | create / edit a commercial region (currency, tax, locale, time zone, countries) and move branches under it; `structure.edit` |
| `tenantContext`         | GET  | `/tenancy/tenant-context`             | tenant, regions, branches, seasons, active season; any member |
| `archiveStructure`      | POST | `/tenancy/archive/:resource`          | `teams` / `branches`; structure.edit on the node; refused while athletes are enrolled / teams are active |
| `invoicingMap`          | POST | `/internal/tenancy/invoicing-map`     | internal (commerce): entities with masked tax numbers + each node's invoicing entity |


## Demo world (owner decision 2026-10-04) — `demo-run.ts`, `demo-ops.ts`, `demo-world-*.ts`

Every non-production environment holds the same full demo world; production never seeds or wipes,
refused in code (`../../lib/seed/policy.ts`).

| Endpoint | Exposure | Does |
| --- | --- | --- |
| `POST /ops/seed-demo`, `POST /ops/reset-demo` | public, `auth: false`, guarded: seed policy → per-IP rate limit → `X-Seed-Key` vs secret `SeedKey` (constant time) — every refusal `not_found`; `Idempotency-Key` required; reset also `{ confirm: <env name> }` | queue a demo-world run (Pub/Sub `demo-seed-requested`, worker `demo-seed-worker`); reset first empties every app table of every service (each service's private `purgeAll`, `demo-purge.ts`) |
| `GET /ops/seed-demo/runs/:runId` | same guards | status + result (steps, coverage) from the cache, 72 h |
| `POST /dev/seed-world` | open, local / development only | the same run for a local backend (`pnpm seed:dev`) |
| `runDemoSeed`, `demoTenantIds` | private | the run, synchronously (coverage test) |

The run: `seedDemoTenancy` (`dev-seed.ts`), the per-service seeds (`development.seedGoalsDemo`,
`commerce.seedCommerceDemo`, `notifications.seedOpsDemo` / `seedCompetitionDemo`), the areas
(`demo-world-platform|operations|money|development|care.ts`, through `~encore/clients`), then every
service's `demoCoverage` (rows per tenant-owned table; `../../lib/seed/tenant-data.ts`). Each service's
`demo-data.ts` holds its private `demoCoverage` (and any demo writer it needs), `demo-purge.ts` its `purgeAll`.
Secrets declared here: `SeedKey` (`secrets.ts`). Runbook: `docs/staging.md`; accounts:
`docs/DEMO-ACCOUNTS.md`.

**Subscription billing** (ADR 0006, `billing.ts`, `billing-provider.ts`, `tenant_subscriptions`,
RLS ENABLE + FORCE, migration 10): Stripe Billing on the platform account. Prices are found by
`lookup_key` (`academorix_<plan>_<interval>_aed_<amount>`) and created from `ACADEMY_PLANS` on first
use. Dunning → plan status via `planStatusForSubscription`: active / trialing → active, past_due keeps
working (`billingStatus` on `GET /tenancy/plan`, console banner), unpaid / canceled → read_only. An
older webhook event never overwrites a newer state (`provider_event_at`). Local / test: a fake
provider (checkout completes at once); elsewhere without `StripeSecretKey` billing reports
`configured: false`.
