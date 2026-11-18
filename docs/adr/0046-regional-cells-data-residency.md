# 0046 — Regional cells: every academy's data in its home region

- Status: Proposed. **Phase 0 implemented** (2026-11-13, branch `feat/regions-phase0`); Phase 1 is planned in `docs/plans/regions-phase1.md`
- Date: 2026-11-12
- Deciders: the owner (direction 2026-11-12: home-region residency, UAE first, "fully multi-region now"); Claude (design)
- Amends: ADR 0014 §6 (regional hosts, row 20.35), ADR 0004 (scan bucket per region), ADR 0030 (organizations across regions), owner decision P-1 of 2026-11-10 (data location), AGENTS.md rule 10 (the region comes from the host or a tagged token, never a client choice the server trusts)
- Rows: `REMAINING-TASKS.md` 6.1, 7.3, 14.14, 20.35

## Status notes

**Phase 0 implemented (2026-11-13).** The app is region-aware with exactly one live region:

- The registry is a TypeScript module, `packages/academorix/domain/src/data-regions.ts`
  (`DATA_REGION_REGISTRY`), not `config/regions.json`: Encore's parser, the Workers and the apps
  all read it as code, and a JSON file outside the package does not fit the builds. It holds `uae`
  (live, AWS me-central-1), `ksa` (coming soon; AWS's Saudi region is announced for December 2026,
  code to confirm at launch) and `bhr` (planned, AWS me-south-1, shown in no UI).
- Owner decisions of 2026-11-13 that amend the text below: the UAE's environments are
  `staging-aws` and `prod-aws` (Encore Cloud's `staging` stays as the demo environment, `prod` is
  the legacy one until the cutover); regional API hosts are `api.<region>.academorix.com` (not
  `api-<id>`), with `api.academorix.com` = UAE; a region is a property of the academy, never a
  switcher level, and there are no user-facing `uae.` / `ksa.` app hosts.
- `env-config.ts` has `currentRegion()`. `apiBaseUrl` still comes from `PUBLIC_API_ORIGIN`; a test
  pins it equal to the registry's UAE origins. Moving it to the registry is Phase 1.
- Tenancy migration 43 rewrote `primary` to `uae` and lists the registry's ids in the CHECK. The CHECK also keeps
  `primary` for this release, because the previous release still writes it during a rollout or after a rollback;
  the next release's migration drops it.
  `provisionTenant` and sign-up accept only the cell's own live region.
- Sign-up's region choice exists behind `tenancy.signup.regionPicker` (off). The console shows the
  region in Settings → Data & privacy, on the academy switcher and on the organization's academy
  rows; the ops console lists and filters by it; the app shows it in Settings; the account and
  athlete data exports name it.
- Not built (Phase 1): the directory Worker, edge routing, region-tagged tokens, per-region
  cookies, the peer API, the CI matrix, mobile multi-session, processor enforcement.

**Where Encore Cloud `staging` runs (read in the Encore dashboard by the owner, 18 Nov 2026).**
App `academorix-xt52` → Environments → `staging` → Infrastructure shows: environment type Encore Cloud (hosted by Encore,
not our AWS account); compute in the Encore Cloud region **`euw1`** (Europe, not the UAE); databases on **Neon Serverless
Postgres** ("outside your cloud", 38 databases; the dashboard does not show Neon's region); two Redis caches; three object-storage
buckets; the Cloudflare edge. **Staging is therefore not in the UAE.** `docs/staging.md` and `services/figentra.yaml`, which say
`me-central-1` for staging, are wrong about it and must be corrected (the AWS environments `staging-aws` and `prod-aws` are the
ones in `me-central-1`, and both are still "Inactive, never deployed"). The rule that follows:

- Encore Cloud `staging` (and every demo or preview environment) holds **made-up data only**.
- Real academy data, including the Oryx import, goes **only to production in `me-central-1`** (`prod-aws`).
- Encore Cloud `prod` (`api.academorix.com`, live; read by the owner the same day) is the same shape as staging: compute in the Encore
  Cloud region **`euw1`**, databases on **Neon** (38, region not shown), two Redis caches, three buckets, the Cloudflare edge.
  **It is not in the UAE either**, so `prod` holds no real academy data. It is the legacy production until the cutover: when `prod-aws`
  (AWS `me-central-1`, the KS account) is deployed and `api.academorix.com` points at it, `prod` is emptied of anything personal and deleted.
- The two AWS environments are defined in Encore but inactive ("Deployed Never"): `prod-aws` and `staging-aws`, region `me-central-1`
  (Fargate, RDS, ElastiCache, S3, SNS and SQS, an ALB and CloudFront, 38 databases). `staging-aws` shows a failed infra change on a
  CloudFront resource (AWS asks the KS account to be verified first); resources it created before that point may exist in the KS account.
- Staging also reports "Could not complete latest infra changes... Redeploy to apply changes" (seen 18 Nov); a redeploy of staging is needed.

## Context

The owner's direction (2026-11-12): all of an academy's data stays in its home region. The launch region is the
UAE (AWS `me-central-1`, the KS account). KSA, EU, US, Egypt and others follow, run the way Infisical runs
`us.infisical.com` and `eu.infisical.com`. The backend is Encore.ts on Encore Cloud with our own AWS accounts,
and one Encore environment is bound to one cloud account and region. Scope change of the same day: backend,
Encore config, CI, the edge, the console and the app must all be multi-region now. After that, opening a region
means only creating the Encore environment, its cloud resources and secrets, adding one data entry, and running
the deploy. Launch still runs one region, and with one region configured everything must behave exactly as
today.

What the code has today:

- **One app, two environments.** `services/encore.app` (app `academorix-xt52`); `.github/workflows/backend.yml`
  rolls out to the Encore environments `staging` and `prod` through the rollout API. `services/figentra.yaml`
  declares both in `me-central-1`, and `policy.yaml` `residency.allowed_regions` is `[me-south-1, me-central-1]`.
  `docs/staging.md` says the staging backend runs in AWS `me-central-1` and production is "Encore Cloud prod".
  Owner decision P-1 (2026-11-10, `docs/runbooks/owner-decisions-2026-11-10.md`) put the pilot's data in
  **EU (Ireland)**. This ADR takes the 2026-11-12 direction as superseding P-1; where production runs today is
  an open question (below).
- **A region field already exists.** `tenants.data_region` (tenancy migration 17, row 20.35) is `NOT NULL DEFAULT
  'primary'` with `CHECK (data_region IN ('primary'))`. `services/platform/tenancy/internal.ts` holds
  `DATA_REGIONS = ["primary"]`, and `provisionTenant` refuses any other value (`data-region.test.ts`).
- **Per-environment values are code.** Encore Cloud passes no process env, so `services/lib/env-config.ts` picks
  values by `appMeta().environment`: one `PUBLIC_API_ORIGIN` per type (`https://api.academorix.com`,
  `https://staging.api.academorix.com`), `sessionCookieDomain` `academorix.com`, `passkeyRpId` `academorix.com`.
  It already has a per-environment-name exception (`OWN_API_ORIGIN_ENVS`).
- **Hosts (ADR 0014).** The console Worker (`apps/console/worker/index.ts`, `hosts.ts`, `custom-host.ts`) serves
  `app.`, `auth.`, `*.academorix.com` and custom hostnames. It already calls the API at the edge with a 5-minute
  cache (`slugMovedTo` → `GET /public/tenancy/slug-moves/:slug`). It proxies `/api` on custom domains to one
  `API_ORIGIN` (`wrangler.jsonc` `vars`). `go.` redirects to `https://api.${apex}/go…`. The sites Worker
  (`apps/sites/lib/site.ts`), the landing (`apps/web/lib/{forms/persist,pay/api,share/resolve}.ts`) and the
  operator Worker (`apps/operator/worker/index.ts`) each call one `ACADEMORIX_API_URL` / `API_ORIGIN`.
- **The edge proof.** `EdgeWorkerSharedSecret` (header `X-Academorix-Edge-Proof`) makes the API trust a forwarded
  client IP only from our Workers. The code is on the unmerged local branch `claude/backlog-shell-imports-backend-4c2365`
  (commits `c89aad609`, `7f627b1b6`, `12eb54572`, `45ac4d3d0`). On `integrate/launch` only
  `tools/scripts/secrets/check-secrets.sh` names the secret. The design below sends the proof to whichever
  region a Worker calls, so every region must hold the same value.
- **Clients pick one API at build time.** Console: `VITE_API_URL` (`apps/console/src/lib/config.ts`, `live.ts`).
  App: `EXPO_PUBLIC_API_URL` from the EAS environment (`apps/mobile/lib/live.ts`), and `backend` is a
  module-level constant. Desktop: `VITE_API_URL` in `desktop-release.yml`, with `api.academorix.com` in the CSP
  (`apps/console/src-tauri/src/live.rs`). The app already finds an academy before sign-in: by web address
  (`app/find-academy.tsx` → bootstrap `workspace` hint) and by invite (`app/join/[token].tsx`,
  `app/have-invite.tsx`).
- **Identity is global within an environment.** Better Auth `user` / `session` and `persons` are "global by
  design" (identity migrations 1 and 2). `memberships` holds `(tenant_id, user_id)`. The session cookie is
  `Domain=academorix.com` (`services/platform/identity/better-auth.ts`, `crossSubDomainCookies`). The person
  registry is off until residency is decided (`personRegistryEnabled = false`, its README says so).
- **Tables outside RLS** (global by design, code-enforced), each in its own environment's database: tenancy
  `accounts`, `tenants`, `account_members`, `academy_invites`, `founding_offer_grants` (the cap of 10 is
  counted "across academies"), `custom_domain_index`; marketing `short_link_codes`; notifications
  `known_tenants`; support `account_grants`, `impersonation_sessions` and the operator roster; files
  `scan_queue`; identity `desktop_sign_in_codes`. `tenancy.academy_rollups` / `rollup_concerns` are tenant-owned
  (ADR 0030).
- **Processors are set per environment, not per region.** Scan-staging bucket `SCAN_REGION = "eu-west-1"`
  (`services/platform/files/scan.ts`), Textract `TEXTRACT_REGION = "eu-west-1"` (`services/platform/ocr/providers.ts`),
  Bedrock `BEDROCK_REGION = "eu-west-1"` (`services/platform/ai/config.ts`), Anthropic `inference_geo: "us"`
  (`services/platform/ai/inference-geo.ts`). So a UAE academy's file bytes are copied to Ireland for scanning
  today.
- **Stripe is one platform account** (`StripeSecretKey`, shared by tenancy billing and commerce). The webhooks are
  `/webhooks/stripe/billing` (tenancy), `/webhooks/stripe` and `/webhooks/stripe/connect` (commerce). Commerce
  answers `200 unknown_tenant` for a tenant it does not hold (`money/commerce/webhook.ts`). Billing takes the
  tenant from the object's `metadata.tenant_id` (`platform/tenancy/billing.ts`).

## Decision

### 1. A region is a cell: one Encore environment, its own everything

Each region is one Encore production environment in its own cloud account and region, with its own databases,
cache, queues, buckets, scan bucket, logs and secrets. A cell holds only its own academies and its own accounts.
Cells share no database and call each other only through the signed peer API (§7), which carries counts and ids,
never personal data.

- **Region registry as data:** `config/regions.json` (new), one entry per region: `id` (`uae`, later `ksa`, `eu`,
  `us`, `eg`), labels, `default` (exactly one), `cloud` + `cloudRegion`, the Encore environment names per stage,
  the API origin per stage, the peer public key, and the processor policy per region (§8). Code reads it through
  `@academorix/domain` `regions.ts`. The services bundle it at build, the Workers at deploy, and CI reads it for the
  matrix. Apps read it at run time from the directory (§3), with the bundled copy as fallback. Adding a region
  adds one entry. That entry is data, reviewed like `policy.yaml`, and it is the only repository change in the
  runbook (`tools/scripts/regions-check.mjs` checks each `cloudRegion` against `policy.yaml`
  `residency.allowed_regions` and names this ADR when it fails).
- **The launch cell keeps today's names:** region `uae` = Encore environments `prod` and `staging`, API origins
  `https://api.academorix.com` and `https://staging.api.academorix.com`. A new cell is `prod-<id>` (and
  `staging-<id>` only if wanted), at `https://api-<id>.academorix.com`, one label under the apex (ADR 0014 §2).
  `api-` is added as a reserved slug prefix, and region ids are added as reserved slugs
  (`packages/academorix/domain/src/signup.ts`).
- `env-config.ts` gets `region` (the region whose stage names include `appMeta().environment.name`), and
  `apiBaseUrl` comes from the registry. `PUBLIC_API_ORIGIN` and `OWN_API_ORIGIN_ENVS` go away. Local and test
  resolve to the default region, so single-region values are byte-for-byte today's.

### 2. The tenant's region is fixed at sign-up

- `tenants.data_region` keeps its column. A migration drops the `IN ('primary')` check, adds a format check, and
  rewrites `primary` to `uae`. `provisionTenant` accepts only the cell's own region (a cell never stores another
  region's academy).
- The region is chosen when the academy is created and never changes. While sign-up is invite-only (L-2), the
  operator picks the region when issuing the invite, and the invite code carries the region tag (§4). Public
  sign-up shows a region choice, suggested from `CF-IPCountry` and confirmed by the founder. It is hidden when
  only one region exists.
- Moving an academy to another region is a runbook, not a feature: freeze the academy, export it per service,
  import it into the target cell under the same ids, switch its directory entry, then erase it in the source with
  the existing tenant-erasure path. The audit records the move by ids. Its people get accounts in the target region
  (§5).

### 3. A global directory with no personal data

A new Cloudflare Worker, `apps/directory` (`academorix-directory`), holds the directory in Cloudflare D1. It maps
slug → region, custom hostname → region, and keeps global claims. Every row holds a public tenant id at most:
no name, no email, no person. The directory is not a region, so where it lives does not affect residency, and D1
gives a strongly consistent `UNIQUE` on slug and hostname. Workers KV is eventually consistent, so it can't stop
two regions taking the same slug.

- Tables: `regions`, `slugs (slug PK, region, tenant_id, previous_slug_until)`, `domains (hostname PK, region,
  tenant_id)`, `claims (kind, key, region, tenant_id)` (kind `slug`, `domain`, `founding_offer_place`).
- Public reads, cached at the edge for 60 s and rate-limited: `GET /v1/regions` and
  `GET /v1/resolve?slug=|host=`, which answers `{region}` or the default region. The answer is the same for an
  unknown slug and for a slug in the default region, so nothing leaks beyond what branding-by-host shows today.
  Other Workers read it through a service binding.
- Writes are signed by the writing region (§7) and accepted only for that region's own rows:
  `POST /v1/claims` (slug, domain, founding-offer place), `PUT /v1/entries`, `DELETE /v1/entries`.
- **Writer:** tenancy `directory.ts` subscribes to its own events (academy created, slug changed, custom domain
  live / removed, tenant erased) and runs a 6-hourly backfill `tenancy-directory-sync`. **With one region,**
  claims are skipped (the cell's own unique indexes decide, as today) and writes are asynchronous and never
  block. With two or more regions, a slug or domain needs a directory claim first, and a directory outage
  refuses only the claim, with a clear "try again".
- The founding-offer cap (10 academies ever) becomes a directory claim once there are two regions. Today it is
  counted in one cell's `founding_offer_grants`.

### 4. Routing at the edge, and region-tagged tokens

- `<slug>.academorix.com` and custom domains: the console Worker resolves the region and adds a `<meta
  name="academorix-region">` tag to the page (it already rewrites head meta). The custom-host proxy forwards
  `/api` to that region's origin. `go.` and the slug-move lookup go to the region's API. On a miss or after 1.5 s
  it falls back to the default region (the `slugMovedTo` pattern).
- **Public tokens carry their region** when minted outside the default region, as a short prefix (`ksa~…`).
  Untagged tokens belong to the default region, so every token issued today stays valid and unchanged. This
  covers short links (`/go/:code`, `/go/l/:code`), share links (`/public/shares/:token`), pay links, family and
  academy invites, and calendar-feed tokens. Emailed sign-in links already point at the minting region's
  `apiBaseUrl`.
- **Provider webhooks** keep per-region URLs where the provider allows several (Stripe, Resend, Twilio status
  callbacks). Where a provider allows one URL per app (the WhatsApp Cloud API app, Didit), the directory Worker's
  `/hooks/<provider>` fans the raw request out to every region. Each region verifies the signature itself and
  ignores ids it doesn't hold. With one region, providers keep today's direct URLs.
- The operator Worker proxies `/api/<region>/…` to each region and keeps the cookies per region
  (`__Host-ops.<region>.`; the default region keeps `__Host-ops.`).

### 5. Identity: accounts per region (recommended and decided here)

**Accounts are per region**, the regional-cell model of Infisical, Sentry, PostHog and Datadog. The same email
can hold one account in each region it uses. Each region holds that region's `user`, `session`, `persons`,
`memberships`, passkeys and sign-in history. No server stores a link between a person's accounts in two regions,
and the global directory holds only slug or domain → region.

Why not a global identity with regional data:

- Identity tables hold personal data (`user.name`, `user.email`, `persons.given_name`, the verified phone, and
  sessions with an IP address and user agent). A global identity store would put that outside the home region for every
  academy, the very thing residency forbids. Splitting it ("email global, profile regional") still moves the email
  and the membership graph abroad.
- `memberships` RLS already ties every read to `app.tenant_id` or `app.user_id` inside one database. Per-region
  accounts keep that unchanged, and so `authHandler`, the grants cache, `X-Tenant-Hint` (ADR 0014 §5) and every
  isolation test.
- The cost lands on the clients, not on the data model: a person in two regions signs in once per region.

How it works:

- **Cookies per region.** The default region keeps Better Auth's current cookie name, so nothing changes at
  launch. Other regions set `advanced.cookiePrefix: "amx-<id>"`. Every cookie stays `Domain=academorix.com`, so
  each API host gets every cookie and reads only its own (`better-auth.ts`, `env-config.ts`).
- **Sign-in** on `auth.` takes the region from the `return` host, the invite tag or the workspace slug. Failing
  those it uses the last region used on the device, and otherwise shows a region choice (hidden with one region).
- **Passkeys** keep RP ID `academorix.com`, so they work on every host. A person with two regional accounts has
  two passkeys. When the passkey the device offers belongs to another region, the server's answer becomes a
  stable "this passkey belongs to another region" message rather than a generic failure.
- **Clients hold one session per region and merge on the device** (§9, §10). A parent with a child at a Dubai
  academy and a child at a Riyadh academy signs in once per region and then sees both children in one list.
- **Organizations across regions** (ADR 0030): the organization has a home region. Its academies in other
  regions hang off a shadow `accounts` row with the same `acc_` id and `home_region` set. Roll-ups across regions
  are counts and integer minor units only, fetched over the peer API (§7). Organization members are managed per
  region: acting in another region's academy needs that region's account and grants. No person crosses.
- **Support access** stays regional. Operators hold an account in each region they serve and are on that region's
  roster. Grants, impersonation sessions and tickets stay in the academy's cell. The ops console switches region
  (§4).
- **Person registry** (Academorix ID) stays per region and off. Linking children across regions is out of scope.

### 6. CI and deploy: a region matrix

`backend.yml` reads `config/regions.json` (`tools/scripts/regions-matrix.mjs <staging|prod>`) and rolls the same
SHA out to every region of the stage. The default region goes first and the others follow in parallel. Each
region's health URL is its own, and a failed region stops only itself and is reported. Encore runs each
environment's migrations during its rollout, so migrations run per region by construction. With one region, the
matrix is exactly today's job (env `staging` / `prod`, the same health URLs). `deploy-backend.sh` and
`rollback-backend.sh` take `--region`. Workers, the landing, the console and the apps are global and deploy once,
with the registry bundled.

Secrets: the Infisical folder `/services/backend` holds the values every region shares (Stripe platform keys,
Resend, Anthropic, Expo, Intercom, `EdgeWorkerSharedSecret`). A new folder `/services/backend/regions/<id>`
holds the region-only values: scan AWS keys, `RegionSigningKey`, `BetterAuthSecret`, and the envelope and
encryption keyrings (`SettingsEnvelopeKey`, `CalendarTokenEncryptionKey`, `FootbarTokenEncryptionKey`,
`ProviderCredentialKey`, `WebhookSecretKeyring`, `ZatcaCredentialKey`, `PickupCodePepper`), so a leak in one cell
does not open another. `sync-to-encore.sh --region <id>` layers the two folders, the region winning, into
`env=<encore env>`, and `check-secrets.sh` checks per region.

### 7. The peer API between cells

`services/lib/region-peer.ts` signs requests with Ed25519 using the cell's `secret("RegionSigningKey")`. Public
keys live in `regions.json`. The signature covers the method, path, body hash, region and time (5-minute window,
with a nonce cache). The endpoints are `expose: true, auth: false, sensitive: true` and refuse anything without a
valid signature from a configured region. They answer only allow-listed count shapes, checked by a schema test
that refuses any string field other than ids, academy names, currencies and status words. The first use is the
organization roll-up (`GET /region-peer/organizations/:id/rollups`). Directory writes (§3) use the same
signature.

### 8. Processors: per-region policy in the registry

Each region's entry lists the processors it may use and where: scan bucket and region, Textract region or off,
Bedrock / Anthropic geography or off, Sentry DSN host, PostHog host. A processor with no basis for that region
is off there, and its feature reports "not configured" (the existing empty-secret behaviour). What each processor
receives today, from the code:

| Processor | Receives today (code) | Status | What residency needs |
| --- | --- | --- | --- |
| **Stripe** (Figentra platform account) | Billing: the academy name, `metadata.tenant_id`, plan / price book / interval, billing country; Checkout itself collects the payer's name, billing address, tax id and card; AI top-ups also `purchased_by` (a user id) (`tenancy/billing-provider.ts`). Connect (Academorix Pay): Customers "ids + metadata only", payment intents with our invoice / intent ids (`money/commerce/stripe.ts`) | billing live; card payments off in November (C-2) | one account for all regions; a transfer basis (Stripe's DPA / SCCs) per region; `metadata.region` on new objects; each region's webhook ignores other regions' tenants |
| **Twilio** | phone number and SMS text (`notifications/sms-api.ts`), Verify phone numbers (identity `phone-verify.ts`); academies can bring their own credentials (settings `secret_values`) | SMS off for the pilot (E-7) | transfer basis; off per region until assessed |
| **Resend** | recipient address, subject, rendered body (notification titles may name a child) | on | transfer basis; check for a sending region nearer each cell |
| **Didit** | our correlation id as `vendor_data` and the return URL; the person submits the document and selfie on Didit's hosted flow (`verification/providers/didit.ts`) | off for the pilot (P-12) | transfer basis or a regional provider; off per region until assessed |
| **Anthropic** | prompts with children's first names, ages, teams, attendance, balances; never medical, safeguarding or message text; inference pinned to `us` (`ai/inference-geo.ts`); alternative Bedrock in `eu-west-1` (`ai/config.ts`) | UAE: US inference accepted 2026-11-11; P-2 had AI off for pilot academies | a per-region decision; off where not assessed |
| **Sentry** | no user, IP, screenshots, view hierarchy or replay; breadcrumbs and value-free tags (ADR 0008); the mobile plugin uses `https://sentry.io/` (`apps/mobile/app.config.ts`) | on | no personal data, so no transfer basis is needed if that holds; the DSN host is per region in the registry |
| **PostHog** | catalogued props only, ids redacted, consent-gated; default host `https://eu.i.posthog.com` (`apps/mobile/lib/analytics.tsx`, `packages/figentra/analytics`) | off for the pilot (E-6) | the same; host per region |
| Others found | Cloudflare (all traffic); Expo push (tokens, titles: `notifications/channels.ts`); Intercom (user id, role, academy id and name, plan, locale); Meta CAPI / GA4 / Google Ads (hashed email only); Textract `eu-west-1` (document images); GuardDuty scan copy `eu-west-1` (file bytes); Footbar; Google / Microsoft calendars; Have I Been Pwned (hash prefix) | — | the scan copy and Textract must move into the cell or be off: today they take UAE bytes to Ireland |

### 9. The console

The API origin comes from the region: the page's region meta tag on `<slug>.` and custom hosts, the invite or
return tag on `auth.`, and the default region on `app.`. `VITE_API_URL` stays as the default region's origin.
There is one HTTP client per region, created lazily, and query keys include the region. The `app.` academy
picker merges `GET /identity/me` memberships from every region the browser has a session in, and lists other
regions as "Sign in to <region>". Sign-up posts to the invite's region. The organization page shows other
regions' academies with counts only. The desktop shell keeps a keychain entry per region (the default keeps
`session-token`), and the CSP `connect-src` lists every region's API origin.

### 10. The app (one binary)

There is a backend per region (`backendFor(region)`), and the region registry comes from the directory with the
bundled copy as fallback. The session store is keyed by region: the default region keeps the SecureStore key
`academorix.session`, and others use `academorix.session.<id>`. The region comes from the academy link, invite
token tag or "Find my academy" slug, resolved through the directory. The academy switcher and the family's
children list are the union across signed-in regions, with each academy's region shown in words. Sign-out can
end one region's session or all of them. The offline mutation queue records each item's region. Push devices are
registered in every signed-in region.

## Region availability (to confirm before any promise)

- **UAE `me-central-1`:** an AWS region today. Encore offering it is still open (`REMAINING-TASKS.md` 6.1,
  ACA-508), and the 2026-10-24 decision says Textract and Bedrock Claude are not offered there.
- **KSA:** AWS announced its first Saudi infrastructure region (AWS press release, 2024-03), and later reports
  give a December 2026 target. No region code is published in AWS's region table that we could cite, so treat it
  as not available until AWS lists it. GCP Dammam (`me-central2`) is documented, with access only through CNTXT
  for customers with a Saudi billing address; whether Encore supports that region is unconfirmed.
- **EU, US:** AWS and GCP both run regions there. `policy.yaml` must allow the chosen `cloudRegion` first.
- **Egypt:** we cite no AWS or GCP region in Egypt. The owner's understanding is that Egypt's PDPL allows transfers
  abroad with a licence. Counsel should confirm whether an Egyptian academy could live in a nearby cell under a
  licence, or needs a local host.

Sources: [AWS press release, Saudi region](https://press.aboutamazon.com/2024/3/aws-to-launch-an-infrastructure-region-in-the-kingdom-of-saudi-arabia),
[report of the December 2026 target](https://www.channelinsider.com/infrastructure/news-aws-cloud-region-launch-emea-saudi-arabia/),
[Google Cloud: Dammam region access](https://docs.cloud.google.com/docs/dammam-region-access).

## Cost per extra region (rough estimate, not quoted)

A small production cell (managed Postgres with a standby, compute, load balancer, NAT, cache, queues, logs, the
scan bucket) is roughly **USD 500–1,200 a month** of cloud cost before traffic, plus any Encore Cloud charge per
environment (to confirm with Encore). A per-region staging environment adds roughly USD 200–400; the
recommendation is to have none, and to rely on the two-region test simulation plus one shared staging. Add the
one-off legal work (DPIA, transfer basis, local counsel). **Open a region only when a paying academy needs it.**

## Implementation plan

Six workstreams, each buildable by its own agent. With one region configured, every workstream must pass the
**single-region invariant test**: with the production `regions.json`, the env-config values, cookie names,
SecureStore keys, API origins, Worker routing and CI matrix equal today's. Every workstream also has two-region
tests using a test registry (`uae` default plus `ksa`), injected through `withRegionsForTest()` from
`@academorix/domain` `regions.ts` (and its edge and client equivalents). `encore test` runs one app, so the
second cell is simulated with the injected registry and an in-process peer transport.

**Wave 0** (small, safe during the freeze, and the base for everything else): the registry with one region; the
`env-config` region field; the tenant region migration from `primary` to `uae`; the directory Worker with
asynchronous writes and the default-region fallback; the CI matrix of one. Those are workstreams A and D's first
steps.

### A. Region registry, tenant region, directory (first; others build on its interfaces)

- Files: `config/regions.json` (new), `packages/academorix/domain/src/regions.ts` (new: types, parse,
  `defaultRegion`, `regionForEncoreEnv`, `tagToken` / `regionOfToken`, `withRegionsForTest`),
  `packages/academorix/domain/src/signup.ts` (reserved `api-` prefix and region ids), `services/lib/env-config.ts`
  (`region`, `apiBaseUrl` from the registry; drop `PUBLIC_API_ORIGIN` / `OWN_API_ORIGIN_ENVS`),
  `services/platform/tenancy/{internal,entities,workspace-slug,founding-grants}.ts`, new
  `services/platform/tenancy/directory.ts`, `services/platform/tenancy/AGENTS.md`, new `apps/directory/` (Worker,
  `wrangler.jsonc` with a D1 binding, `migrations/0001_directory.sql`).
- New: tenancy migration `43_tenant_region_ids.up.sql` (swap the `IN ('primary')` check for the registry ids, keeping
  `primary` for one release; `primary` → `uae`); D1 tables `regions`, `slugs`, `domains`, `claims`; Worker endpoints `GET /v1/regions`,
  `GET /v1/resolve`, `POST /v1/claims`, `PUT|DELETE /v1/entries`; tenancy subscription and cron
  `tenancy-directory-sync`.
- Tests: `regions.test.ts` (parse, exactly one default, tag round-trip, untagged → default);
  `data-region.test.ts` (refuses a region other than the cell's own, under the two-region registry); a migration
  test; directory Worker tests (two regions claiming one slug: the second loses; a region can't write another's
  row; resolve falls back to the default; a bad signature is refused); `directory.test.ts` (with one region,
  sign-up never waits on the directory; with two, it claims first).
- Depends on: nothing. B–F can start from the `regions.ts` interface as soon as it is merged.

### B. Edge routing

- Files: `apps/console/worker/{index,hosts,custom-host}.ts`, `apps/console/wrangler.jsonc` (directory service
  binding), `apps/sites/lib/site.ts`, `apps/web/lib/{share/resolve,pay/api,forms/persist}.ts` (and `edge-headers.ts` once
  the edge-proof branch lands),
  `apps/operator/worker/index.ts`, `apps/directory/src/hooks.ts` (webhook fan-out), the Workers' test scripts.
- New: page meta `academorix-region`; `/api` proxy and `go.` by region; `/hooks/<provider>` fan-out; operator
  `/api/<region>/…` with cookie prefix `__Host-ops.<region>.`. The edge proof header goes to every region.
- Tests (two regions): a `ksa` slug proxies to `api-ksa` and its page carries `ksa`; a custom host in `ksa` goes
  there; an unknown slug, a timeout or an error falls back to the default region; a `ksa~` code sends `go.` to
  `ksa`, an untagged one to the default region; fan-out reaches both regions and answers 200 if one accepts;
  operator cookies of one region never reach the other; leads always go to the default region.
- Depends on: A (`regions.ts`, directory API).

### C. Cross-region backend pieces

- Files: new `services/lib/region-peer.ts`; `services/platform/tenancy/{organizations,rollups,org-access,org-billing,billing,billing-provider,academy-invites,signup}.ts`;
  `services/platform/identity/better-auth.ts` (cookie prefix per region; a distinct passkey error);
  `services/platform/support/{academy-invites,intercom}.ts`; `services/money/commerce/{stripe,webhook}.ts`
  (`metadata.region`); token minting in `services/platform/notifications/short-links.ts`,
  `services/comms/marketing/short-links.ts`, `services/coaching/development/api-shares.ts`, the commerce pay
  links, `services/academy/people` family invites and `services/academy/scheduling/feeds.ts`; processor policy in
  `services/platform/files/scan.ts`, `services/platform/ocr/providers.ts` and
  `services/platform/ai/{config,inference-geo}.ts`.
- New: tenancy migration `NN_account_home_region.up.sql` (`accounts.home_region`, `account_region_links
  (account_id, region, linked_at)`, no person); endpoints `POST /organizations/:id/region-links` (owner; returns
  a grant signed by the home region, carrying no user id), the `organizationLink` input on `POST /academies`,
  `GET /region-peer/organizations/:id/rollups`, and `otherRegions` on `GET /organizations/:id/home`; secret
  `RegionSigningKey`.
- Tests (two regions): roll-ups across regions are counts and minor units per currency only (a schema test
  refuses names, emails and person ids); peer calls are refused with a wrong key, an expired time, a replay or an
  unknown region; an organization link grant is single-use and only for its account; a billing webhook for the
  other region's tenant answers 200 and applies nothing; tagged tokens resolve only in their region; the default
  region's cookie name and tokens are unchanged; scan, OCR and AI are off in a region whose policy says so; the
  founding-offer place is claimed once across regions.
- Depends on: A.

### D. CI, deploy, secrets, runbook

- Files: `.github/workflows/backend.yml` (matrix job), `.github/workflows/frontends.yml` and
  `tools/scripts/deploy-frontends.sh` (deploy `apps/directory`, D1 migrations, registry bundled),
  `.github/workflows/desktop-release.yml` (CSP from the registry), `tools/scripts/{deploy-backend,rollback-backend}.sh`
  (`--region`), new `tools/scripts/regions-matrix.mjs` and `tools/scripts/regions-check.mjs`,
  `tools/scripts/secrets/{sync-to-encore,check-secrets}.sh` (`--region`, layered folders), new
  `tools/scripts/secrets/region-keys.sh` (the owner generates the key pair; the private key goes to Infisical over
  stdin, the public key is printed for `regions.json`), `services/figentra.yaml`, new
  `docs/runbooks/open-a-region.md`.
- Runbook, infrastructure only: cloud account and region → Encore environment `prod-<id>` linked to it → custom
  domain `api-<id>.academorix.com` → scan bucket with GuardDuty → Infisical `/services/backend/regions/<id>` →
  `region-keys.sh` → the `regions.json` entry → `sync-to-encore.sh --region <id>` → `check-secrets.sh` →
  register the webhook URLs and OAuth callbacks for the new origin → run `backend.yml` and `frontends.yml` → smoke
  test.
- Tests: `regions-matrix.test.mjs` (one region → exactly today's env names and health URLs; two → default first);
  `regions-check.test.mjs` (a cloud region outside `policy.yaml` fails and names this ADR); a dry run of
  `sync-to-encore.sh` with two folders (region wins, nothing printed).
- Depends on: A (registry), B (directory Worker exists).

### E. Console and desktop

- Files: `apps/console/src/lib/{config,live,workspace-host,remote-config,tenancy}.ts(x)`,
  `apps/console/src/routes/{sign-in,sign-up}.tsx`,
  `apps/console/src/components/dashboard/settings/organization-page.tsx`,
  `packages/academorix/api/src/http/{client,mode}.ts` (region-aware mode, region in query keys),
  `apps/console/src-tauri/src/live.rs` and the desktop keychain code (an entry per region).
- Tests (two regions): the page meta selects the origin; the `app.` picker merges two regions' memberships and
  shows "Sign in to <region>" for one without a session; sign-up posts to the invite's region; query caches of the
  two regions never mix; the desktop live-URL check accepts each region's origin and still refuses look-alikes.
- Depends on: A; B for the meta tag (mockable).

### F. Mobile

- Files: `apps/mobile/lib/{live,api,config,session,session-reset,tenancy,academy-address,join-link,deep-link,query,mutation-queue,queue-storage,push,remote-config}.ts(x)`,
  `apps/mobile/app/{find-academy,have-invite,sign-in,switch-academy}.tsx`, `apps/mobile/app/join/[token].tsx`,
  the family home (`apps/mobile/app/family/(home)/index.tsx`, `lib/sibling.ts`),
  `packages/figentra/identity/src/native/index.ts` (store per key; already parametric).
- Tests (two regions): two sessions held and merged; the children list is the union with each child's academy
  and region in words; signing out of one region keeps the other; the offline queue replays each item to its own
  region; a tagged invite or link picks its region; with one region the SecureStore key and every request are
  unchanged (snapshot).
- Depends on: A.

File overlap is limited to `packages/academorix/domain/src/regions.ts` (A owns it; the others import it) and
`apps/directory` (A builds the directory, B adds `hooks.ts`).

## Consequences

- Residency holds by construction: a cell can't read another cell's rows, and the only cross-cell data is counts,
  ids and slugs.
- People in two regions have two accounts, two passwords or passkeys, and two sign-ins. The clients hide the seams.
  Erasure and data export are per region, and the privacy text must say so.
- Organization-level views across regions are counts only. Billing per organization (ADR 0030, open) becomes
  harder across regions.
- Every new public token type must be tagged, and every new peer endpoint must be counts-only. Both are review
  checks.
- One more Worker (`apps/directory`) and one D1 database to run. With one region, its failure changes nothing.
- The scan copy, Textract and Bedrock in `eu-west-1` contradict UAE residency today. They must move into the cell
  or be off (ADR 0004's revival trigger).

## Open questions for the owner

1. Where does production run today: the KS AWS account in `me-central-1`, or Encore Cloud EU as P-1 said? If EU,
   the UAE cell has to be created and the pilot's data moved before `uae` is true.
2. Does Encore Cloud offer `me-central-1` for the KS account (6.1, ACA-508)?
3. Region ids and display names (`uae`, `ksa`, `eu`, `us`, `eg`)?
4. Processor bases per region: Anthropic US inference outside the UAE; Resend, Twilio and Didit transfers; the
   Sentry DSN host. Move scanning into `me-central-1` (is GuardDuty Malware Protection for S3 offered there?) and
   keep Textract and Bedrock off in the UAE?
5. Is the founding-offer cap global across regions (this ADR assumes yes)?
6. Is one operator account per region acceptable for the ops team?
7. One shared staging, or a staging environment per region?
8. Public sign-up: region choice suggested by country, or invite-only per region?
9. KSA hosting: wait for AWS's Saudi region, or GCP Dammam through CNTXT (needs a Saudi billing address and
   Encore support)? Egypt: licence route or local host (counsel)?
10. The plan is large for the launch freeze: build all six workstreams now as directed, or land Wave 0 first and
    the rest behind the one-region invariant?

## Revival trigger

The first academy that needs a region other than the default (open it with `docs/runbooks/open-a-region.md`), or
any change in where a processor in §8 may run.
