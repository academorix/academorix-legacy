# Pending tasks

Compiled 2026-10-03 from every file that used to live under `docs/` (including the deleted `docs/archive/`), each item re-checked against the repo. Done, obsolete or contradicted items were dropped. Decisions this list assumes: API coverage is 470 of 482 methods on http; fixtures are being deleted; the Free plan is replaced by a 15-day Pro trial (Starter AED 249 / Pro 449 / Business 799 / Enterprise from 2,500); staging on Encore Cloud has never deployed; the landing moves to Sanity as its only content source.

Format: **what** — why it is still open (evidence) — source doc. Docs that still exist: `docs/LAUNCH-PLAN.md` (LP), `docs/STATUS.md` (ST, master checklist §7/§8, stale in places), `docs/TASKS.md` (TK, agent mission log), `docs/staging.md`, `docs/AI.md`, `docs/ANALYTICS.md`, `docs/MOBILE-UI-AUDIT.md`. Items already owned by LP are referenced, not repeated in full.

## Backend

1. Person registry (8 methods: lookup, my IDs, link request / decide / revoke / withdraw, overview, shared record) stays `off` — `PERSON_REGISTRY_ENABLED` defaults to false until the data-residency decision (N2); `pnpm --filter @academorix/api run coverage` lists them as `off` — ST §7, §8.
2. Four contract methods have no http route (`demoAccounts`, `setToken`, `signIn`, `signOut`) — client-only by design; confirm they are removed with the fixture adapter — coverage output; SEED agent.
3. Stripe Connect beyond the skeleton: per-academy onboarding, payouts page, disputes, refunds in live mode, Apple/Google Pay in the PaymentSheet, destination charges with `application_fee_amount` — `services/money/commerce/api-connect.ts` and `webhook.ts` exist, but live keys, webhook endpoints and Connect approval are open — LP §4 A5, §9; ST §8C.
4. ~~PaymentSheet needs a SetupIntent endpoint for native saved cards~~ — done: `POST /commerce/card-setup` (`services/money/commerce/api-billing.ts`, Stripe SetupIntent, test mode until live keys).
5. ZATCA Phase 2 (CSID onboarding, signing, clearance/reporting) and UAE e-invoicing — only the profile/preview endpoints exist (`updateZatcaProfile`, `zatcaPreview`); Saudi VAT number needed — ST §8C.
6. ~~SMS and WhatsApp delivery channels~~ — built: Unifonic / Twilio SMS and WhatsApp providers in `services/platform/notifications/providers/`, `sms-api.ts`, `whatsapp-send.ts`. Still open: provider credentials and live go-live (owner).
7. Calendar OAuth (Google, Microsoft) go-live: backend done, needs client ids/secrets, `CalendarTokenEncryptionKey`, `CALENDAR_PUBLIC_BASE_URL`, Google scope verification; new migration `services/academy/calendar-sync/migrations/3_calendar_oauth_return_to.up.sql` is uncommitted — ST §8C.
8. Footbar go-live: backend done (`services/coaching/wearables`); needs the real tier, fleet registration, client id / redirect URI, and the first real EPTS response pinned as a fixture — ST §8C.
9. Data lifecycle: no account deletion, no per-person data export (DSAR) and no tenant erasure endpoint (nothing named deleteAccount/export in `services/`); retention jobs exist only per service (commerce, development, safety) — ST §8E; old M10/M11 reports (deleted).
10. Document and photo upload hardening: virus-scan hook decision for `services/platform/files` (only a mention in `api.ts`) — LP §3 (BE-2 hardening).
11. Feature flags — **built (spec 042, `services/platform/config`)**: global / tenant / user overrides over the coded catalogue (`FLAG_CATALOGUE`), plan entitlements in the Member Config, `GET /config/bootstrap` + `GET /me/config`. Still open: the operator surface that calls `/internal/config/*` (needs `AuthData.operator`, spec 046 / #13), and the move of the transitional override tables into 049 settings-framework — ST §7 Platform.
12. Academy subscription billing: dunning, upgrade/downgrade proration, seat/athlete limits, our invoices to academies on the new Pro-trial plans (Starter 249 / Pro 449 / Business 799 / Enterprise 2,500+) — ST §8D; PRICING agent.
13. Operator console for Academorix staff (tenant list, audited impersonation, usage) — no `apps/operator` in `apps/` — ST §8D.
14. Organizations and academies, Stripe-style (`account_members`, `/me/organizations`, org home roll-up, plan per organization decision) — not built — LP §8.
15. Apple Wallet and Google Wallet passes service (8 pass types, membership card first) — no passkit code anywhere — LP §8.
16. Encore `audit` hash-chain anchor: chain head anchoring still to confirm (service exists, `verifyAuditChain` on http) — old TASKLIST.md (deleted) line 669.
17. Rate limits: every `expose: true` + `auth: false` endpoint is inventoried and limited (shared `services/lib/rate-limit.ts` on the Encore cache; webhooks / OAuth callbacks are signature- or state-verified, `/dev/*` is a 404 outside development; Better Auth `/auth/*` now counts in the cache per client address). Open: the landing forms (`apps/web/app/api/forms/*`) send email themselves and still use a per-isolate in-memory limit — add a Workers `ratelimits` binding (none in `wrangler.jsonc` yet); and `X-Forwarded-For`'s first hop is client-supplied, so confirm what the production edge (Cloudflare / Encore gateway) puts there — LP §3 (BE-2).
18. Backups/PITR configuration and one tested restore — no config or doc in repo; Encore Cloud database settings to check — LP §5; ST §8E.
19. Run the repo-wide `pnpm lint` / `pnpm verify` and clear the open lint errors (ST says 34, older reports say 25–70) — numbers stale, re-measure — ST §7 Platform; old LINT_ISSUES.md (deleted).
20. ~~Stray report files outside `docs/` (`services/ENTITY_FIX_*.md`, `services/TEST_COVERAGE_REPORT.md`, `apps/mobile/FINAL_REPORT.md`, `apps/mobile/COMPLETION_STATUS.md`)~~ — done 2026-10-13: deleted with the other stray agent reports and the unused `services/**/test-e2e.sh` scripts.

## Console

21. Delete fixture mode from the console (`apps/console/src/lib/fixtures.ts` already removed in the working tree) and prove the production bundle makes no fixture calls — LP §5; SEED agent.
22. Settings rebuild: hide or wire the fake controls (API keys, security toggles, ID formats, Stripe drawer) — LP §2 FE-1, §8.
23. Organization and academy switcher plus org members and roll-up — see Backend item 14 — LP §8.
24. Loading/error/retry/empty states, pagination and optimistic updates under real latency on every page — ST §8B.
25. Replace hand-drawn charts with HeroUI Pro charts — old TASKLIST.md (deleted) 748; confirm against `apps/console/src/components/dashboard`.
26. Console bundle performance budget, WCAG 2.2 AA audit, RTL QA, device matrix — `ci/scripts/console-bundle-budget.mjs` and `console-a11y.yml` exist; full audit not recorded — ST §8F.
27. Real auth providers for staff 2FA enforcement, SSO for groups, session policies — only Better Auth sessions today; no passkey/2FA code in `services/platform/identity` — ST §8E.
28. Tauri desktop shell: `apps/console/src-tauri` exists; signed installers and auto-update not done — ST §8B.
29. `adminHouseholds` API and Families page on real data — TK "Console pages" — verify now on http (coverage shows 97.5%).
30. Arabic console translation for all screens (pilot screens first) — LP §8, §3 COPY-1.

## Mobile

31. Mobile UI streams B (timelines, table, agenda) and D (buttons, forms) from the audit; streams A and C status to confirm — LP §8; `docs/MOBILE-UI-AUDIT.md`.
32. Delete the mobile fixtures (`apps/mobile/lib/fixtures.ts`) and run http mode everywhere — SEED agent; LP §2 FE-1.
33. Push notifications end to end: APNs key + FCM, device registration, permission primers (`expo-notifications` configured, `apps/mobile/lib/push.ts`; no keys) — LP §4; ST §7 Mobile.
34. Offline attendance/RSVP queue: `apps/mobile/lib/offline.ts` exists; conflict-resolution UI and tests against real latency still open — ST §8B.
35. Biometric unlock: `apps/mobile/lib/biometrics.tsx` exists; re-auth for payments not confirmed — ST §7 Mobile.
36. Maestro flows (`apps/mobile/.maestro`) need running against staging and the dev client rebuild — LP §3 QA-1; old PHASE2.md (deleted).
37. App Store / Play listings, privacy labels for children's data, account deletion (App Store rule), EAS Update channels — ST §8G; EAS projectId and updates are already configured in `app.json`.
38. Player card share as image (needs view-shot), card history beyond API seasons — old TASKLIST.md (deleted) 261.
39. PostHog React Native native SDK + native consent sheet — old TASKLIST.md (deleted) 673.
40. Arabic/RTL pass on mobile — ST §8B.

## Landing / Sanity

41. Make Sanity the only content source: remove the build-time local snapshot (`apps/web/lib/marketing/content/local.ts`, `ar/*`, `docs/*`) and the fallback in `content/index.ts` — owner decision 2026-10; code still falls back to local content.
42. Run the pending Sanity import (landing polish + legal) and migrate to the Arabic documents — LP §4 A9; old PHASE2.md (deleted).
43. Revoke the two old Sanity tokens printed at project creation; create a read token and revalidate secret, set on the Worker (`tools/scripts/secrets/sync-to-worker.sh`) — LP §4 A9; ST §7.
44. Deploy Sanity Studio (`npx sanity deploy`) after the translation-metadata migration — ST §7.
45. ~~Landing pricing and plan content must match the new trial and prices; remove Free-plan copy~~ — done 2026-10-04 (`fix/landing-pricing-trial`): no Free plan or pricing TODO left in `apps/web`; plan names, prices, limits and trial length come from `@academorix/domain`; "VAT is not currently charged" wherever prices show. Owner re-imports `page-pricing` into Sanity (EN + AR) — PRICING agent.
46. Arabic: OG images, body copy and form labels — old PHASE2.md (deleted) §Arabic gaps.
47. SEO: dynamic OG images, sitemap/robots verification, JSON-LD (`sitemap.ts`, `robots.ts` exist) and Search Console verification (human) — old TASKLIST.md (deleted) 674.
48. GA4 and PostHog projects/keys with the consent banner — ST §8C.
49. Public registration form on the landing (`submitPublicRegistration`) and the hirer booking page — old TASKLIST.md (deleted) 803, 882.
50. Rename `apps/web` to `apps/landing`: still `apps/web` — decide or drop — old TASKLIST.md (deleted) 665.

## Infra and deploy

51. First Encore Cloud staging deploy: link app, choose AWS me-central-1, sync secrets, deploy (never done) — LP §4 A2; `docs/staging.md`.
52. First Cloudflare deploys: `academorix.com` zone, API token, console and landing Workers, DNS (`app.`, `api.`, `status.`) — LP §4 A3; `wrangler.jsonc` says "not deployed yet".
53. Host naming settled 2026-10-03 (see `docs/staging.md` Domains). Open: `.app` workspace hosts (`<slug>.academorix.app`, `cal.`, `releases.`) vs `.com` — ST §8G.
54. ~~`apps/mobile/eas.json` has `preview` and `production` profiles only~~ — done: it now has `development`, `preview`, `staging` and `production` build profiles (`staging` extends `production`); keep consistent with `docs/staging.md`.
55. CI: GitHub Actions written (`.github/workflows`), remote is `github.com/figentra/academorix`; Infisical OIDC identity, GitHub environments `production`/`mobile-production`, Turbo remote cache still to wire — `ci/README.md` "One-time setup". `ci/README.md` still says the host is undecided.
56. ~~`tools/scripts/secrets/doctor.mjs` reads the deleted `SECRETS-NEEDED.txt` and crashes; `tools/scripts/verify-deployment.sh` and `validate-production-env.sh` still check for deleted docs~~ — done 2026-10-13: the doctor now lists the `secret("…")` names declared in `services/` (names only); the two unused scripts are deleted.
57. Monitoring: Encore tracing, Better Stack uptime and status page (`status.academorix.com`), alerts, on-call, SLOs, incident runbook and a real rollback runbook (the old ones used non-existent Encore commands and were deleted) — LP §4 A7, §5; ST §8G.
58. Error tracking for apps (no Sentry or equivalent wired) — ST §8G.
59. Production smoke: `smoke:http --record`, contract tests, staging e2e against the real backend for register→pay, RSVP→attendance, pickup, refund, transfer, payroll, booking, announcement — ST §8F; LP §6.
60. Load/performance tests (API p95) — ST §8F.
61. Domain ownership: decide `academorix.app` vs `academorix.com` for wildcard and tenant subdomains — ST §8G.

## Security and compliance

62. Threat model and external penetration test — ST §8E.
63. Child-data DPIA, UAE/KSA PDPL review, consent records, DPA and sub-processor list — ST §8E; needed before any face/re-id analyzers or AI.
64. Data residency decision (N2) and encryption/key management confirmation for Encore Cloud me-central-1 — ST §8E.
65. Tenant isolation: confirm `isolation.test.ts` exists and is green for every service with scoped tables (several modified, uncommitted) — LP §5.
66. Run `pnpm audit` and secrets doctor in CI release gate — LP §6.
67. Secret inventory: declared `secret()` names are AppleClientSecret, BetterAuthSecret, CalendarTokenEncryptionKey, ExpoAccessToken, FootbarClientSecret, FootbarTokenEncryptionKey, FootbarWebhookPathToken, GoogleCalendarClientSecret, GoogleClientSecret, MicrosoftCalendarClientSecret, MicrosoftClientSecret, PickupCodePepper, ResendApiKey, StripeConnectWebhookSecret, StripeSecretKey, StripeWebhookSecret; values for each environment must be set by a human — `docs/staging.md`.
68. AI features (Academorix Engine) stay "coming soon"; DPO safety review before any child data goes to a model — `docs/AI.md`.

## Legal

69. UAE lawyer review of terms, privacy, cookie policy, DPA; pilot runs on the "Pending legal review" drafts (2 occurrences in `apps/web/lib/marketing/content/docs/legal.ts`) with a signed pilot agreement per academy — LP §4 A8, §9.
70. Present-tense safety copy, pricing numbers, default landing theme and Arabic digit style: owner confirmations — ST §7 "Needs you".
71. Signed pilot agreement template — LP §9.

## Owner actions

72. Infisical: fill the required keys, plus `BetterAuthSecret`, `ResendApiKey`, Stripe test keys; two GitHub variables — LP §4 A1.
73. Encore Cloud: create/link the app and run the sync script — LP §4 A2.
74. Cloudflare account, `academorix.com` zone, API token — LP §4 A3.
75. Resend: verify `academorix.com` (SPF/DKIM) for `notifications@academorix.com` — LP §4 A4.
76. Stripe: Connect branding, Express onboarding settings, test keys in Infisical, webhook endpoints (`/webhooks/stripe`, `/webhooks/stripe/connect`) once the staging API URL exists; confirm UAE/KSA support — LP §4 A5, §9.
77. Apple Developer Program and Google Play Console; Expo account — LP §4 A6.
78. Better Stack status page and DNS — LP §4 A7.
79. Apple Pass Type ID and Google Wallet issuer application (approval takes time) — LP §8.
80. Footbar developer app and tier; PostHog + GA4 projects; Search Console — ST §7.
81. Decide: org-level vs per-academy billing (recommended per organization); owner/admin may enter assessments; console-only staff mobile access; "by figentra" endorsement on the landing — LP §8; old TASKLIST.md (deleted).
82. Hardware: free disk space periodically (disk filled once; clear Xcode DerivedData, `.next`, pnpm store) — old TASKLIST.md (deleted) 916.

## Post-launch backlog

83. Hidden modules to wire in order: competition, messaging, reports, studio, front desk, finance ops (coverage is 97.5% now; confirm each module flag and end-to-end behavior) — LP §8.
84. Wave 2–3 module depth: tenant-editable norm tables, belt grading, tennis ladders and tournament group stages, drills and curriculum, awards auto-grants and certificate export, recurring hires and deposits — old TASKLIST.md (deleted) 871–882.
85. Reports: saved/scheduled reports, DSAR and integrations/webhooks — old TASKLIST.md (deleted) 883–884.
86. Split `packages/academorix/api` into `api` + `api-react`; extract `ui-web` / `ui-native`; `packages/config` — old TASKLIST.md (deleted) 56–62; low priority.
87. `SportConfig.programme`, `TeamSummary.attendanceByWeek`, wordmark SVG outlines, Uniwind startup warning — old TASKLIST.md (deleted) 890–899 (verify each before doing).
88. Maps provider decision (keyed or self-hosted) for production beyond the keyless CARTO tiles — ST §8C.
89. Help centre content, in-app support and a demo academy for sales — ST §8G.
90. Optional native Arabic copy pass — ST §8F.
