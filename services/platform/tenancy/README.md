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
| `organizationBilling`       | GET    | `/account/billing`                         | yes      | `settings.billing.manage` + organization owner / admin; usage vs plan, add-on seats and quote, invoice preview (row 2.72) |
| `organizationMap`           | GET    | `/account/map`                             | yes      | organization member (`orgCan` view): academies in the caller's reach with each live branch's name, city and stored pin (`location` null = listed, not drawn); never geocoded; read per academy under its own tenant (R1-107) |
| `businessEntities`          | GET    | `/account/entities`                        | yes      |                                                                                                      |
| `createBusinessEntity`      | POST   | `/account/entities`                        | yes      | `settings.tenant.edit`; `Idempotency-Key`                                                            |
| `updateBusinessEntity`      | PATCH  | `/account/entities/:id`                    | yes      | `Idempotency-Key`                                                                                    |
| `setBusinessEntityStatus`   | PUT    | `/account/entities/:id/status`             | yes      | idempotent transition                                                                                |
| `resolveScope`              | POST   | `/internal/tenancy/resolve-scope`          | internal | node path for services that denormalise `scope_path`                                                 |
| `tenantSummaries`           | POST   | `/internal/tenancy/tenant-summaries`       | internal |                                                                                                      |
| `brandingFor`               | POST   | `/internal/tenancy/branding`               | internal | spec 057 V.6: academy name, logo, email palette, from-name, `source` (plan gate `academyBranding`, Academorix fallback); V.7 settings `branding.email.fromName`, `branding.push.academyName`, platform `branding.fallback`; cached 5 min in `tenancy-runtime/branding`, cleared on `tenant-updated` and `branding.*` `settings-changed`; `email.replyTo` only once verified by code (`reply-to.ts`: saving `branding.email.replyTo` mails the code via the `reply-to-verify` subscription) |
| `replyToVerification`       | GET    | `/tenancy/branding/reply-to`               | yes      | spec 057 V.7 (row 15.20): where the Reply-To stands (`none` / `pending` / `verified`), the code's expiry, tries left, when a new code can be sent; the address only with `settings.tenant.edit` |
| `sendReplyToCode`           | POST   | `/tenancy/branding/reply-to/code`          | yes      | mails a new 6-digit code to the saved address (Academorix-framed, 15 min, 60 s apart, 5 an hour per academy); `settings.tenant.edit`; audited `branding_reply_to.code_sent`; `Idempotency-Key` |
| `confirmReplyTo`            | POST   | `/tenancy/branding/reply-to/confirm`       | yes      | enters the code (5 wrong tries, single use); from then `brandingFor` returns the Reply-To; audited `branding_reply_to.verified`; `Idempotency-Key` |
| `devReplyToCode`            | GET    | `/dev/tenancy/reply-to-code`               | local    | LOCAL ONLY (`not_found` elsewhere): the last code for the caller's academy, since local sends no mail |
| `provisionTenant`           | POST   | `/internal/tenancy/provision`              | internal | account + tenant + levels + root node                                                                |
| `emailDomainSteps`          | POST   | `/tenancy/domains/:domainId/email-steps`   | yes      | `settings.tenant.edit`: the two DNS records by email to the caller or a typed address, answer masked (10 / h per academy); the hub's own is `/organizations/:id/website-hub/domains/:domainId/email-steps`; a hub domain's main address is `PUT …/:domainId/main` |
| `domainHealthSweep`         | POST   | `/internal/tenancy/custom-domains/health`  | internal | cron daily 02:00 UTC (06:00 Dubai): DNS + certificate of each live domain; a problem emails the person who added it and keeps serving 7 days, then the domain goes back to Added; the not-live re-check runs every 5 min for 14 days |
| `academySiteHosts`          | POST   | `/internal/tenancy/site-hosts`             | internal | the hosts serving an academy's website (slug host + verified website domains); marketing purges them on publish (row 15.22) |
| `runWorkflows`              | POST   | `/internal/tenancy/workflows/tick`         | internal | cron every 1 min (`tenancy-workflows`) + the `tenancy-workflow-tick` poke: due workflow steps (BL 14.15) |
| `workflowRuns`              | GET    | `/tenancy/workflow-runs`                   | yes      | stuck (default) or recent runs; `workflows.view`, `system=true` for operators only                   |
| `workflowRun`               | GET    | `/tenancy/workflow-runs/:id`               | yes      | one run and its step timeline (names, states, attempts, error codes — never a run's data)            |
| `cancelWorkflowRun`         | POST   | `/tenancy/workflow-runs/:id/cancel`        | yes      | `workflows.manage`; compensates finished steps, then `cancelled`; audited; `Idempotency-Key`        |
| `seed`                      | POST   | `/dev/seed`                                | none     | demo world; **local / development only** (`lib/seed/policy.ts`; not_found elsewhere)                 |
| `seedTestAcademy`           | POST   | `/internal/tenancy/seed-test-academy`      | internal | one labelled test academy; staging (explicit operator call), local, development — never production   |
| `workspaceSlugAvailability` | GET    | `/signup/slug-availability`                | none     | format / reserved / taken + a suggestion; 120 / h per IP                                             |
| `changeWorkspaceSlug`       | PUT    | `/tenancy/workspace-slug`                  | yes      | row 20.15, ADR 0014 §2: new `<slug>.` (`settings.tenant.edit`, sign-up's rules); the old slug still brands the academy for 90 days and counts as taken; audited `workspace.slug_changed`; `Idempotency-Key` |
| `signupDataRegions`        | GET    | `/signup/data-regions`                     | yes      | ADR 0046: this cell's data region and whether sign-up shows the region choice (flag `tenancy.signup.regionPicker`, off by default) |
| `createAcademy`             | POST   | `/signup/academy`                          | yes      | verified account → academy on a 15-day Pro trial (see below); `Idempotency-Key`; 3 / day per account, 10 / day per IP |
| `academyPlan`               | GET    | `/tenancy/plan`                            | yes      | the academy's plan, status (trialing / active / read_only), trial end, days left, limits, branch usage |
| `choosePlan`                | POST   | `/tenancy/plan/choose`                     | yes      | Starter / Pro / Business (`settings.billing.manage`); record-only where Stripe isn't configured (refused where it is); works while read-only |
| `academyBilling`            | GET    | `/tenancy/billing`                         | yes      | Stripe Billing subscription + invoices (invoices for `settings.billing.manage`); `configured: false` without a key |
| `subscribeAcademyPlan`      | POST   | `/tenancy/billing/subscribe`               | yes      | `settings.billing.manage`; Checkout the first time (trial carries over), then in-place change with proration; `Idempotency-Key`; read-only exempt |
| `billingPortal`             | POST   | `/tenancy/billing/portal`                  | yes      | `settings.billing.manage`; Stripe-hosted portal link (card, receipts, cancel); read-only exempt |
| `buyAiTopUp`                | POST   | `/tenancy/billing/ai-top-up`               | yes      | `settings.billing.manage` + a paid plan; one-time Checkout for an AI top-up pack (row 20.32) in the billing currency; granted on `checkout.session.completed` (once per session, `ai_credit_top_ups`); idempotent; audited `ai_credits.purchased`. On sale: the answer packs, or — with `billing.packs.sidekick` and `ai.credits.tokenPriced` on — the Sidekick packs of 500 / 2,000 / 10,000 credits (AED 49 / 169 / 699, SAR the same, USD 13 / 46 / 189) |
| `aiTopUpBalance` / `consumeAiTopUp` | POST | `/internal/tenancy/ai-top-up/*`      | no       | the AI gate: purchased credits left; spend one, oldest-expiring first. With `tokenPriced: true` (the gate with `ai.credits.tokenPriced` on) old answer packs convert once at 2.5 credits per answer left (migration 42). Without it only answer packs never converted are read or spent: converted and Sidekick packs (credits) wait untouched if token pricing is switched off again |
| `buyVideoTopUp`             | POST   | `/tenancy/billing/video-top-up`            | yes      | owner decision 2026-11-12: `settings.billing.manage` + a paid plan + `billing.packs.video` on; one-time Checkout for one pack of 10 footage hours = 5 two-hour videos (`video_10h`, AED 269, SAR the same, USD 76; owner decision D5, 2026-11-15), valid 12 months; granted on `checkout.session.completed` kind `video_top_up` (`video_top_ups`); idempotent; audited `video_allowance.purchased`. The checkout and webhook stay here (platform Stripe); with `carve.video_allowance.enabled` on the pack is granted, and the balance read, in video-allowance (ACA-2796) |
| `videoTopUpBalanceOf` / `spendVideoTopUp` / `refundVideoTopUp` | POST | `/internal/tenancy/video-top-up/*` | no | the video pool (ai): videos left; spend for one job, oldest first, recorded per job (`video_top_up_spends`); give a failed / cancelled job's videos back once. **Carved (ACA-2796):** with `carve.video_allowance.enabled` on these are one-release aliases of `video-allowance.*` (services/vision/video-allowance), each use logged as deprecated; ai calls the new names itself |
| `exportVideoTopUps`         | POST   | `/internal/tenancy/video-top-up/export`    | no       | ACA-2796: the caller's academy's packs and spends for video-allowance's one-time copy (RLS as the caller), stamps `carved_at` (migration 78); refused with the carve off |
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
| `typeModules`               | POST   | `/internal/tenancy/type-modules`           | internal | ACA-2583: the academy's business type and the modules an operator added to it (`tenants.type_modules_added`, migration 70); read by the type gate (medical, front desk), config's `moduleFlag`, the Member Config and Ops |
| `opsSetTypeModules`         | POST   | `/internal/ops/tenancy/:id/type-modules`   | internal | the Operator Flag only (support's `PUT /support/operator/tenants/:id/type-modules` checks the roster, step-up and reason and audits); only modules the type leaves out |
| `moveLegacyTypeOptIns` / `moveLegacyTypeOptInsFor` | POST | `/internal/tenancy/type-modules/move-legacy[/one]` | internal | cron every 10 min: config's stored overrides of `true` for type-governed modules (the 18 Oct 2026 path) copied into the list once per academy (`type_modules_moved_at`) |

**Creating a node** inserts it `provisioning` and, in the same transaction, starts its
`provision-scope-node` workflow run (`workflows.ts`, BL 14.15; run id `scope-provision:<scopeId>`):
`announce-created` emits `scope-changed` (`created`), `activate` makes it active and emits
`activated` — through the workflow outbox, published after each step commits. The request drives
the run inline after its commit, so callers still answer with an active node; a crash in between
is finished exactly once by the engine's tick (`tenancy-workflow-tick`) or its one-minute cron
(`tenancy-workflows`), which replaced the old reconcile sweeper. Migration 31 adds the engine's
tables and adopted the nodes the old sweeper had not reached.

**Moving a node** rewrites every path under it in one statement and publishes `moved` with
`oldPath`; iam (and every future service with a `scope_path` column) rewrites its copies.

Events: `scope-changed` v1, `trial-reminder` v1, `academy-signed-up` v1 (self-serve sign-up with the visitor's Advertising yes only; hashed email, no tenant id — marketing relays it as a server-side ad conversion) (`events.ts`). Publishes `audit-recorded` v1 for every write.

**Self-serve sign-up** (`signup.ts`): a verified account (identity's `accountStatus`) founds an
academy — `provisionTenant` (country, language, currency from the country, sports; levels academy
→ branch → team), one branch named after the academy, the `tenant_plans` row (`pro`, `trialing`, `self_serve`, trial ends in 15 days), the founder's
membership (identity) and owner grant (iam's `grantFounder`, only while the academy has no grants),
the session switched into it (identity's `switchTenant`), and `academy.created` + `plan.changed`
audit events. Steps 2+ run with AuthData the server builds for the new tenant.

**Organizations** (BL 2.12, `organizations.ts`, `org-access.ts`, `rollups.ts`, `org-jobs.ts`;
ADR 0030): an organization is an `accounts` row; `account_members` (migration 12, 13 + 26) says who
belongs to it — owner / admin / viewer, with a reach (`academy_ids`, null = every academy). Rules are
`@academorix/domain` `organizations.ts`. A role is layered on per-academy grants: in each academy in
reach the member gets the academy membership and one iam grant of the same role on the root, tagged
`origin_account_id` (`iam.syncOrganizationGrant`, AuthData bound to that academy); out of reach, or
removed, exactly those grants are revoked. The home reads `academy_rollups` (RLS, one row per
academy) under each academy's own tenant context: events mark rows dirty (`invoice-changed`,
`athlete-registered`, `enrollment-changed`, `safety-alert` `concern_raised` → `rollup_concerns`), the
cron recomputes them from `reports.academyRollupFigures`. Moving an academy moves its own business
entities (policy `business_entities_own_academy`, migration 13) and refuses while one is shared.

**Plans** (`plans.ts`, `tenant_plans`, RLS ENABLE + FORCE): one row per academy; no row = an academy
we provisioned (no limits). Limits come from `@academorix/domain` `ACADEMY_PLANS` and are enforced
where things are created: branches here (`saveScopeNode`, `setScopeLevels`), athletes in people
(`placeChild`, import, reactivate), staff logins in iam (`createGrant` of a staff role). A refusal
is `failed_precondition` with field error `plan_limit` (`lib/plan-limits.ts`).

**Trial and read-only** (owner decision 2026-10-03, migration 6): no Free plan. Sign-up starts a
15-day trial on Pro (its limits; the athlete allowance is a stop while trialing). The hourly
`tenancy-trial-sweep` publishes `trial-reminder` v1 7 days and 1 day before the trial ends and on
the day it ends, then 30, 60, 83 and 89 days after while the end-of-service lifecycle is in force
(Legal v2.2 T11; once each, the last offset sent in `trial_reminder_day`, a missed one superseded)
to the academy's `settings.billing.manage` holders — notifications sends it in-app + email — and
writes `read_only` once the trial has passed (the clock already counts it as read-only before
that). Expiry never converts to a paid plan: a charge needs the academy's own checkout. Read-only is enforced centrally: identity's authHandler sets
`AuthData.tenantReadOnly` from `planState`, and `lib/read-only.ts`'s `readOnlyGuard` middleware
(mounted by every service except identity) refuses every exposed, authenticated non-GET call with
`failed_precondition` "Choose a plan to keep working" + field error `plan_status`/`read_only`;
reads are untouched; `choosePlan` is exempt.

**End of service** (Legal v2.2 T09, `@academorix/domain` end-of-service.ts, in force from the
operator setting `legal.endOfService.from`; empty = nothing is deleted, as before): days 1–30 after
the trial ends are read-only with export; on day 31 the sweep archives the academy (a
`trial_expiry` closure, `beginTrialArchive`: read-only, not cancellable — choosing a plan brings it
back, `restoreTrialArchive`); erasure starts inside day 90 (`erase_after` = the end of day 90 less
12 hours) and the certificate of erasure mailed to the owner is the completion notice. The owner
closing the archived academy is an earlier deletion request: erasure a day later. Every erasure
leaves a tombstone in object storage (`erasure-tombstones.ts`); the daily
`tenancy-erasure-tombstone-sweep` erases again an academy a restored backup brought back. Migration 6 moved academies on
the retired Free plan to a fresh 15-day Pro trial counted from the migration.

**Automatic suspension stages** (row 2.71, owner decision D-10, migration 20, `dunning.ts`): the
billing webhook starts `unpaid_since` on the first failed renewal and clears it, the stage and any
hold on `invoice.paid` (access returns on the next call). The hourly `tenancy-dunning-sweep` turns
unpaid days into a stage — `read_only` at `billing.dunning.readOnlyDays` (14) and `suspended` at
`billing.dunning.suspendDays` (30); platform settings an operator may override per academy —
audits each change and publishes `dunning-stage` v1 (notifications → `account.subscription_unpaid`,
in-app + email, to `settings.billing.manage` holders). `planState` answers `staffReadOnly` (the
authHandler applies it to staff roles only, so families are unaffected) or `suspended`. The
operator override is `opsDunningHold` (`PUT /internal/ops/tenancy/:id/dunning-hold`, via support's
`PUT /support/operator/tenants/:id/dunning-hold`): hold until a date, or end the hold.

## Academy closure, erasure and the certificate of erasure — `erasure.ts`, `erasure-certificate*.ts`

The lifecycle and the carve-outs are in `apps/academorix/docs/src/internal/policies/tenant-erasure.md`.

| Endpoint | Method | Path | Auth | Notes |
| --- | --- | --- | --- | --- |
| `closureStatus` | GET | `/tenancy/close` | yes | the owner role or the owner recorded at closing; status, dates, each service's receipt (`erasing` / `erased`), and the certificate's file id for the recorded owner only |
| `closeAcademy` | POST | `/tenancy/close` | yes | owner, fresh second factor, typed name; records the closing owner; `Idempotency-Key` |
| `cancelClosing` | POST | `/tenancy/close/cancel` | yes | owner, while `closing`; `Idempotency-Key` |
| `closureCertificate` | GET | `/tenancy/close/certificate` | yes | ACA-854: a five-minute signed link to the certificate, for the owner recorded at closing only (`not_found` otherwise) |
| `certificateLinkForOwner` | POST | `/internal/tenancy/erasure/certificate-link` | internal | identity's email: a seven-day link, only when `ownerUserId` is the recorded owner |
| `erasureCertificateSweep` | POST | `/internal/tenancy/erasure/certificate-sweep` | cron (daily) | issues a missed certificate; deletes each after the academy's `retention.audit.years` |

The certificate (`erasure-certificate-model.ts`, `erasure-certificate-pdf.tsx`) is factual and holds no person data; it is
stored through platform/files (`erasure_certificates`, private bucket, signed URLs), audited
`erasure_certificate.issued` / `.deleted`, and announced on `tenancy.erasure-certificate-issued` v1, on which
identity emails the recorded owner a signed link (never an attachment).

## Brand import preview (plan 2026-11-11 item 12) — `brand-import.ts`

`POST /tenancy/branding/import-preview` (`settings.tenant.edit`, `Idempotency-Key`,
`{ website }`) answers a PROPOSAL of the brand on the academy's public website: `{ domain, name,
logoUrl, logoDarkUrl, colors: { hex, role }[], fonts: { family, role }[] }`. Nothing is saved; the
branding page applies what the owner keeps through `PATCH /tenancy/theme` (that UI belongs to the
branding page's owner and is not built yet; hook `useBrandImportPreview`).

- Off unless the operator's `branding.import.contextDev` is on (global, off everywhere): off, the
  endpoint answers `not_found` before anything else and nothing is sent.
- Only a public hostname passes (`brand-import-rule.ts` `brandDomain`); only the bare domain goes
  to context.dev (`brand-context-dev.ts`). Academorix never opens the address itself.
- Every answer field is re-checked (`brandProposal`): plain names, https logos, `#rrggbb` colours
  (at most six), plain font names.
- `secret("ContextDevApiKey")` through `readAppSecret` (`brand-provider.ts`); unset =
  `failed_precondition` "isn't set up yet". Under `encore test` the only provider is
  `fake-brand.ts`.
- 10 previews per academy per hour; audited as `branding.import_previewed` with the domain only.
- A kept logo: `POST /tenancy/branding/import-logo` (`{ website }`, same gates and rate limit,
  hook `useBrandImportLogo`) asks the provider again and the SERVER downloads the logo
  (`brand-logo.ts`, `lib/guarded-fetch.ts`: https only, public addresses on every hop and redirect,
  at most 2 MB, PNG / JPEG / WebP by their bytes, never SVG) into an unattached `brand_logo` file of
  the caller's; the theme save attaches it. The browser never opens the provider's logo address
  (safety finding #26). Audited as `branding.import_logo_copied` with the domain only.
- Not live until the owner signs `apps/academorix/docs/src/internal/policies/dpia-brand-import-context-dev.md` (DRAFT; not in
  the public sub-processor list).

## Console structure (BE-2, 2026-09-30) — `console.ts`

`GET /tenancy/structure` · `GET|POST /tenancy/seasons` · `GET /tenancy/seasons/:id` ·
`PUT /tenancy/seasons/:seasonId/status` · `GET /tenancy/sports` ·
`PUT /tenancy/sports/:sportKey/{enabled,terminology}` · `POST /tenancy/branches` ·
`GET /tenancy/regions` · `PUT /tenancy/regions/move` · `PUT /tenancy/regions/:regionId/archive` ·
`POST /tenancy/billing-regions` (`saveBillingRegion`, row 2.32: create / edit a commercial region —
currency, tax, locale, time zone, countries — and move branches under it; `structure.edit`) ·
`GET|POST /tenancy/teams` (`upsertTeam`: create a team node + profile + coaches; the coach list is
the source of truth for coach grants — iam follows `team-changed`, see iam's README) ·
`GET /tenancy/teams/:teamId` · `GET /tenancy/my-teams` · `GET /tenancy/staff` · `GET /tenancy/search/staff` (⌘K staff hits) · internal
`joinStaff` (iam's accepted invite). Reads `structure.view`; writes `structure.edit`
(`teams.create` on the branch for teams). New tables `structure_regions` (commercial regions;
one derived from the country until saved) and `structure_nodes` (branch / organization profiles),
RLS ENABLE + FORCE. Seasons, registration windows, age rules and the rollover live only here
(`structure_seasons`, `structure_registration_windows`, `structure_age_rules`; `seasons-rules.ts`) —
`services/academorix/structure` keeps no copy (row 2.40).
Fixed: moving a scope node (`saveNode`) failed with "invalid positions" (ltree `subpath` on the
node itself).

## Staff assignments and transfers (row 2.13, M8, gap audit G4) — `staff-assignments.ts`

`GET /tenancy/staff/:staffId/assignments` (structure.view: branch history newest first, transfers,
the current branch) · `POST /tenancy/staff/:staffId/assignments` (first branch + role; refused while
one is open) · `POST /tenancy/staff/:staffId/transfers` (request a move; structure.edit on the target
branch; one open transfer per staff member) · `PUT /tenancy/staff-transfers/:transferId/decision`
(`approve` / `reject` with a note on the target branch; `cancel` by the requester or either branch;
a repeat is a no-op). Rules are the domain's `staff-assignments.ts`. Completing closes the old
assignment the day before the effective date and opens the new one — history is never rewritten.
A transfer already due completes on approval; later ones are completed by the
`tenancy-staff-transfer-sweep` cron (1 h) from `staff_transfer_schedule` (global: tenant ids + due
dates only). Tables `staff_assignments`, `staff_transfers`: RLS ENABLE + FORCE. Audited
`staff.assigned`, `staff_transfer.{requested,approved,rejected,cancelled,completed}` (the sweep's
completions are not audited yet). Not yet: front-desk approvals inbox, coach grants re-pointed on
completion, the D3 clash check, the People 360 timeline and the console screen (row 2.13).

## Tenant context, archive, invoicing map (OPS, 2026-10-03) — `tenant-context.ts`

| Method                  | Verb | Path                                  | Notes                                                        |
| ----------------------- | ---- | ------------------------------------- | ------------------------------------------------------------ |
| `tenantContext`         | GET  | `/tenancy/tenant-context`             | tenant, regions, branches, seasons, active season; any member |
| `archiveStructure`      | POST | `/tenancy/archive/:resource`          | `teams` / `branches`; structure.edit on the node; refused while athletes are enrolled / teams are active |
| `invoicingMap`          | POST | `/internal/tenancy/invoicing-map`     | internal (commerce): entities with masked tax numbers + each node's invoicing entity |


## Demo world (owner decision 2026-10-04) — `demo-run.ts`, `demo-ops.ts`, `demo-world-*.ts`

Every non-production environment holds the same full demo world; production never seeds or wipes,
refused in code (`../../platform/service-kit/seed/policy.ts`).

| Endpoint | Exposure | Does |
| --- | --- | --- |
| `POST /ops/seed-demo`, `POST /ops/reset-demo` | public, `auth: false`, guarded: seed policy → per-IP rate limit → `X-Seed-Key` vs secret `SeedKey` (constant time) — every refusal `not_found`; `Idempotency-Key` required; reset also `{ confirm: <env name> }` | queue a demo-world run (Pub/Sub `demo-seed-requested`, worker `demo-seed-worker`); reset first empties every app table of every service (each service's private `purgeAll`, `demo-purge.ts`) |
| `GET /ops/seed-demo/runs/:runId` | same guards | status + result (steps, coverage) from the cache, 72 h |
| `POST /dev/seed-world` | open, local / development only | the same run for a local backend (`pnpm seed:dev`) |
| `runDemoSeed`, `demoTenantIds` | private | the run, synchronously (coverage test) |
| `recoverDemoSeed` | private, cron `tenancy-demo-seed-recover` every 5 min | a running run with no heartbeat for 6 min lost its step with its instance: the step is republished (`attempt + 1`, one conditional UPDATE so two triggers cannot both), up to `STEP_RETRIES`; only then the run reads "interrupted" (10 min) |

The run: `seedDemoTenancy` (`dev-seed.ts`), the per-service seeds (`development.seedGoalsDemo`,
`commerce.seedCommerceDemo`, `notifications.seedOpsDemo` / `seedCompetitionDemo`), the areas
(`demo-world-platform|operations|money|development|care.ts`, through `~encore/clients`), then every
service's `demoCoverage` (rows per tenant-owned table; `../../platform/service-kit/seed/tenant-data.ts`). Each service's
`demo-data.ts` holds its private `demoCoverage` (and any demo writer it needs), `demo-purge.ts` its `purgeAll`.
Every area block is timed, beats the heartbeat, is cut off after 120 s and followed by `breathe()`
(`blockRunner`, `demo-world-context.ts`); the world is built once per step (`ctx.world`).
The platform area is two chain steps (`area.platform`: plan … structure mirror; `area.platform-extras`:
reports … app sessions), so one step stays well inside the instance's memory.
Secrets declared here: `SeedKey` (`secrets.ts`). Runbook: `apps/academorix/docs/src/internal/runbooks/staging.md`; accounts:
`apps/academorix/docs/src/internal/standards/demo-accounts.md`.

**Subscription billing** (ADR 0006, `billing.ts`, `billing-provider.ts`, `tenant_subscriptions`,
RLS ENABLE + FORCE, migration 10): Stripe Billing on the platform account. Prices are found by
`lookup_key` (`academorix_<plan>_<interval>_<book>_v<version>_<currency>_<amount>_vatex`) and created on
first use with `tax_behavior: exclusive` (net prices; no tax is added: Checkout never enables Stripe automatic tax and no tax rate is attached, as Figentra is not VAT-registered, owner 2026-11-14; the
`_vatex` suffix means a price made earlier without a tax behaviour is never reused), from the regional price books (`@academorix/domain` `price-books.ts`, row 20.17): the
academy's billing country (its sign-up country, never the visitor's IP) picks the book and currency;
the quote is pinned on `tenant_subscriptions` (migration 15) so later price-book versions never
reprice it (grandfathering), and `GET /tenancy/plan` returns it as `pricing`. Owner decisions D1–D29
(2026-11-15, price book version 4): a live subscription keeps its pin for the plan it is on (a Business
academy subscribed before then keeps AED 799); a move to another plan, or a new subscription, is priced
on the version in force and re-pins after the change succeeds (`chargeQuote`, `quoteForPlanChange`;
the plan view's `prices` use the same quote). A new monthly subscription without a trial is anchored
on the 1st, 00:00:00 UTC, first period prorated (D19, `subscription_data[billing_cycle_anchor_config]`);
a yearly plan starts on the purchase day, and a trial converts on its last day (Checkout refuses a
trial with an anchor). A trial with 2 days or less left is not carried into Stripe (Checkout needs
`trial_end` at least 48 hours out). Checkout adds no tax and turns Adaptive Pricing off. Dunning → plan status via `planStatusForSubscription`: active / trialing → active, past_due keeps
working (`billingStatus` on `GET /tenancy/plan`, console banner), unpaid / canceled → read_only. An
older webhook event never overwrites a newer state (`provider_event_at`). Local / test: a fake
provider (checkout completes at once); elsewhere without `StripeSecretKey` billing reports
`configured: false`.

## Seasons for imported teams (backlog J7)

The teams CSV (`POST /tenancy/teams/import`) takes an optional `season` column (matched by season
name; an unknown, closed or archived season is a row error). `PUT /tenancy/teams/season`
(`teams-season.ts`, `structure.edit` on each team) puts many existing teams into one season (or
none) through the same internal `saveTeam`, so the team-changed snapshots go out once per team.

## Bulk "change one field" for teams (backlog T19)

`PUT /tenancy/teams/bulk-edit` (`teams-bulk.ts`) sets ONE field — head coach, age group, level or
capacity — on up to 200 teams. Each team needs `structure.edit` on its own scope (the single edit's
rule; the internal `saveTeam` checks it again). Everything is checked before the first write; the
answer has one outcome per id: `updated`, `unchanged`, `not_found` (unknown, another academy's, or
not the caller's to edit — one answer, no existence leak) or `refused` (archived, or the new head
coach fails the vetting gate, whose blocked attempt is audited). A new head coach keeps the previous
head on the team as assistant. Idempotent by key; one `team.updated` audit entry per batch (ids and
the new value, never a name). A branch move is not offered: a team never changes branch by an edit.

## Data regions (ADR 0046, Phase 0)

Every academy has a home data region, fixed when it is created: `tenants.data_region`, a region id
from the registry in `@academorix/domain` (`DATA_REGION_REGISTRY`, `data-regions.ts`). Migration 43
rewrote the old placeholder `primary` to `uae` and keeps the column's CHECK equal to the registry's
ids (`data-region.test.ts` compares them).

- One live region today: `uae` (AWS me-central-1; Encore environments `staging-aws` and `production-aws`,
  plus Encore Cloud's `staging` as the demo environment and `prod` as the legacy one). `ksa` is
  coming soon; `bhr` is planned and shown in no UI.
- `services/platform/service-kit/env-config.ts` `currentRegion()` is the region this cell serves, from the Encore
  environment name. Local runs, tests and previews resolve to the default region.
- A cell stores only its own region's academies: `provisionTenant` and `POST /signup/academy`
  accept an optional `dataRegion` and refuse any region other than the cell's own live one with
  `tenancy_data_region_not_served` (an id outside the registry: `tenancy_unknown_data_region`).
  Omitted, the academy is created in the cell's region.
- The sign-up choice ("Where should your academy's data be stored?") is behind the capability flag
  `tenancy.signup.regionPicker` (off everywhere; a Platform Operator turns it on globally).
- The region is read-only everywhere it is returned (`dataRegion`). Moving an academy is a runbook,
  not a feature. Phase 1 (directory, edge routing, per-region cookies): `cbc6fc6270:docs/plans/regions-phase1.md`.
