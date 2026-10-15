# Academorix: status, gap analysis and master checklist

> **Backend decision (2026-09-28, user):** Encore.ts + **MikroORM v6** + Postgres (in-region, e.g. AWS me-central-1). One Encore app in `services/`. Better Auth runs inside identity. Tenant isolation is `withTenant` / `withScope` + RLS ENABLE + FORCE. Standalone Academorix conventions; no Basalt / Figentra rules. MikroORM `defineEntity` (no decorators) + a global tenant/scope filter on top of RLS. No Supabase, no Drizzle.

> The next batch of work, queued to start when Phase 1 finishes, is in `PHASE2.md`.

As of 2026-09-28. This file is the roll-up. `PENDING-TASKS.md` holds the open items, and `TASKS.md` holds each agent's delivery log.

> **FINAL VERIFICATION (2026-09-30)**: See `FINAL_VERIFICATION_REPORT.md` for comprehensive test results.
> **Current Status**: 🟡 Production-ready for demos
> **Test Results**: ✅ 1,356 tests passing (100% pass rate) · ✅ backend `tsc --noEmit` clean (0 errors, re-measured 2026-10-15); `pnpm lint` 0 errors (~800 warnings), `oxfmt --check` clean.

Legend: ✅ done and verified · 🟡 built on fixtures / partially verified · ⬜ not started · 🔒 needs a human (account, secret, decision).

---

## 1. Where every surface stands

| Surface                        | Stack                                                                  | State   | Honest summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile** (`apps/mobile`)     | Expo SDK 57, HeroUI Native (+Pro), Uniwind Pro, Expo Router NativeTabs | 🟡      | Feature-rich on **fixtures**. Three role-aware personas, about 90 screens. It runs on the iPhone 17 Pro simulator dev build. Not yet built:<br>• a real backend and real auth;<br>• a push server (APNs key), storage uploads and the Stripe SetupIntent endpoint (the native modules themselves are in the build);<br>• EAS builds and store listings;<br>• Arabic/RTL;<br>• offline sync.                                                                                                                                                                                                                                                                                                                                                               |
| **Console** (`apps/console`)   | Vite + React Router 7 + Refine + HeroUI Pro, PWA                       | 🟡      | About 145 components. Refine runs on our fixture data provider. It has:<br>• the drawer system and stepped create flows;<br>• Shopify-style settings;<br>• every module's pages.<br><br>It's partly clicked through as owner and front desk. The ~1 MB UI chunk needs splitting. There's no real auth, no deploy and no Tauri shell.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Landing** (`apps/web`)       | Next 16 + Sanity (next-sanity 13), OG/JSON-LD                          | 🟡      | Builds 118 pages with Sanity reachable and with `SANITY_DISABLED=1`. **All landing copy is authored in Sanity** (2026-09-29): pages, navigation and a full `siteSettings` (footer, contact, social, chrome, notices, consent banner, 404, SEO defaults, form copy, component labels); the repo copy is a build-time fallback snapshot guarded by a test. Arabic drafts of every document (45 + 43 translation links) are generated but **not imported** 🔒 (studio README). Not yet done:<br>• the imports + translation-link migration 🔒;<br>• the `ResendApiKey` secret on the deployment;<br>• the revalidate webhook;<br>• the deploy;<br>• Arabic for registry terminology and device-mockup sample text (code);<br>• the rename to `apps/landing`. |
| **Studio** (`apps/studio`)     | Sanity Studio **v6.16** (upgraded 2026-09-28)                          | 🟡      | It has 13 document types (incl. the resource library: post, caseStudy, template, webinar, changelogEntry, helpArticle — 2026-09-29) and 61 section types, EN/AR, Presentation and typegen, and it runs locally. It is **not deployed**, because `sanity deploy` hasn't been run. Upgraded to Sanity v6 on 2026-09-28; the translation-link data migration 🔒 is a human step (studio README).                                                                                                                                                                                                                                                                                                                                                             |
| **Domain** (`packages/academorix/domain`) | TypeScript, zod, rrule                                                 | ✅      | 328 tests. It holds the rules for every module: athletes, scopes, scheduling, safety, notifications, commerce ledger, player cards, studio, wearables.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **API** (`packages/academorix/api`)       | Client contract + **fixture adapter** + React Query hooks              | 🟡      | 170 tests. The contract is complete for the fixture world. There is **no real transport**: no Encore client, HTTP adapter or auth headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Other packages**             | `brand`, `tenancy`, `footbar`, `emails`                                | ✅ / 🟡 | The tenancy package (10 tests), Footbar client (33) and React Email (9) are done. **Brand kit applied 2026-09-29** (tokens from the kit, favicons + web manifests, patterns, spot illustrations, UI pictograms, kit email frame; mobile icon/splash need a native rebuild 🔒 — see TASKS.md "Brand kit applied"; rollback tag `brand-before-kit`). `forms` (19 tests) and `analytics` (23 tests) landed 2026-09-28; `iam`, `identity`, `audit` and `i18n` are in progress.                                                                                                                                                                                                                                                                                |
| **Backend** (`services/`)      | Encore.ts + MikroORM 6 + Postgres (RLS ENABLE + FORCE), Better Auth    | 🟡      | **Foundation built 2026-09-28** (2C-1): one Encore app with `tenancy`, `identity` (Better Auth + the single authHandler), `iam` (grants + cache + `check`) and `audit` (hash chain, fed by `audit-recorded`); `@academorix/db` (UUIDv7 + public ids, `withTenant` / `withScope`, `scopePredicate`, RLS template). 53 `encore test` tests: isolation per service, RLS/drift per service, EXPLAIN (BitmapOr over GiST), dev seed. `encore run` + `seed:dev` load Elite + Ace locally. Not yet: the product modules (2C-2), the HTTP client swap (2C-3), deploy + `BetterAuthSecret` 🔒.                                                                                                                                                                     |
| **Repo hygiene**               | pnpm + Turbo                                                           | ⬜      | Missing:<br>• **Git commits:** there are none at all.<br>• **Lint/format:** no oxlint, oxfmt, lefthook or changesets.<br>• **CI:** none.<br>• **Remote:** none.<br><br>`verify` is typecheck + test only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

---

## 2. Identity, IAM and audit: the decision

### Recommendation: **Better Auth, in our backend. No Clerk, no Clerk Organizations.** Tenancy, IAM and audit are our own TypeScript.

| Question                                                                    | Clerk (+ Organizations)                                                                                             | Better Auth (self-hosted, TS)                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Child and family data residency (UAE/KSA PDPL)                              | Hosted by Clerk (US/EU). User PII leaves the region.                                                                | In **our** Postgres, in-region                                    |
| Tenant model                                                                | Flat orgs + roles. It can't express our **scope tree** (academy → org → region → branch → team) or grants on a path | We keep our scope tree and grants. Better Auth only authenticates |
| Families: one parent, many children, several academies                      | Awkward: each child is a user or metadata; per-MAU billing counts every family member                               | Persons + guardian links are ours; users are just credentials     |
| Passkeys, 2FA, social, magic link, email OTP                                | ✅                                                                                                                  | ✅ (plugins)                                                      |
| Mobile (Expo)                                                               | ✅ SDK                                                                                                              | ✅ `@better-auth/expo` + bearer/JWT (JWKS)                        |
| SSO/SAML for large academy groups                                           | ✅ (paid)                                                                                                           | ✅ SSO plugin                                                     |
| Cost at scale (parents + athletes)                                          | Per-MAU, grows with every family                                                                                    | Infra only                                                        |
| Lock-in                                                                     | High (user store, org model, UI)                                                                                    | None (our DB, MIT)                                                |
| Speed to first login                                                        | Faster                                                                                                              | A few days more                                                   |
| Consistency with the Basalt architecture (ADR-0153, identity = Better Auth) | Diverges                                                                                                            | Matches                                                           |

We use Better Auth for **authentication only**: users, sessions, credentials, passkeys, 2FA, OAuth, magic link, JWT/JWKS, API keys. We do **not** use its `organization` plugin, because tenancy and IAM are ours. `packages/figentra/tenancy` is already built on that assumption.

### Packages to create

| Package                                                                                                    | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Runs on     |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `packages/figentra/identity` (`@academorix/identity`)                                                               | Better Auth **client** factories (web + Expo) and session types. It also covers:<br>• the sign-in flows (identifier-first, passkey, magic link, 2FA challenge);<br>• the mobile secure-store session plus Face ID unlock / payment re-auth (`expo-local-authentication`);<br>• the account-switch hook and the rule that a console-only staff account is refused on mobile.                                                                               | web, native |
| `packages/figentra/iam` (`@academorix/iam`)                                                                         | The typed **permission catalog** (`athletes.create`, `invoices.refund`, `wallet.adjust`, …), `defineRole()`, and **grants on scope paths**. It also has:<br>• a Zanzibar-shaped `check(subject, relation, object)` pure evaluator;<br>• `resolvePermissions(grants, scopePath)`;<br>• the Refine `accessControlProvider` adapter and `useCan`.<br><br>It replaces the hand-written `refine/access-control.ts` and the role constants spread across `api`. | shared      |
| `packages/figentra/audit` (`@academorix/audit`)                                                                     | The audit event schema (actor, on-behalf-of, tenant, scope, action, target, before/after diff, reason, request id, IP/UA hash) and **PII redaction rules**. It also has:<br>• a hash chain for tamper evidence;<br>• the query model;<br>• the console `AuditLogViewer` + per-record `HistoryTab`;<br>• the "who viewed my child's data" projection (safety already has the shape).                                                                       | shared      |
| Backend `identity` / `iam` / `audit` services ✅ built (`services/`, 2026-09-28; see `services/README.md`) | Better Auth server and a single auth handler that turns a request into `AuthData`, alongside:<br>• the grants store + cache;<br>• an append-only audit table (RLS, `FORCE`), fed by an event from every write.<br><br>Secrets: `BetterAuthSecret`, `GoogleClientSecret`, `AppleClientSecret`, `MicrosoftClientSecret`, `ResendApiKey`. Values are set by a human.                                                                                         | backend     |

---

## 3. Remaining work: mobile (technical)

- **Backend wiring** 🔒⬜
  - Swap `createFixtureClient` for the HTTP client.
  - Auth via `@academorix/identity`.
  - Bearer/JWT on requests; token refresh.
  - Idempotency keys already exist.
  - Error mapping.
- **Native modules: one dev-build rebuild** ✅ (agent-native, 2026-09-28) — built on the iPhone 17 Pro:
  - `expo-camera`: pickup QR scan (verify screen) + QR on the family's code sheet ✅
  - `expo-image-picker`: pickup-person photo + document scan, kept locally until storage exists ✅
  - `expo-notifications`: the real `PushAdapter` + a local test notification (no APNs key) ✅
  - `expo-calendar`: "Add to calendar" on upcoming events (write-only access) ✅
  - `react-native-view-shot`: player card shared as an image (iOS; Android text until `expo-sharing`) ✅
  - `@stripe/stripe-react-native`: test-mode card field when `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` is a `pk_test_` key, else the demo stub; PaymentSheet waits on a SetupIntent endpoint 🟡
  - `@shopify/react-native-skia`: board field renderer, SVG fallback kept ✅
  - `expo-local-authentication`: Face ID unlock (opt-in) + payment re-auth ✅
  - `expo-web-browser`: Footbar OAuth in an ephemeral auth session ✅
  - `expo-updates`: self-restart on the LTR/RTL language switch ✅
  - `@react-native-community/datetimepicker`: the forms `date` slot ✅
- **AI entry points (coming soon)** 🟡 (2026-09-29): ✨ header button → context-aware assistant sheet (suggested prompts, "What I can do", Coming soon + Notify me, no answers) and inline Coming-soon cards for coach / family / athlete. Guardrail: `lib/assistant-context.ts` drops safeguarding / medical routes and keys (tested). The engine is not built.
- **Tablets / iPad** 🟡 (2026-09-29): width breakpoints (`lib/layout.ts`: compact < 600, medium, expanded ≥ 900); coach Today / Roster / Plans split views, board with a side tool rail, two-column family / athlete home, larger player card; NativeTabs `sidebarAdaptable` (iPadOS 18+). Checked on an iPad Pro 11" simulator.
- **Player card v2** 🟡 (2026-09-29): tiers Bronze < 65 · Silver 65–74 · Gold 75–84 · Elite 85+ (`CARD_TIER_THRESHOLDS`, Elite Skia sheen, still under reduced motion); juniors rated relative to their age group ("Rated against U10"); `cardSettings.hideNumbersUnderAge` (domain + fixture API + console Settings → Sports) hides every number for coach, family and athlete; coach-awarded special cards (Player of the Match, Most Improved, Tournament, Academy Graduate), each with its own design; card photo (coach / guardian, photo consent only, silhouette otherwise) with on-device subject lifting on iOS 17+ via the local Expo module `modules/subject-lift` (Vision `VNGenerateForegroundInstanceMaskRequest`) and a gradient-masked photo fallback; share-as-image only with photo consent. **🔒 needs a dev-client rebuild** (`pod install` + `expo run:ios`) before the cut-out works — until then the fallback is used. Android ML Kit subject segmentation ⬜ follow-up. Photos stay local until storage exists.
- **Arabic / RTL** 🟡: `packages/figentra/i18n` ✅, `I18nManager` + reload prompt ✅, tabs / headers / Settings (language + digits rows) translated ✅. Still to do: screens beyond the shell, logical-style audit of screens, Arabic fonts, a Hijri toggle in Settings.
- **Offline** ⬜: attendance + RSVP mutation queue with idempotency keys and a conflict inbox (no sync engine).
- **Analytics** 🟡: typed event catalog, `<Trackable>`, screen views, RSVP / pay events done; PostHog RN client (created only when `EXPO_PUBLIC_POSTHOG_KEY` is set, opted out until consent) + native consent sheet (`/consent`, Settings → Privacy choices) ✅. Left: the key (human); masked replay on native.
- **Forms** 🟡: `packages/figentra/forms` native adapter done; pickup-person sheet ported; native date/time picker via the `date` slot ✅. Left: port the other ad-hoc forms.
- **Quality** ⬜:
  - device QA on all personas and light mode;
  - accessibility (VoiceOver, dynamic type);
  - Maestro E2E smoke;
  - performance (list virtualisation, image caching).
- **Release** 🔒⬜:
  - `eas.json` profiles (development / preview / production);
  - bundle ids, icons, splash;
  - App Store Connect and Play Console apps;
  - privacy nutrition labels (child data!);
  - EAS Update channels;
  - in-app account deletion (Apple rule).
- **Product gaps** ⬜:
  - M3–M11 remainders (PENDING-TASKS.md);
  - messaging (coach ↔ guardian with safeguarding rules);
  - documents upload;
  - AI "coming soon" cards ✅ (entry points only; the engine is not built);
  - card history needs past-season enrollments;
  - tennis / basketball stat sources.

## 4. Remaining work: console (technical)

- **Backend wiring** 🔒⬜:
  - a Refine data provider over the HTTP client;
  - `authProvider` on Better Auth (cookie session);
  - ✅ `accessControlProvider` from `@academorix/iam` (done on fixtures, 2026-09-28);
  - ✅ audit log + History tabs from `@academorix/audit` (done on fixtures, 2026-09-28).
- **Integration fixes** ✅ (agent-console-fixes, 2026-09-28 — TASKS.md "Console integration fixes"):
  - merge the duplicate business-entity stores (console `fixture-settings.ts` vs API fixture);
  - remove the duplicate Finance "Refunds";
  - delete the dead `flows/stubs.ts` entries (M2, M10 announcement) and the unreachable safeguarding spec;
  - wire safety `RatioRule` into scheduling's `RatioGuard`;
  - make the Agenda "now" line use academy time;
  - wire `ScopePicker` into every create flow;
  - make the `archive` API real (delete/bulk delete).
- **Performance** ✅: `ui-kit` split (1.39 MB → 135 KB kit + `aria` 727 KB + `aria-components` 140 KB + `intl` 39 KB; HeroUI Pro per component group, `pro-agenda` loads with Schedule only); routes were already `lazy()` per page. A performance budget in CI is still ⬜.
- **Known limitation** ⬜: only one `useBlocker` can be active at a time (a dirty settings page plus a dirty drawer).
- **Click-through QA** ⬜:
  - DSL case queue (reem@);
  - EPTS fetch;
  - send announcement;
  - register commit;
  - transfer flow;
  - bulk actions;
  - commerce forms;
  - 375px on every page — 🟡 10 key pages checked at 375px, no horizontal overflow (Overview, Athletes, Schedule, Safeguarding, Orders, Refunds, Wallets, Announcements, Organization, Finance). The overlay flows above still need a visible-browser pass: the shared Browser pane was hidden (no frames → drawers never mount) and the Chrome extension was offline.
- **Analytics** ✅: PostHog web (after consent) + nav / CreateFlow step tracking + consent banner; `VITE_POSTHOG_KEY` to be set by a human.
- **i18n** 🟡: shell, nav, settings sidebar and ⌘K palette are translated; the user menu switches language (sets `<html lang dir>`) and digits. Module screens still use English literals.
- **Desktop** ⬜: Tauri v2 shell, auto-update, code signing 🔒.
- **Deploy** 🔒⬜:
  - Workers static assets with the SPA fallback;
  - `*.academorix.app` wildcard;
  - PWA verified in production.

## 5. Remaining work: landing and Studio

- **Landing:**
  - ~~Arabic routes (`/ar`), wired to the EN/AR documents~~ ✅; ~~Arabic body copy~~ ✅ drafted for every document 2026-09-29 (agent-sanity-100) — 🔒 import `seed/landing-en-replace.ndjson` + `seed/landing-ar-full.ndjson` + `seed/library.ndjson` + `seed/case-studies-drafts.ndjson` (studio README);
  - ~~form endpoints (waitlist, demo, DPA)~~ ✅ Next route handlers + Resend (set `ResendApiKey` 🔒; shared rate limit before launch);
  - GA4 + Search Console + consent banner;
  - revalidate webhook 🔒 (`SANITY_REVALIDATE_SECRET`);
  - draft mode 🔒 (`SANITY_API_READ_TOKEN`);
  - ~~move `/features` and `/demo` onto the page builder~~ ✅;
  - ~~delete the unused `audiences.tsx` / `testimonials.tsx`~~ ✅;
  - rename `apps/web` → `apps/landing`;
  - legal texts (lawyer) 🔒;
  - ~~confirm pricing (36 TODO markers)~~ ✅ (2026-10-04: none left; plans, limits and trial from `@academorix/domain`; re-import `page-pricing`);
  - real testimonials and logos 🔒.
- **Studio:**
  - `npx sanity deploy` 🔒;
  - ~~decide the **v4 → v6 upgrade**~~ — done 2026-09-28 (agent-sanity-v6); 🔒 run the `translation-metadata-language-field` migration before editors use the Translations menu;
  - roles for the marketing team;
  - the academy public-site content model (Refine `sanityDataProvider` via the backend; write token stays server-side).

## 6. CI/CD and hosting

| Target                   | How                                                                              | Notes                                                                                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Landing** (Next 16)    | **Cloudflare Workers via OpenNext** (`@opennextjs/cloudflare`) + Wrangler        | Not Pages: Cloudflare now steers Next to Workers. Preview per PR, production on `main`.                                                                                                                      |
| **Console** (static SPA) | **Workers static assets** (`wrangler.jsonc` exists) with SPA fallback            | `*.academorix.app` wildcard; custom hostnames later via Cloudflare for SaaS.                                                                                                                                 |
| **Studio**               | `sanity deploy` (Sanity-hosted) _or_ Workers static assets                       | Sanity-hosted is simplest.                                                                                                                                                                                   |
| **Mobile**               | **EAS Build → EAS Submit** (TestFlight / Play internal) + **EAS Update** for OTA | **Not Cloudflare.** A native app can't be hosted on Pages. We don't ship an Expo web build (the decision was a responsive console, not mobile web). EAS Hosting exists only if we ever need Expo API routes. |
| **Backend**              | Encore Cloud (or self-host Docker)                                               | Per-environment secrets set by a human.                                                                                                                                                                      |
| **Emails**               | Resend                                                                           | `ResendApiKey`, set by a human.                                                                                                                                                                              |

**Pipeline** (GitHub Actions or GitLab CI; pick one 🔒):

1. **verify** on every PR: install (frozen lockfile) → oxfmt check → oxlint → typecheck → vitest → build (affected only, via Turbo + remote cache).
2. **preview**: landing + console preview Workers per PR, with a comment carrying the URLs; EAS Update to a `preview` channel for mobile.
3. **release** on `main`: changesets version → deploy landing + console to production → EAS Build production (manual approval) → EAS Submit.
4. **Secrets:** CI reads the Cloudflare API token, `EXPO_TOKEN` and the Sanity deploy token from the vault via OIDC. They are never stored as plain CI variables, and a human sets each value.
5. **Guards:**
   - `pnpm audit`. On 2026-09-29 the owner approved `overrides` in `pnpm-workspace.yaml`, which took it from 25 findings (1 critical, 7 high) to 7 moderate. The two accepted findings:
     - `decode-uri-component`: `query-string` 7 needs the CommonJS 0.2 line, and no patched CommonJS release exists.
     - `vitest` 3: dev-only; the fix is in 4.1.11, a major upgrade still to do;
   - a licence check;
   - a bundle-size budget for the console;
   - Lighthouse / Core Web Vitals on the landing;
   - an `expo-doctor` check on mobile.

**Status (2026-09-28, agent-tooling):** written as GitHub Actions in `.github/workflows/` (`verify.yml`, `preview.yml`, `release.yml`) with a GitLab port guide in `ci/README.md`. Secrets by name only, fetched from Infisical `/ci` via OIDC (`.github/actions/vault-secrets`); every deploy step skips while its secret is absent. Landing: `@opennextjs/cloudflare` + `apps/web/wrangler.jsonc` (no ISR cache yet). Mobile: `eas.json` profiles development / preview / production with matching channels. Guards live: `pnpm audit`, console bundle budget (`pnpm budget:console`, gzip 1372.6 KiB total / 400.7 KiB largest chunk, budget +10%), `expo-doctor` (1 finding: duplicate `react` 19.2.3 vs 19.3.0). Licence check and Lighthouse not yet.

---

## 7. Master checklist (merged with everything pending)

### 🔒 Needs you

- [ ] **First git commit** (the repo has none) + choose a remote (GitHub/GitLab)
- [ ] Revoke the two Sanity tokens printed at project creation; create a read token + revalidate secret and set them on the landing deployment
- [ ] `npx sanity deploy` (Studio) — Sanity v6 upgrade done 2026-09-28; run the translation-metadata migration first
- [ ] Cloudflare account + go-ahead for the first deploys; the `academorix.app` domain
- [ ] Apple Developer + Google Play accounts; the Expo (EAS) account
- [ ] Footbar developer app (scope `read_from_trackers`); store the client secret in the vault; register the academy fleet; choose the tier (Starter)
- [ ] Stripe account (Connect), with country support for UAE/KSA confirmed; the Saudi entity's VAT number for ZATCA
- [ ] Resend domain; PostHog + GA4 projects
- [ ] Confirm: pricing numbers, the landing default theme (dark), present-tense safety copy, Western vs Arabic digits, gymnastics/athletics roadmap pages
- [ ] Confirm: owner/admin may enter assessments (currently allowed)
- [ ] Legal texts, DPA, sub-processor list; child-data DPIA

### Platform

- [x] Repo tooling: oxlint + oxfmt + lefthook + changesets; `verify` = fmt + lint + typecheck + test + build (`verify:fast` = typecheck + test). Re-measured 2026-10-15: `pnpm format:check` clean, `pnpm lint` 0 errors (~800 warnings, mostly react hook-dependency and no-shadow rules)
- [~] CI pipeline (§6) + Turbo remote cache — GitHub Actions written (`verify` / `preview` / `release`, `ci/README.md` for GitLab); waits on 🔒 host choice + vault OIDC wiring
- [ ] `packages/figentra/identity`, `packages/figentra/iam`, `packages/figentra/audit` (§2)
  - [x] `packages/figentra/iam` — catalog, roles, scoped grants, `check`/`explain`, Refine + React adapters, console parity, Users & access page (agent-iam, 2026-09-28)
  - [x] `packages/figentra/identity` — core contract + policy, Better Auth adapter (web cookie / Expo bearer), fixture adapter, `BiometricGate` (no-op), server sketch; console sign-in + mobile session wired (fixture mode), 29 tests (agent-identity, 2026-09-28)
  - [x] `packages/figentra/audit` — typed action catalog (`defineAuditActions`), `AuditEvent`, field classification + redaction (reveal via `audit.reveal_pii` / `audit.reveal_special`), before/after diffs, SHA-256 hash chain + `verifyChain`, cursor query model, retention classes, access-log projection onto safety's `AccessLogEntry`; 23 tests. Fixture `recordAudit()` on athletes / billing / structure / safety / settings writes; console `/settings/audit` + `<HistoryTab>` on athlete, order, invoice, season, branch (agent-audit, 2026-09-28)
- [x] `packages/figentra/i18n` (agent-i18n)
- [ ] `packages/figentra/forms`, `packages/figentra/analytics`, `packages/api-react` split, `packages/config`
- [ ] Backend (Stage 4): identity, iam, audit, tenancy, academy (all modules), payments ledger, notifications (Resend/push), footbar integration (OAuth callback, encrypted token store, webhook), calendar sync, files/object storage. Two-layer tenant isolation (app + RLS FORCE) with isolation tests.
- [ ] HTTP API client + swap the fixture adapter on mobile and console
- [ ] Feature flags + plan entitlements per tenant
- [ ] Observability (tracing, error reporting)

### Mobile

- [x] Goals: athlete tab, family child goals + cheers, coach approvals + team list; large-title alignment fix (2026-09-29 — TASKS.md "Goals")

- [x] One native rebuild with all native modules (§3) — agent-native 2026-09-28
- [ ] Real auth + Face ID; push; Stripe; QR pickup; photo upload; calendar; card image share; Skia boards
- [ ] Arabic/RTL; offline attendance queue; PostHog; forms package
- [ ] Device QA (every persona, light mode, accessibility); E2E smoke
- [ ] EAS profiles, store listings, privacy labels, account deletion, OTA channels

### Console

- [x] Integration fixes (§4), `ScopePicker` everywhere, archive API
- [ ] Real auth / IAM / audit providers; History tabs ✅ on fixtures (agent-audit)
- [x] Chunk split — [ ] performance budget
- [x] Page layouts (`PageShell` document / list / canvas + Focus), Schedule canvas + Map view, list ↔ map on Structure, floating drawers (8px inset + radius), nav status sync + dev duplicate-id check (agent-console-ux, 2026-09-28)
- [x] Page audit crawler over all 146 routes (owner + front desk, 375–1440): 0 blank / 0 crashes / 0 console errors / no horizontal scroll; Families & guardians page; notifications drawer; every picker a ComboBox (`pickers/`, `check:pickers`); ViewSegment vs PageTabs; phone header (agent-console-audit, 2026-09-29 — TASKS.md "Console conventions", "Console page audit")
- [x] Former planned scaffolds built on fixtures: Regions, Rosters, Trials, Private sessions, Registers, Memberships (2026-09-29 — TASKS.md "Console pages"); coach access decided in iam `console-areas`; their backend endpoints are listed there — [ ] API `adminHouseholds`
- [x] Academorix Assistant (✨ header button + ⌘J; right drawer / bottom sheet; suggested prompts from route + record; "What I can do"; Coming soon + Notify me; prompts recorded via `assistantInterest`, never answered; context registry drops safeguarding / medical, tested) — AI pages and sidebar items removed, `/ai/*` redirects open the panel (2026-09-29)
- [x] Coach console role: `coach` is a console role limited to their teams (iam `console-areas.ts` + `console.workspace`), coach dashboard, attendance register drawer, `/me`, no-access notes on gated routes, "Raise a concern"; demo coach **daniel@elite.academy**; page audit as the coach: 0 blank / 0 errors (2026-09-29)
- [ ] Full click-through QA (DSL) at desktop + 375px; the real backend's coach scoping (`services/*` still to honour team-scoped console roles)
- [x] Goals: athlete drawer tab, `/development/goals` overview, goal-limit setting (2026-09-29 — TASKS.md "Goals")
- [ ] Arabic/RTL; PostHog; Tauri desktop; deploy + wildcard subdomains

### Landing + Studio

- [x] `/ar` routes; form endpoints (agent-landing, 2026-09-28)
- [ ] GA4/consent; revalidate webhook; draft mode
- [x] `/features` + `/demo` onto the page builder; delete unused components (agent-landing, 2026-09-28)
- [ ] rename to `apps/landing`
- [ ] Studio deploy; marketing roles; academy public-site model + console "Website" section
- [x] `/ai` → "The Academorix Engine" (one page, scroll-driven engine, EN/AR); AI menu → one link; System status → status.academorix.com; resource library (6 document types, hub lists, article pages, sitemap) with EN + AR seed content; landing link-check e2e (agent-landing-engine, 2026-09-29) — 🔒 imports in the studio README

### Modules still open (detail in PENDING-TASKS.md)

- [x] M9 Front desk on fixtures (reception board, visitors + day passes, approvals inbox, mobile quick check-in) — 2026-09-28. Open: wristbands, request APIs for playing-up / discounts / leave in their modules
- [x] Desk payments in commerce (`recordDeskPayment`, cash / card terminal → `cash_desk` / `terminal_clearing` vs receivable, `payments.record_desk`, audited; "Take payment" on the order drawer) — agent-finance-ops, 2026-09-28
- [x] Finance ops on fixtures (expenses with VAT reclaim, cost centres, four-eyes + threshold approval, reimbursements, recurring; payroll from delivered sessions + commission, adjustments, four-eyes approval, bank CSV + UAE WPS SIF export; ledger P&L per branch with HeroUI Pro charts) — agent-finance-ops, 2026-09-28. Open: real file upload for receipts (platform/files), WPS employer settings UI, payroll for non-`Staff` employees via M8 staff records, refund-at-desk for cash sales, budgets
- [x] M4 Enrollment & CRM on fixtures (leads kanban with trials, activities, follow-ups, consent-aware messaging and source attribution; registrations from the family app + public link with review → accept via `createAthlete` / waitlist / decline; per-team waitlists with auto-offers; offers with a deadline countdown and the first invoice as the payment link; mobile request / waitlist position / accept-decline) — agent-enrollment-crm, 2026-09-28. Open: the public registration web page (landing), the staff "Registration" stepped create flow, offer / registration notifications and emails, Teams → Trials sessions (M3), the backend sweep as a scheduled job
- [x] M11 Facilities & bookings on fixtures (hours, pricing, blackouts, maintenance, sub-divisions; holds + hires → commerce order; conflict engine both ways; utilisation; console `/facilities` + `/schedule/bookings`; mobile court / lane booking) — agent-facilities-globalid, 2026-09-28. Open: Encore sub-domain, paid-hire refunds, external hirer accounts, recurring hires
- [x] Global ID links (Academorix ID) on fixtures (`{ found }`-only lookup, rate limit + log, family consent of a field subset, revoke, audit; console `/people/links`, mobile approval sheet) — agent-facilities-globalid, 2026-09-28. 🔒 Real version needs a platform person registry + a data-residency decision
- [x] Attendance analytics + Reports & exports on fixtures (explainable drop-out risk, athlete drill-down; revenue, arrears ageing, retention/churn, coach utilisation, occupancy, enrollment funnel; CSV + print; saved + scheduled reports with the `report-digest` email; owner KPI row on the Overview; mobile snapshot cards for `reports.view`) — agent-reports, 2026-09-28. Open: email sending (Resend), Encore reporting sub-domain + scheduler, cross-region FX roll-up
- [x] Messaging (M10), Documents & e-signature, Medical & clearances (M11) on fixtures (guardian-copy rule, broadcasts, receipts, report → concern, DSL oversight; verification queue with verify / reject, expiry reminders, waivers with typed + drawn signature and a SHA-256 fingerprint; medical profile, pre-participation → eligibility, injuries / return-to-play → Coach Studio availability, restricted medical-staff keys, every read audited; console `/messages`, `/documents`, `/health/medical`; mobile inbox / thread / compose, Documents & forms, signing, medical profile, team medical status) — agent-care, 2026-09-29. Open: object storage for file slots (local object URLs today), Encore `messaging` / `documents` / `medical` services (medical = own database), realtime thread streaming, signed-PDF rendering
- [ ] M3–M11 remainders (rosters, trials, training, matches, private sessions)
- [ ] AI: `ai` service, evaluation set, safety review; mobile "coming soon" cards
- [x] Reports: revenue, arrears ageing, retention, utilisation (see above; agent-reports)

---

## 8. Production readiness: what remains after the current waves (2026-09-28)

What we have today: the business rules (domain) are built and tested, and every screen runs on the **fixture** adapter. "Production, 100% end to end" means each flow runs against a real backend, real providers, real devices, and with compliance in place.

### A. Backend: port every module off fixtures (largest block)

- [ ] Foundation (running): tenancy, identity (Better Auth), iam, audit, `packages/figentra/db` (MikroORM, RLS, withTenant / withScope), isolation tests.
- [ ] Module services, persisting the domain rules:
  - ✅ athletes / guardians / documents / transfers — `services/academy/people` (agent-be-people, 2026-09-29): athletes, guardian links + consents + preferences, document records (verify / reject), enrollments, transfers (approval state machine), eligibility, CSV import (dry run), atomic create → `athlete-registered` for commerce, family reads; fixture tests ported;
  - structure / seasons / windows;
  - scheduling + attendance;
  - ✅ safety / safeguarding / medical — `services/care/safety` + `services/care/medical` (agent-be-care, 2026-09-29): pickup authorisations + one-time codes (HMAC only, single use, expiry; unknown ⇒ blocked + `safety-alert`), session timeline, consent center with history, access log (medical reads via `medical-accessed`), safeguarding cases in their own table behind a RESTRICTIVE RLS policy (DSL rota only; owner / admin tested out), credentials + expiry cron + assignment blocking, ratio rules (pushed to scheduling; internal `ratioCheck` / `staffClearance`), graduated autonomy, incidents + RTP, emergency broadcast + roll-call; the care read model (`careContext` / `relations`). `medical` has its own database: card, profile, clinical notes (restrictive RLS), clearances / injuries, on-duty coach window, every read audited, `medical-status-changed`. Open: people should call `safety.syncStaff` / `syncDslRota` (no staff / DSL events yet); eligibility + Studio to read `medical-status-changed`;
  - notifications delivery;
  - commerce ledger / orders / refunds / wallet / disputes;
  - studio;
  - ✅ wearables (Footbar) — `services/coaching/wearables` (agent-be-integrations, 2026-09-29): OAuth (PKCE, state hashed + verifier sealed server-side, 10 min), https callback with server-side code exchange → `academorix://integrations/footbar/connected`, tokens AES-256-GCM at rest (key id recorded for rotation), single-flight refresh (advisory lock) with `invalid_grant` → `needs_reconnect` + `wearable-connection-changed`, unsigned webhook (path token, dedupe, re-fetch worker), session matching + team / event load, `wearable-session-imported` for development suggestions, EPTS quote → confirmation → job (aggregates only, 503 / Retry-After via queue redelivery) → `wearable-cost-incurred` for be-money, weekly request meter, disconnect purge; 23 tests on recorded fixtures;
  - ✅ calendar sync — `services/academy/calendar-sync` (agent-be-integrations, 2026-09-29): Google + Microsoft OAuth per staff user (tokens sealed), incremental sync (Google syncToken / Graph deltaLink, 410 → full resync) reading times only, push channels / Graph subscriptions + hourly renewal cron, busy blocks → `scheduling.replaceBusyBlocks`, sessions written into coaches' calendars from `session-changed`; 17 tests on recorded payloads. Open: the staff owner must feed `syncStaffLinks` (user ↔ staff);
  - ✅ enrollment / CRM / waitlist — `services/academy/people/crm` (agent-be-people, 2026-09-29): leads + trials, registrations (family app + public link), waitlists, offers with expiry; open: team / trial-session read models are synced by internal endpoints until structure / scheduling publish events;
  - front desk / approvals;
  - finance ops (expenses, payroll);
  - ✅ development / competition — `services/coaching/development` + `services/academy/competition` (agent-be-growth, 2026-09-29): player card (current values + assessment history per season; `playercard.assess`), performance tests (bulk atomic, norms, PBs), the card-suggestion queue (PB / gala / wearable; coach approval pre-fills, the saved assessment applies), pathways (promotion → people transfer), restricted scouting, awards + certificates (minors consent rule); competitions, generated fixtures, sport-rule results, standings on read, gala times → PBs; `fixture-changed` → scheduling match events (scheduling subscription + `linkFixtureEvent` pending, agent-be-ops). 44 `encore test`s.
  - facilities / bookings;
  - ✅ messaging — `services/comms/messaging` (agent-be-care, 2026-09-29): guardian auto-copy, no family ↔ family, no staff delete (DB trigger), broadcasts + private replies, read receipts, oversight (DSL, logged), report → safety concern, retention cron (7y / 2y). Open: realtime streaming; clients send `fileIds` (files service) instead of local file drafts;
  - ✅ documents / e-signature + files — `services/care/documents` + `services/platform/files` (agent-be-care, 2026-09-29): review queue (read model of `people.document-changed`), reject through people, file slots, expiry reminder cron, versioned templates, immutable signatures (hash-bound); files: private `care-files` bucket, signed upload / download URLs, type / size limits, virus-scan hook (placeholder: marks clean). Open: a real scanning provider; rendered signed PDFs;
  - ✅ reports — `services/insights/reports` (agent-be-growth, 2026-09-29): read models from the owners' events (registers, sessions, invoices / collections, enrolments; leads + staff via sync), every `ReportsApi` endpoint, finance-restricted revenue / arrears, branch-scoped for branch managers, CSV export (audited), saved + scheduled reports (recipients re-checked in iam). 20 `encore test`s.
- [~] **Global ID person registry**: `services/platform/person-registry` built (agent-be-integrations, 2026-09-29) — own database, no tenant RLS, ID + DOB hash + home pointer only; `{found}` lookups rate-limited (cache, 10/h) and logged with the last 4; link requests with the field allowlist, family-only decisions, revoke, 14-day expiry cron; every step audited; 10 tests. **Switched off** (`PERSON_REGISTRY_ENABLED` defaults to false) until the data-residency decision 🔒.
- [ ] Scheduled jobs:
  - dunning;
  - ✅ waitlist offer expiry + auto-offers — cron `people-enrollment-sweep` (5m, due tenants only);
  - ✅ document / credential expiry reminders — crons `documents-expiry-reminders` (06:00) and `safety-credential-expiry` (04:00, also blocks assignment);
  - ✅ transfer auto-complete — same `people-enrollment-sweep`;
  - digests;
  - retention purges — ✅ messages (`messaging-retention`, 03:30); others open;
  - ✅ Footbar token refresh — on demand, single-flight (advisory lock), not a cron;
  - ✅ calendar channel renewal — cron `calendar-sync-renew-channels` (1h);
  - ✅ report emails — cron `reports-digests` (15m) → `report-digest-requested` per recipient (delivery waits on notifications + Resend);
  - payroll periods;
  - ✅ Global ID link expiry — cron `person-registry-link-expiry` (daily 03:15 UTC; runs only when the registry is enabled).
- [~] Events between services (pub/sub) — **wired end to end (agent-wiring, 2026-09-29)**: iam ← `guardian-linked` (guardian role, own-children); commerce → `invoice-issued-for-registration` → people (offer / registration pay link); commerce ↔ facilities bookings (tested); walk-in payer; finance ← `wearable-cost-incurred` (Footbar vendor + payable on the ledger); notifications ← wearables / awards / report digests (+ `documents` defaults); tenancy owns structure (`team-` / `season-` / `age-rule-` / `window-` / `staff-changed`) → people, scheduling, development, competition, reports, safety, calendar-sync; scheduling ← `fixture-changed` (match events + `linkFixtureEvent`), `enrollment-changed` (rosters with jersey / position / eligibility for studio) → `roster-changed` → safety (desk pickup); `trial-session-changed` → people; `attendance-submitted` marks + `session-changed` venue / home-away → reports; people `athlete-updated` → development, `lead-changed` → reports, ← `card-updated`, `medical-status-changed`; iam `grant-changed` → safety DSL rota. Identity `GET /identity/me`, tenancy `PATCH /account` + `/settings/:key`. Public registration rate-limited. `POST /dev/seed` loads the demo world (staff, seasons, plans, teams, 40+ athletes with guardians + memberships → invoices, upcoming sessions) through the services. Open: idempotency store / search / in-region storage as before. (`me()` is over http since 2026-09-29 — see B.)
- [ ] Data import tooling: CSV / spreadsheet migration of an academy's existing athletes, families, balances.

### B. Apps on the real backend

- [~] HTTP client + auth headers + scope hint — **built (2026-09-29, agent-be-client):** generated Encore client + `@academorix/api/http` (`createHttpClient`, per-method http | fixture map, Idempotency-Key, `X-Scope-Path`, 429/503 retry, 401 refresh, `ApiError` mapping, cursor helpers), console cookie session and mobile bearer→JWT behind `VITE_API_MODE` / `EXPO_PUBLIC_API_MODE` (default fixture). Fixtures removed from production builds — not yet (kept as the fallback while coverage grows).
- [~] **Most-used flows on the real backend (2026-09-29, agent-be-http):** `me()` = `GET /identity/me` (a fresh session enters its first academy), switch tenant, settings, account rename; athletes (list / page / console detail / mobile profile + attendance / timeline / create), households (`GET /people/households`, new), transfers, eligibility, plans, CRM reads; sessions (list, detail + register, board, RSVP, cancel, create, move) and the coach's day; registers (read, save / submit). `people`, `scheduling`, `attendance` switched on by default next to tenancy / identity / audit. Coverage **89 http · 36 ready · 309 fixture of 434** (was 17 · 81 · 315 of 413; table in TASKS.md). Backend coach scoping: a coach sees only the athletes, households, sessions, board and registers of teams they hold a coach / head_coach grant on (isolation tests in people / scheduling / attendance); head coaches get the coach console (`identity/me.ts`); the dev seed no longer grants coaches tenant-wide. Contract tests (`packages/academorix/api/src/http/contract.test.ts`) run every scenario on the fixture and on the http adapter (replaying recorded backend answers) and fail on shape drift. `smoke:http` runs green against `encore run` (own `smoke-http` namespace, passwordless via the local-only `POST /dev/sign-in`). Open: `family` (needs commerce memberships with plans), `myTeams` / `team` (a team read with the full `Team`), the Families page switching to `useAdminHouseholds` (component), app sign-in without a demo password (magic link in http mode).
- [ ] Real loading / error / empty / retry states, pagination, optimistic updates, and the conflict-resolution UI under real latency.
- [ ] Mobile offline attendance / RSVP queue.
- [ ] Remaining UI modules still on fixtures-only plans:
  - rosters / trials / training / matches polish;
  - messaging;
  - documents;
  - medical (M11);
  - reports;
  - full i18n of every screen (mobile + console);
  - AI "coming soon" cards (mobile ✅ 2026-09-29; console ✅ 2026-09-29 — the ✨ Academorix Assistant panel, no AI pages);
  - Tauri desktop.

### C. Live integrations (each needs an account / key 🔒)

- [ ] **Stripe Connect:**
  - onboarding per academy;
  - payments, Apple / Google Pay;
  - webhooks, payouts, disputes, refunds;
  - UAE / KSA support confirmed.
- [ ] **E-invoicing:** ZATCA Phase 2 (CSID onboarding, signing, clearance / reporting); UAE e-invoicing when mandated.
- [ ] **Messaging channels:**
  - Resend (domain verified);
  - push (APNs key + FCM);
  - SMS / WhatsApp provider.
- [ ] **Calendar OAuth:** Google + Microsoft apps (Google verification for calendar scopes). Backend ready (`services/academy/calendar-sync`); needs `GoogleCalendarClientSecret`, `MicrosoftCalendarClientSecret`, `CalendarTokenEncryptionKey`, the client ids and `CALENDAR_PUBLIC_BASE_URL` 🔒.
- [ ] **Footbar:** Starter tier, fleet registration, webhook. Backend ready (`services/coaching/wearables`); needs `FootbarClientSecret`, `FootbarTokenEncryptionKey`, `FootbarWebhookPathToken`, `FOOTBAR_CLIENT_ID` / `FOOTBAR_REDIRECT_URI` (https, registered exactly) 🔒, and the first real EPTS response pinned as a fixture.
- [ ] **Sanity:** webhook + tokens.
- [ ] **Analytics:** PostHog, GA4, Search Console.
- [ ] **Maps:** tiles work keyless today (CARTO Positron / Dark Matter via `components/dashboard/map/venue-map.tsx` `MAP_STYLES`); decide on a keyed or self-hosted provider + terms for production.

### D. Platform business: Academorix billing its academies (not built yet)

- [ ] Academy subscription plans, trials, entitlements / feature flags per plan, seat / athlete limits, our invoices to academies, dunning, upgrade / downgrade.
- [ ] Self-serve academy onboarding: sign-up → tenant provisioning → structure wizard → import → go-live checklist.
- [ ] Operator console for our staff: tenant list, support impersonation (audited, consented), usage, incidents.

### E. Security, privacy, compliance 🔒

- [ ] Threat model + external penetration test.
- [ ] **Child-data compliance:**
  - DPIA;
  - UAE / KSA PDPL review;
  - consent records;
  - DPA + sub-processor list;
  - privacy policy, terms, cookie policy (lawyer).
- [ ] Data residency confirmed (region); encryption at rest; key management; backups + point-in-time restore + a tested restore.
- [ ] **Account security:** staff 2FA enforcement, SSO for groups, session policies, WAF / rate limiting, secrets in the vault.
- [ ] **Data lifecycle:** retention and deletion jobs, data export per person (DSAR), account deletion (App Store rule).

### F. Quality

- [~] **E2E on fixtures (2B-10, agent-qa, 2026-09-29):** Playwright at `tests/e2e` (`@academorix/e2e`, `pnpm e2e`) — 82 tests green: console sign-in (+ coach/parent refusal), register athlete, transfer request → approve → complete, bulk archive, schedule create + drag with conflict preview + map, refund request → approve, wallet adjustment, announcement, settings unsaved-changes bar, DSL queue vs front-desk restricted, Users & access grant + explain, audit log, front-desk check-in, drawers stack / dirty guard, 375px smoke (10 pages), axe (report only); landing mega menu (keyboard), `/ar` RTL, pricing estimator, demo + waitlist forms (mocked), robots / sitemap / JSON-LD. CI job `e2e` in `verify.yml`. Maestro smoke flows in `apps/mobile/.maestro` (family / coach / athlete) — written, not yet green (dev client needs the native rebuild). Known gap pinned as an expected failure: access grants are not audited.
- [ ] E2E suites against the real backend for every critical flow:
  - register → pay;
  - RSVP → attendance;
  - pickup;
  - refund;
  - transfer;
  - payroll;
  - booking;
  - announcement.
- [ ] Load / performance tests (console bundle budget, API p95), accessibility audit (WCAG 2.2 AA), RTL QA, device matrix.
- [x] Arabic translation accepted by the owner (2026-09-28; a native pass is optional later)
- [ ] Copy review; confirmed pricing.

### G. Release and operations

- [ ] Environments: dev / staging / prod; CI/CD live on the chosen git host; preview deploys.
- [ ] Error tracking, tracing, logs, uptime, alerting, on-call, status page, SLOs, incident runbooks.
- [ ] **Mobile release:**
  - native rebuild with all modules;
  - App Store / Play listings;
  - privacy labels (children's data);
  - review, which may need extra care for minors;
  - EAS Update channels.
- [ ] **Domains:** `academorix.app` DNS, wildcard, landing + console + studio deploys.
- [ ] Support: help centre content, in-app support, a demo academy for sales.
