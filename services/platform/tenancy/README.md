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
| `reconcileProvisioning`     | POST   | `/internal/tenancy/reconcile-provisioning` | internal | cron every 5 min                                                                                     |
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
| `trialSweep`                | POST   | `/internal/tenancy/trial-sweep`            | internal | cron hourly (`jobs.ts`): day-10 / day-14 reminders, nurture tips (days 1, 2, 4, 8, 13), `read_only` after day 15 |

**Creating a node** inserts it `provisioning`, publishes `scope-changed` (`created`), activates
it, publishes `activated`. A crash between the two steps leaves it `provisioning`; the
reconcile cron activates nodes stuck for more than 2 minutes.

**Moving a node** rewrites every path under it in one statement and publishes `moved` with
`oldPath`; iam (and every future service with a `scope_path` column) rewrites its copies.

Events: `scope-changed` v1, `trial-reminder` v1, `trial-activated` v1 (`events.ts`). Subscribes to people `athlete-registered` and scheduling `session-changed` (trial activation, below). Publishes `audit-recorded` v1 for every write.

**Self-serve sign-up** (`signup.ts`): a verified account (identity's `accountStatus`) founds an
academy — `provisionTenant` (country, language, currency from the country, sports; levels academy
→ branch → team), one "Main branch", the `tenant_plans` row (`pro`, `trialing`, `self_serve`, trial ends in 15 days), the founder's
membership (identity) and owner grant (iam's `grantFounder`, only while the academy has no grants),
the session switched into it (identity's `switchTenant`), and `academy.created` + `plan.changed`
audit events. Steps 2+ run with AuthData the server builds for the new tenant.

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

**Trial nurture** (`trial-nurture.ts`, migration 13): a self-serve trial (one with a
`trial_activations` row) also gets one getting-started tip from the same sweep on trial days 1,
2, 4, 8 and 13 (`TRIAL_NURTURE`: create the structure → add athletes → first session → invite a
coach → first invoice; copy `apps/reels/content/email-trial.md`). Each step is claimed once in
`trial_nurture_sends` and `trial-nurture` v1 is published in the same transaction, so cron
re-runs never send twice. A step already done is recorded `skipped` and nothing is sent (no tip is
pulled forward: the copy is day-anchored). Done is read from tenancy's own tables: a team node
(`scopes`), >= 10 athletes / >= 1 session / >= 1 issued invoice in `trial_activation_signals`
(people `athlete-registered`, scheduling `session-changed`, commerce `invoice-changed`, kept for
the whole trial; activation still counts only the 72 h window), a coach-titled `structure_staff`
record that isn't a recipient (a pending iam invite doesn't count). Reminder and tip days never
coincide; the day-14 reminder email is the sequence's "choose your plan" email (notifications).
No tip once a plan is chosen, after the trial ends, or for a provisioned academy.

**Trial activation** (`activation.ts`, migration 12, launch metric `trial_activated` —
`docs/runbooks/marketing-analytics.md`): an academy is activated when, within 72 h of creation, it
has ≥ 10 athletes and ≥ 1 scheduled session (`TRIAL_ACTIVATION` in `@academorix/domain`).
`POST /signup/academy` writes one `trial_activations` row (window start; the founder's analytics
consent from the console's `attribution` field, and — only with consent — the GA4 client id, the
pricing-card plan and the first-touch `utm_*`, scrubbed like `p.utm()`). Subscriptions
`tenancy-trial-activation-athletes` (`athlete-registered`) and `tenancy-trial-activation-sessions`
(`session-changed`, `created`, not cancelled) keep the distinct ids inside the window in
`trial_activation_signals`; the message that crosses the threshold sets `activated_at` +
`hours_to_activate` under a row lock and publishes `trial-activated` v1 in the same transaction
(exactly one per academy; dedupeKey `trial-activated:<tenantId>`). `tenancy-trial-activated-ga4`
sends `trial_activated` (`plan`, `hours_to_activate`, `utm_*`, catalog-sanitized) over the GA4
Measurement Protocol only with consent, once (`analytics_sent_at`); `ga4MeasurementId`
(`lib/env-config.ts`) or the secret `GA4MeasurementApiSecret` unset → a warning, nothing sent.
Academies without a row (sales, demo, seed) never activate.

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
Secrets declared here: `SeedKey`, `GA4MeasurementApiSecret` (`secrets.ts`). Runbook: `docs/staging.md`; accounts:
`docs/DEMO-ACCOUNTS.md`.

**Subscription billing** (ADR 0006, `billing.ts`, `billing-provider.ts`, `tenant_subscriptions`,
RLS ENABLE + FORCE, migration 10): Stripe Billing on the platform account. Prices are found by
`lookup_key` (`academorix_<plan>_<interval>_aed_<amount>`) and created from `ACADEMY_PLANS` on first
use. Dunning → plan status via `planStatusForSubscription`: active / trialing → active, past_due keeps
working (`billingStatus` on `GET /tenancy/plan`, console banner), unpaid / canceled → read_only. An
older webhook event never overwrites a newer state (`provider_event_at`). Local / test: a fake
provider (checkout completes at once); elsewhere without `StripeSecretKey` billing reports
`configured: false`.
