# Plan: one shared package set for Academorix, Retail OS and Legal OS

- Status: **proposed** (planning only, nothing built). Decision record: [ADR 0026](../adr/0026-shared-platform-packages-home-and-scopes.md).
- Date: 2026-10-17. Inventory taken read-only from local checkouts on that date (sizes are `src` lines; figentra-repo sizes exclude tests).
- Out of scope: the desktop shell and hardware layer. Those are planned in `docs/plans/desktop-kit-plan.md` and
  ADR 0025 (PR #425), and this plan only adjusts their scope name (§2.3).
- Respects the launch freeze: nothing here touches Academorix before v1.0 ships and the merge train
  (`integration/landing-*`) is closed. Academorix is the **source** of most packages and becomes a consumer last.

## 1. What exists today

### 1.1 The duplication in one paragraph

Academorix's 13 `packages/figentra/*` are product-free in intent but are still named `@academorix/*`. Legal OS
copied all 13 on 2026-10-15 (pin `86605a61`) and renamed them `@juristra/*` (its ADR 0002 says to delete them
"when these packages move to a shared registry"). It also copied 10 files of `services/lib` and wrote six small
`services/platform/*` services by hand. Retail OS has no backend yet. It wrote its own `contracts`,
`api-client`, `analytics`, `branding`, `documents` and `market`, which overlap the same 13. The figentra repo
(`github.com/figentra/os`, local `~/Projects/figentra`) has 56 `@figentra-os/*` framework packages, about 250k
lines, built on one DI container, plus 4 `@figentra/*-config` tooling presets. **No product depends on a single
one of them.** Today the same platform code exists in three copies, and a fourth framework sits beside them that
nobody uses.

### 1.2 Academorix `packages/figentra/*` (named `@academorix/*`): the main source

"Drift" is the number of changed lines against the Legal OS copy after product words are normalised. Low drift
means a verbatim copy. High drift means Legal cut out a product part.

| Package | Size | Purpose | Exports | Consumers | Drift vs `@juristra/*` | Overlaps |
| --- | --- | --- | --- | --- | --- | --- |
| analytics | 2.4k | `defineEvents` catalog, prop allow-list, PII redaction, consent; PostHog/GA4/debug adapters | `. react web native` | console, mobile, web | 54 | `@retail-os/analytics` (same idea, written separately), `@figentra-os/analytics` (3.5k, unused) |
| audit | 2.3k | action catalog, `AuditEvent`, field classification + redaction, access log | `.` | services, console | 1096 (access log dropped) | `@figentra-os` none; services/platform/audit |
| backend-kit | 0.3k | pure server helpers: retry, token crypto, Stripe signature, academy email palette | `. ./*` | services | 1006 (palette dropped) | services/lib (ADR 0010 §4 moves more here) |
| collaboration | 1.8k | presence protocol, keyed Yjs codec, transport-agnostic sync | `.` | presence, studio-sync, console | 2 | `@figentra-os/collaboration` (stub) |
| db | 1.0k | MikroORM config factory over Encore `SQLDatabase`, UUIDv7, scoped entities | `.` | every service | 24 (tenant id kind) | `@figentra-os/tenancy` ports |
| forms | 2.6k | `defineForm` (zod + coded fields + steps), ApiError mapping; product schemas | `. schemas web native` | console, mobile | 6161 (academy schemas dropped) | `@figentra-os/forms` (3.7k, unused) |
| i18n | 1.7k | `defineLocales`, typed ICU keys, region-aware money/date formatting | `. react native check definitions locales/*` | all apps, emails | 36 | `@figentra-os/i18n` (7.7k, unused), `@retail-os/market` formatting |
| iam | 3.9k | `definePermissions`, `defineRole`, grants on scope paths; academy catalog | `. react refine` | console, mobile, services | 16k (catalog swapped) | `@figentra-os/iam` (4.8k, unused) |
| identity | 2.4k | session types, `IdentityClient`, identifier-first sign-in, Better Auth glue | `. better-auth web native native/live server` | all apps, identity svc | 187 | `@figentra-os/identity` (3.9k, unused) |
| pdf | 0.2k | `renderPdf` via @react-pdf, page/table/money primitives | `.` | finance, documents | 0 | `@retail-os/documents/pdf` |
| settings | 1.1k | `defineSettings`, inheritance resolution engine, codegen | `. codegen` | settings svc, console | 10 | `@figentra-os/settings` (2.5k, unused) |
| tenancy | 1.4k | `TenantProvider`, hooks, tenant + scope switchers | `. web native` | console, mobile | 159 (scope types) | `@figentra-os/tenancy` + `scope` (4.8k, unused) |
| theming | 1.9k | tenant theme input + appearance → HeroUI v3 tokens (oklch), email + native output | `. web native email presets *.css swatches/*` | console, mobile, emails | 84 | `@retail-os/branding`, `@figentra-os/theming` + `brand` |

### 1.3 Academorix product packages and server code

| Package / folder | Purpose | Verdict |
| --- | --- | --- |
| `@academorix/domain` (178 files) | domain rules; `ids.ts`, `billing.ts` (money), `scopes.ts`, `tenancy.ts` are generic | generic part → shared contracts; rest stays (ADR 0010 split) |
| `@academorix/api` | 50+ per-domain clients, `http`, `react` hooks, `generated/` (ADR 0018/0019) | stays product; the generator and `http`/idempotency/errors core move to shared |
| `@academorix/brand` | vendored tokens, logos, pictograms, card frames | product data, stays |
| `@academorix/emails` | React Email templates, oklch tokens, i18n | templates stay; layout primitives → shared later (§3.6) |
| `@academorix/footbar` | Footbar wearable client | product, stays |
| `services/lib` (38 files) | auth-data, authz, grants, errors, idempotency, rate-limit, audit, synthetic-auth, testing, env-config, impersonation, support-access, plan-limits … | Encore-free part → `backend-kit` (ADR 0010 §4); generic Encore-bound part → shared `encore-*` (§3.1) |
| `services/platform/*` (15 services, 41k) | tenancy 15k, notifications 6.4k, identity 5.1k, support 2.6k, settings 2.0k, config 1.7k, iam 1.6k, activity, person-registry, files, onboarding, audit, ai, presence, live | logic → shared service packages composed into each app (§3.1); never a shared deployment |

### 1.4 Retail OS `packages/retail/*` (`@retail-os/*`)

| Package | Purpose | Exports | Overlap and verdict |
| --- | --- | --- | --- |
| contracts | ids (`Id<K>` over a prefix table), `Page<T>`, `WriteRequest`, `ApiErrorBody`, market/org/cash types | `.` | the generic third (ids, pages, writes, errors) is the same as `@academorix/domain` ids and `@juristra/contracts`. **Merge** into shared contracts; retail types stay |
| api-client | one typed interface per domain + mock adapter | `. mock` | the mock-adapter pattern is shared. Interfaces are replaced by the generated client once `services/retail` exists |
| analytics | `defineEvents`, PII allow-list, consent, `testing` | `. react testing catalogs/*` | **merge** into shared analytics (its `testing` subpath is the part Academorix lacks). Catalogs go to the app |
| branding | tokens → HeroUI vars, colour parsing, WCAG contrast | `. dom` | **merge** into shared theming (check the contrast core is not already there) |
| documents | receipt / invoice / credit-memo builders + pdf | `. pdf` | builders stay product; render on shared `pdf` |
| market | currency digits, tax, phone normalising, Intl formatting | `. react` | formatting → shared i18n/money; tax and phone rules stay product |
| sidekick | AI chat core + HeroUI Pro panel + mock transport | `. react mock` | overlaps the Academorix assistant (console + `platform/ai`). Shared core later (§3.4) |

### 1.5 Legal OS (`@juristra/*`)

- `packages/figentra/*`: the 13 copies (§1.2), with an `ORIGIN.md` pin and `tools/scripts/figentra-drift.mjs`.
- `packages/juristra/{contracts,api-client,brand}`: contracts copies Academorix ids/money/scopes/tenancy types.
  api-client is interfaces + mock + http, the same shape as Retail's.
- `services/lib` (11 files): `idempotency.ts`, `cache-cluster.ts` verbatim; the rest trimmed copies.
- `services/platform/{tenancy,iam,identity,audit,settings,entitlements}`: 2k lines, written by hand after Academorix's.

### 1.6 figentra repo (`github.com/figentra/os`)

- **Real and active** (1,098 commits since 2026-09-01, last 2026-10-13). It has its own package standard, ADRs
  and changesets, and is the first CI consumer of `figentra/platform`.
- `packages/os/*`, 56 packages as `@figentra-os/*`:
  - foundation: container 15.8k, router 11.2k, query 11.1k, logger 8.9k, events 8.2k, i18n 7.7k, storage 7.5k,
    transport 6.5k, filesystem, network, signals, config, contracts 1.3k, support 1.2k
  - runtime: realtime 9.1k, scheduler 6.6k, queue 5.8k, cache 5.2k, app 4.2k
  - experience: console (CLI framework) 12.8k, kbd 5.5k, pwa, forms, navigation
  - security: consent, iam, identity, scope, tenancy, csp
  - state: coordinator, theming, settings, feature-flags
  - application tier: definition, ir, compiler, schema-gen, runtime-core, experience. These are mostly stubs
    (13 are 32–54-line boundaries).
- `packages/tooling/*`: `@figentra/typescript-config`, `@figentra/oxlint-config`, `@figentra/vitest-config`,
  `@figentra/tsdown-config`. All are product-free and ready to consume.
- Only `@figentra/cli` is published (from `figentra/platform`). Under owner decision HUM-O23 (2026-10-16) it
  goes to **registry.npmjs.org as a private package in the paid `@figentra` npm org**, by trusted publishing (OIDC).

## 2. Home and scopes (decided in ADR 0026, owner to confirm)

### 2.1 Home: `github.com/figentra/os`

The `~/.claude/rules` files call the figentra repo retired and Basalt the source of truth. But no Basalt checkout
exists on this machine, and nothing in any product or CI repo refers to one. The figentra repo is the live one:
it is the repo ADR 0025 (desktop) chose, and the one `figentra/platform` CI runs against. **Recommendation: the
shared set lives in `github.com/figentra/os`.** If Basalt is real and newer, the plan moves over unchanged, and
only the repository name in ADR 0026 changes (owner decision **D1**). Either way, the rules files need one line
fixed so agents stop treating the live repo as retired.

Not the Academorix repo. A product repo with merge trains and a launch freeze must not be on every other
product's dependency path. ADR 0025 rejected this for the same reason.

### 2.2 Scopes

| Scope | Holds | Rule | Published |
| --- | --- | --- | --- |
| `@stackra/*` | the DI/reflection core: `contracts`, `container`, `support`, metadata, discovery, mapped-types, pagination, pipeline (rules' definition) | product-free; depends on nothing above it | npm. Public or a second org (**D2**) |
| `@figentra/*` | the platform: everything shared by products. Frontend logic, Encore libraries and service packages, generator, tooling presets, console feature packages, desktop/devices | `define*()` factories only, no product literal; may use `@stackra/*` | npm, private, `@figentra` org (HUM-O23) |
| `@academorix/*`, `@retail-os/*`, `@juristra/*` | product definitions, domain, brand data, generated API client, apps, services | may use both tiers; never published | no |

Why not keep `@figentra-os/*`? Under HUM-O23 a private npm package must sit under the org's scope, and the paid org
is `@figentra`. Keeping `@figentra-os` costs a second paid org for no gain. The rules already name the core
`@stackra` and the platform `@figentra`. Renaming is cheap **now** because nothing outside the figentra repo
imports `@figentra-os/*`. After products consume it, it will not be.

The rename inside the figentra repo is mechanical. The core packages go to `@stackra/*`. Every other
`packages/os/*` package that a product actually adopts goes to `@figentra/*`, and the rest keep their names until
they are adopted (**D3**).

### 2.3 Effect on the desktop plan (ADR 0025, PR #425)

ADR 0025 names `@figentra-os/desktop` / `@figentra-os/devices` and the registry `npm.figentra.com`. HUM-O23
supersedes that registry, and §2.2 supersedes the scope. The packages become `@figentra/desktop` /
`@figentra/devices` on registry.npmjs.org. Nothing else in ADR 0025 changes. The amendment is noted in ADR 0026
and needs one line in 0025 before it is accepted.

### 2.4 How products consume

- **npm, private `@figentra` org, semver, changesets.** Each product depends on `@figentra/<pkg>@^<major>` and gets
  minors through Renovate. A product repo reads with `NPM_READ_TOKEN` from Infisical `/ci` (already the CLI
  pattern; a human sets it). Locally, a developer's npm login handles it. No token in any `.npmrc` in a repo.
- **Not git dependencies.** pnpm cannot install one package from a monorepo subfolder by git ref without a build
  step on install. Each consumer would also rebuild it, and the lockfile would pin a commit rather than a version.
- **Local development across repos:** `pnpm link` / `pnpm.overrides` with a `link:` path, never committed.
  A `pnpm verify` check fails if an override is left in.
- **Until a package is published:** the product keeps its copy, with the pin-and-drift check that Legal OS already
  runs (`figentra-drift.mjs`, generalised and shipped in `@figentra/repo-scripts`). No new copies are made: Retail
  waits for the published package rather than making a fourth copy.
- **Release:** one release workflow in the figentra repo publishes changed packages by trusted publishing (OIDC),
  as `@figentra/cli` already does. Packages ship built ESM + `.d.ts` (`@figentra/tsdown-config`), not TS sources.
  Each Academorix package today exports `./src/*.ts`, so this is a real build step to add.

### 2.5 Encore constraint (affects §3.1)

Encore finds endpoints, databases, topics, caches and buckets only from literal declarations inside a folder that
has `encore.service.ts`, inside the app. A library in `node_modules` cannot declare any of them. So:

- A shared **library** (`@figentra/encore-*`) holds only logic and types. The product's service declares the
  `SQLDatabase`, `Topic` and `CacheKeyspace`, then passes them in (`createIdempotency({ keyspace })`).
- A shared **service package** holds handler logic, entities, migrations and a `kind-encore-service` manifest.
  `figentra encore compose` (figentra/platform, manifest 2.2) writes the literal service folder into **each
  product's own Encore app**. Each product then has its own tenancy service, with its own database, in its own
  app. That means one Encore app per product, and code is shared but services are not.
- Row 14.9 (Encore partnership) asks Encore about "multi-package app assembly". If Encore ships that, compose
  becomes optional. The plan does not wait for it.

## 3. Group by group: keep / merge / extract / new

Legend: **keep** = stays in the product. **extract** = move one package out of Academorix as the winner.
**merge** = winner absorbs named pieces of the others. **new** = no source yet; build only when a second
consumer needs it.

### 3.1 Backend platform libraries and services

| Target `@figentra/*` | Action | Winner (source) | Absorbs / drops | Size |
| --- | --- | --- | --- | --- |
| `db` | extract | Academorix `db` | tenant id kind becomes an option (Legal's patch) | S |
| `backend-kit` | extract | Academorix `backend-kit` + the Encore-free `services/lib` files (ADR 0010 §4) | academy email palette stays product | S |
| `encore-kit` | extract | Academorix `services/lib`: idempotency (verbatim in Legal), errors, auth-data, authz, grants, rate-limit, synthetic-auth, env-config | each takes the Encore primitive as an argument (§2.5). impersonation / support-access / plan-limits go with their services | M |
| `encore-tenancy` (row 14.11) | extract | Academorix `services/platform/tenancy` + `@academorix/tenancy` server parts | RLS migration template, `withTenant`/`withScope`, scope tree, sweeper; Legal's 454-line rewrite is deleted | L |
| `encore-testing` (row 14.11) | extract | Academorix `services/lib/testing.ts`, `orm-isolation.test.ts`, provider fakes (ADR 0017) | isolation-test kit: tenant B sees zero rows, no-`withTenant` fails closed | M |
| `encore-audit` | merge | Academorix `audit` package + `platform/audit` service | access log is a product extension | M |
| `encore-iam` (row 14.12) | merge | Academorix `iam` core + `platform/iam` | catalogs (`src/academorix/*`, `src/juristra/*`) go to each product's definitions | M |
| `encore-identity` | extract | Academorix `identity` (`server`, `better-auth`) + `platform/identity` | Legal's 601-line rewrite deleted | L |
| `encore-settings` (row 14.12) | extract | Academorix `settings` + `platform/settings` | — | M |
| `encore-outbox`, webhooks intake, privacy ops, notifications, files, presence | new / extract later | Academorix services of the same name | rows 14.11–14.12, tier 2. Not before a second product needs each | L each |
| entitlements | keep | Legal `platform/entitlements` (87 lines) | the billing plan decides it; not shared yet | — |

Service packages ship as compose inputs (§2.5), never as a running shared service. A product adopts one by
listing it in its `kind-encore-app` and running compose.

### 3.2 Contracts and API client

| Target | Action | Winner | Absorbs | Size |
| --- | --- | --- | --- | --- |
| `@stackra/contracts` | merge | `@figentra-os/contracts` (ids, AuthData, envelope, pagination, versioning) | `Id<K>` over a product prefix table via `defineIdPrefixes()`; `Page<T>`/cursor; `WriteRequest`/idempotency; `ApiErrorBody`; money (`currencyExponent`, minor units) from `@academorix/domain` `ids.ts`/`billing.ts`, `@juristra/contracts`, `@retail-os/contracts/common` | M |
| `@figentra/api-core` | extract | `@academorix/api` `http/`, `errors.ts`, `idempotency.ts`, `client.ts` | the mock-adapter pattern from `@retail-os/api-client/mock` and `@juristra/api-client/mock`; transport middleware from `@figentra-os/transport` only if adopted (D3) | M |
| `@figentra/encore-query` (row 14.13) | extract | the hooks generator (ADR 0018/0019, `defineEndpoint` + registry) | TanStack hooks + Refine adapter + fixtures, generated per product | M |
| per-product generated client | keep | each product | Retail and Legal swap hand-written interfaces for generated ones when their Encore services exist | — |

### 3.3 Frontend logic (platform-agnostic core + `web` / `native` subpaths)

| Target `@figentra/*` | Action | Winner | Absorbs | Size |
| --- | --- | --- | --- | --- |
| `analytics` | merge | Academorix `analytics` | Retail `testing` subpath + consent bits; `ACADEMORIX_EVENTS` and Retail catalogs move to apps | S |
| `i18n` | merge | Academorix `i18n` | `@retail-os/market` currency/number formatting; locale lists become app definitions (no `"en" \| "ar"` type) | S |
| `theming` | merge | Academorix `theming` | `@retail-os/branding` colour parsing + WCAG contrast if missing; presets become brand data | M |
| `tenancy` (client) | extract | Academorix `tenancy` | scope types are injected (`defineScopeTypes`), never a default academy tree | S |
| `identity` (client) | extract | Academorix `identity` | `*_AUTH_SERVER` sketches become app definitions | S |
| `iam` (client) | extract | Academorix `iam` `react`/`refine` | — | S |
| `forms` | extract | Academorix `forms` core | `schemas/*` stay product (Legal already dropped them) | S |
| `settings` | extract | Academorix `settings` | — | S |
| `collaboration` | extract | Academorix `collaboration` (2 lines drift) | — | S |
| `@figentra-os/{i18n,forms,iam,identity,settings,theming,analytics,tenancy}` | do not adopt now | — | these are unused rewrites of the same ideas on the DI container. Moving products onto the container is decision **D4** and is not part of this plan | — |

### 3.4 Console feature packages (web only, `@figentra/feature-<name>`, `create<Name>Feature(options)`)

**New, only on a second consumer.** The candidates are already in the Academorix console:

- auth screens (`components/auth`)
- appearance editor
- assistant panel + `platform/ai` client: merge with `@retail-os/sidekick`, whose core wins because it is
  transport-agnostic and has a mock
- support access
- audit log viewer
- settings UI

The Juristra console is the likely second consumer, starting with auth. Each one is M. Until a second consumer
exists, a feature stays in its app (module-boundary rule).

### 3.5 Mobile shell

**New, native only, deferred.** The shared logic is already reachable through the `native` subpaths above
(identity/native SecureStore session, tenancy/native, i18n/native, analytics/native, theming/native). A
`@figentra/mobile-shell` package would hold only provider composition, push registration and the OTA update
check. It is native-to-native, so the no-shared-components rule (web ↔ native) is respected. Build it when the
Retail or Juristra app reaches sign-in + push. Size M.

### 3.6 Emails and PDF

- `@figentra/pdf`: **extract**. Academorix `pdf` is verbatim in Legal (0 drift). `@retail-os/documents` keeps its
  builders and renders through it. Size S.
- `@figentra/email`: **new, deferred**. Layout primitives + oklch token bridge from `@academorix/emails`
  (`components/`, `oklch.ts`, `tokens.ts`), with `theming/email` as the theme input. Templates stay in each
  product. Build it when Retail sends its first receipt email. Size S.

### 3.7 Testing fakes and the isolation harness

- `@figentra/encore-testing` (§3.1): the tenant-isolation kit and synthetic AuthData.
- Provider fakes (ADR 0017): recording fakes sit at the provider registries. The fake recorder goes in
  `encore-testing`; each provider's fake ships with its service package.
- Client-side mocks: one `createMockAdapter()` in `@figentra/api-core` replaces both product mocks.
- Analytics `testing` subpath (from Retail): kept on the shared analytics package.

### 3.8 Tooling and CI

| Target | Action | Winner | Size |
| --- | --- | --- | --- |
| `@figentra/typescript-config`, `oxlint-config`, `vitest-config`, `tsdown-config` | keep (already in figentra repo) → publish, products adopt | figentra `packages/tooling/*` | S |
| `@figentra/repo-scripts` | merge | figentra `tooling/scripts` + Academorix `check-package-shape`, `new-package`, `package-families` + Legal `figentra-drift.mjs` | S |
| CI | keep | `figentra/platform` reusable workflows by pinned ref (its ADR 0002) | — |
| boundary lint | new rule in `oxlint-config/boundaries` | `@stackra/*` ↛ `@figentra/*` ↛ products; a shared package may not contain a product literal (grep check for brand words, locale unions, project ids) | S |

### 3.9 Desktop

The desktop shell and hardware layer are handled by ADR 0025 and `docs/plans/desktop-kit-plan.md`, with the scope
rename in §2.3.

## 4. House rules this plan keeps

- **One Encore app per product.** Service packages are composed into each app; there is no shared deployment, no
  second app and no gateway.
- **Factories, not literals.** Every package listed above has a literal to remove before publishing (row 14.10):
  `ACADEMORIX_EVENTS`, `ACADEMORIX_LOCALES`, `ACADEMY_TYPES`, academy scope trees, `src/academorix/*` catalogs,
  the `*_AUTH_SERVER` sketches, `ACADEMY_MIN_LENGTH_CEILING`, the email palette, and `@academorix/domain` imports
  for `ID_PREFIX`. Each becomes a `define*()` input that the app supplies. The `ID_PREFIX` coupling that Legal's
  ADR 0002 calls "the one deliberate compromise" goes away with `defineIdPrefixes()`.
- **No shared React components across web and native.** Packages split `core` / `web` / `native`. Console features
  are web only; the mobile shell is native only.
- **One-way dependencies.** `@stackra/*` → nothing; `@figentra/*` → `@stackra/*`; products → both. A shared package
  never imports a product package (lint rule, §3.8).
- **Not built yet stays not built.** The figentra repo's application tier (definition / ir / compiler /
  runtime-core / experience) is a runtime resource engine + SDUI, which the rejected list (R7) forbids for
  products. It is not part of the shared set, and a product does not adopt it without an architecture-guardian
  ADR.

## 5. Phased extraction order

Sizes: S ≤ 1 day, M 2–4 days, L 1–2 weeks (one builder agent). "Gate" = the condition for starting.

| Phase | Work | Size | Gate | First consumer |
| --- | --- | --- | --- | --- |
| **P0** Decisions | owner answers D1–D5; ADR 0026 accepted; 0025 amended (§2.3); rules files fixed (Basalt line) | S | — | — |
| **P1** Publish rail | release workflow in figentra repo (tsdown build, changesets, trusted publishing); rename `@figentra-os` core → `@stackra/*` (D3); publish the 4 tooling presets + `repo-scripts` | M | P0 | Legal OS, Retail OS (tooling) |
| **P2** Pure, near-verbatim packages | `pdf`, `collaboration`, `settings`, `db`, `i18n`, `analytics`, `theming` (drift ≤ 84 lines each); strip literals; Retail's analytics `testing` + branding contrast merged in | M (≈1 week total) | P1 | Legal OS deletes its copies; Retail drops `analytics`/`branding` |
| **P3** Split packages + contracts | `@stackra/contracts` merge (`defineIdPrefixes`); `tenancy`, `identity`, `iam`, `forms`, `audit`, `backend-kit` client/core parts with catalogs moved to products; `@figentra/api-core` + mock adapter | L | P2 | Legal OS, Retail OS (`contracts`, `api-client/mock`) |
| **P4** Encore tier 1 (rows 14.10–14.11) | `encore-kit`, `encore-testing`, `encore-tenancy`, `encore-identity`, `encore-audit` as libraries + compose service packages | L (2–3 weeks) | P3; `figentra encore compose` released (figentra/platform DEF-1) | Legal OS replaces `services/platform/*` + `services/lib`; Retail OS starts `services/retail` on it |
| **P5** Generator (row 14.13) | `@figentra/encore-query` from ADR 0018/0019 | M | P4 | Retail, Legal |
| **P6** Academorix switches | Academorix replaces `packages/figentra/*`, `services/lib` and the platform services it extracted with the published packages, one package per PR | L | v1.0 shipped, merge train closed, implement-only phase over | Academorix |
| **P7** On demand | `encore-iam`, `encore-settings`, tier 2 services (row 14.12); `feature-*` console packages; `mobile-shell`; `email` | M–L each | a second product needs it | whoever asks |

Rough total to P6: 7–9 weeks of one builder agent. P2 alone already removes about 10k of the 23k copied lines from Legal OS
and stops Retail from making the third copy.

During P2–P5, a package's source of truth moves to the figentra repo **at the moment it is extracted**. Academorix's
local copy is then frozen except for fixes, and each fix is ported upstream in the same week. The drift script
(P1) reports any difference.

## 6. Owner decisions (all decided 2026-10-17)

| # | Decision | Recommendation |
| --- | --- | --- |
| D1 | Is Basalt real? If not, confirm `github.com/figentra/os` as the shared home, and fix the rules files that call it retired | **Decided 2026-10-17: figentra/os** |
| D2 | `@stackra/*` on npm: public packages (free, product-free code) or a second paid private org | **Decided 2026-10-17: public** |
| D3 | Rename `@figentra-os/*` now: core → `@stackra/*`, adopted packages → `@figentra/*` (cheap while unconsumed) | **Decided 2026-10-17: rename now** |
| D4 | Do products adopt the DI container framework (`@figentra-os/container` + router/query/logger…) at all? This plan assumes **no** for now and extracts the proven Academorix code instead | **Decided 2026-10-17: not now; revisit after P6** |
| D5 | Ordering: Legal OS + Retail OS consume first, Academorix last (after v1.0 + merge train) | **Decided 2026-10-17: yes** |
| D6 | npm read access: a human creates `NPM_READ_TOKEN` (read-only) for each product's Infisical `/ci` and adds developers to the `@figentra` org | **Decided 2026-10-17: yes (a human sets the token values)** |

## 7. Risks

- **Encore resources in packages.** If compose slips (DEF-1), P4 can still ship as libraries, with each product
  hand-writing the thin service files it needs (as Legal does today, but thinner).
- **Two sources during migration.** Fixes land in Academorix during the freeze. The weekly upstream port and the
  drift check are the mitigation. Skipping them recreates the problem.
- **Built output.** Academorix packages export TS sources today. Switching to built ESM can surface type errors
  that were hidden by `paths`. Expect P2 to find some.
- **Scope rename after adoption** is expensive, which is why D3 is in P0.
