> Archived 2026-11-17. Snapshot of Linear team ACA on 2026-10-19; replaced by `REMAINING-TASKS.md` and Linear.

# v1.0 Launch (pilot) — worklist 2026-10-19

**Source:** Linear team ACA, project "v1.0 Launch (pilot)" (P-ACA-41), fetched 2026-10-19.

| State | Count |
| --- | --- |
| In Review | 11 |
| In Progress | 42 |
| Todo | 1 |
| Backlog | 65 |
| **Total open** | **119** |

Excluded: 25 Done. No Canceled or Triage issues in the project.

---

## In Review (11)

Ordered: agent code fixes first, then owner-verifiable items, then merged decision records.

| Issue | Title | PR/branch | Owner-only | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| ACA-500 | Phase 2: API e2e coach fixes + staging/prod smoke | #627 (fix/phase2-api-e2e-2, ready, +42-2) | no | S | — |
| ACA-363 | 4.28 Spec 050 testIDs + Maestro journeys | #578 (bl/4-28, draft, +21-8) | no | S | — |
| ACA-142 | 11.15 Inbox requirements: List-Unsubscribe, BIMI, DMARC | #586 (bl/11-15, draft, +123-3) | no | S | — |
| ACA-86 | 5.1 Sanity imports in order (backup → migration → landing …) | — | yes (needs SANITY token) | M? | — |
| ACA-278 | 19.1 Account deletion: verify on device before submit | — | no | S | ACA-502 |
| ACA-280 | 19.3 Demo account in review academy on production | — | yes (demo password in App Store Connect) | S | ACA-502 |
| ACA-451 | Figentra bot identities: GitHub Apps, Slack, Linear bots + figbot | #580 (chore/figbot, merged, +862-0) | yes (owner runs setup) | M | — |
| ACA-452 | Settings audit against Magento 2 config tree | #593 (docs/settings-audit, merged, +492-0) | no | M | — |
| ACA-453 | Cancelling an order voids its unpaid invoice | #597 (bl/dec-void, merged, +213-78) | no | M | — |
| ACA-454 | Price book v3: low book in EGP and USD | #598 (bl/dec-egp, merged, +73-15) | no | S | — |
| ACA-455 | Households visible to athlete editors only | #601 (bl/dec-households, merged, +39-21) | no | S | — |

---

## In Progress (42)

Ordered: seed fix and e2e first (blockers), then backend, console, mobile, landing, sales, settings slices, owner steps.

| Issue | Title | PR/branch | Owner-only | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| ACA-498 | 0.1 Staging seed OOM: DB run store + bounded concurrency | #640 (fix/seed-staging-oom, ready, +561-112) | no | M | — |
| ACA-1 | 0.2 Seed second-run idempotency (one table grew) | — | no | S | ACA-498 |
| ACA-2 | 0.3 Roll out prod; confirm api.academorix.com answers | — | yes (prod deploy) | S | ACA-498 |
| ACA-358 | 2.37 API e2e findings (115 findings; fix every one still red) | #641 (test/2-37, ready, +3-8) | no | L (needs slicing) | ACA-500 |
| ACA-399 | 2.41 Enforce tenants.status = suspended | — | no | M | — |
| ACA-16 | 2.2 Stripe Connect: Express onboarding, payouts, disputes, refunds | — | no | L | — |
| ACA-4 | 0.9 Films' Remotion project gone: locate MP4s or rebuild | — | no | M? | — |
| ACA-8 | 1.2 Monitoring: Better Stack, status page, alerts, on-call, rollback | — | no | M | — |
| ACA-12 | 1.10 Pilot agreement template (founding-offer clause, cap) | — | yes (legal sign-off) | S | ACA-11 |
| ACA-13 | 1.11 Virus scanning: pick provider or block uploads | — | yes (owner decides provider) | S | — |
| ACA-46 | 3.10 Full click-through QA at desktop + 375px | — | no | M? | — |
| ACA-74 | 4.11 Maestro flows green against staging | — | no | M | ACA-498, ACA-491 |
| ACA-75 | 4.12 Device QA: personas, VoiceOver, dynamic type, RTL | — | yes (real devices) | M | — |
| ACA-88 | 5.3 Deploy Studio; revalidate webhook; draft mode | — | yes (deploy) | S | ACA-86 |
| ACA-114 | 9.1 Deck v3 Phase B full redesign | — | no | M? | — |
| ACA-116 | 9.3 Regenerate internal sales-team deck; capture screens | — | no | M | — |
| ACA-117 | 9.4 Films: owner/coach/family EN+AR × 9:16/16:9 + re-render | — | no | L | ACA-4 |
| ACA-118 | 9.5 Collateral: pricing sheet, FAQ, cheat sheet, CSV template | — | no | M | — |
| ACA-194 | 14.15 Durable workflows on Encore (transactional outbox, retries, timers) | — | no | L (needs slicing) | — |
| ACA-202 | 15.3 Families-policy SDK check (PostHog, Sentry) for under-13 | — | no | S | — |
| ACA-237 | 15.38 Resend webhook: bounce/complaint suppression endpoint | — | yes (webhook secret) | S | — |
| ACA-243 | 15.44 Land lane: settings control-plane (10 unpushed commits) | — | no | L (needs slicing) | — |
| ACA-249 | 16.1 UAE PASS onboarding: Developer Portal, questionnaire, SPA | — | yes (trade licence, portal) | M | — |
| ACA-252 | 16.4 Console + web: "Sign in with UAE PASS" button | — | no | M | ACA-249 |
| ACA-256 | 16.8 UAE PASS assessment and go-live | — | yes (staging assessment, go-live form) | M | ACA-252 |
| ACA-257 | 17.1 Phase 0 KYC decisions: countries, roles, KYB trigger | — | no | S | — |
| ACA-260 | 17.4 Backend MVP: cases, attempts, evidence, policy engine, Didit | — | no | L | ACA-257 |
| ACA-281 | 19.4 Listing per locale (en-US, ar-SA), pushed from config | — | yes (EAS metadata:push) | M | — |
| ACA-323 | 20.7 One onboarding journey: verify → security → plan → academy | — | no | M | — |
| ACA-329 | 20.13 Subscription checkout: Stripe Checkout + Billing portal | — | no | M | — |
| ACA-330 | 20.14 Background jobs: queued jobs, "Running" group, notifications | — | no | M | — |
| ACA-331 | 20.15 Tenant subdomains: wildcard DNS, Worker route, branding | — | yes (DNS) | M | — |
| ACA-332 | 20.16 Analytics event catalog + wiring: GA4, PostHog, Meta | — | yes (keys) | M | — |
| ACA-335 | 20.19 Ops console: operator auth, Tenants, Subscriptions, Payments | — | no | L (needs slicing) | — |
| ACA-343 | 20.27 Custom domains Resend-style (DNS, verify, Cloudflare for SaaS) | — | yes (Cloudflare for SaaS) | M | ACA-331 |
| ACA-348 | 20.32 Billing page: entitlements, usage meters, AI credits | — | no | M | — |
| ACA-352 | 20.36 Integrations as connectors: grid, detail, config, activity | — | no | M | — |
| ACA-353 | 20.37 Host map (ADR 0014): auth., app., console. hosts, CORS | — | no | M | — |
| ACA-354 | 20.38 Per-tab academy context: X-Tenant-Hint header | — | no | S | ACA-353 |
| ACA-356 | 1.16 v1.0 release day: rollback plan, smoke, tag, launch | — | yes (go/no-go sign-off, prod deploy) | M | ACA-2, ACA-492 |
| ACA-370 | 4.35 Mobile release leftovers: verify facts, well-known files | — | yes (verify in stores) | S | ACA-502 |
| ACA-393 | 15.55 Land lanes still unmerged on origin (3 branches) | — | no | L (needs slicing) | — |

---

## Todo / Backlog (66)

Todo first (1 issue), then Backlog (65). Ordered: owner blockers that unblock agents first, settings slices stacked, store/release last.

| Issue | Title | PR/branch | Owner-only | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| **Todo** | | | | | |
| ACA-395 | 18.15 Secrets hygiene: Twilio staging, ZATCA, Cloudflare token | — | yes (secret values) | S | — |
| **Backlog** | | | | | |
| ACA-264 | 18.1 Relink Encore app to figentra/academix | — | yes (Encore dashboard) | S | — |
| ACA-265 | 18.2 GitHub Actions billing (steps for 13.14) | — | yes (billing) | S | — |
| ACA-178 | 13.14 Fix GitHub org billing / spending limit | — | yes (billing) | S | — |
| ACA-321 | 20.5 Prod Stripe secrets for card payments + Connect | — | yes (secret values) | S | — |
| ACA-14 | 1.13 Production secrets: provider values (Stripe, Google, Apple …) | — | yes (secret values) | M | — |
| ACA-266 | 18.3 Production provider ids and secrets (steps for 1.13) | — | yes (secret values) | M | ACA-14 |
| ACA-15 | 1.15 Resend: DMARC record; domain verified for prod | — | yes (DNS) | S | — |
| ACA-267 | 18.4 Resend: verify, scope, webhook | — | yes (Resend dashboard) | S | — |
| ACA-338 | 20.22 Resend webhook secret staging; Stripe live past-due; PostHog reset | — | yes (secret values) | S | — |
| ACA-268 | 18.5 Virus scanning, AWS side (GuardDuty S3) | — | yes (AWS console) | M | ACA-13 |
| ACA-269 | 18.6 Rotate App Store Connect key 5N7FA2XD53 + Apple secret | — | yes (Apple Developer portal) | S | — |
| ACA-270 | 18.7 Firebase access and FCM V1 key (Android push) | — | yes (Firebase console) | S | — |
| ACA-11 | 1.9 Legal: terms/privacy/cookies/DPA reviewed by UAE lawyer | — | yes (legal sign-off) | M | — |
| ACA-271 | 18.8 Legal placeholders (counsel) | — | yes (legal sign-off) | S | ACA-11 |
| ACA-105 | 7.1 Child-data DPIA, UAE/KSA PDPL review, sub-processor list | — | yes (DPO) | M | — |
| ACA-107 | 7.3 Data residency decision; encryption/key management | — | yes (owner decision) | S | — |
| ACA-108 | 7.4 Privacy notice: Intercom region; AI providers; store labels | — | yes (3rd party) | S | — |
| ACA-110 | 7.6 DPO decisions: breach check, front_desk, support grants | — | yes (DPO) | S | — |
| ACA-112 | 7.8 Photography of minors: guardian consent before capture | — | yes (owner decision) | S | — |
| ACA-96 | 6.1 Production region: Encore Cloud vs AWS me-central-1 | — | yes (owner decision) | S | — |
| ACA-102 | 6.8 Local Docker down since reboot | — | yes (owner machine) | S | — |
| ACA-201 | 14.22 Ask CI agent to add defineEndpoint options to encore-compose | — | yes (hand-off) | S | — |
| ACA-3 | 0.7 Merge PR #18 (ignore .claude/worktrees) | — | yes (merge) | S | — |
| ACA-5 | 0.10 TestFlight staging build: confirm upload; add testers | — | yes (App Store Connect) | S | — |
| ACA-71 | 4.8 Android: Play Console app, first manual upload, service account | — | yes (Play Console) | M | — |
| ACA-79 | 4.16 EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY + POSTHOG_KEY (prod) | — | yes (secret values) | S | — |
| ACA-81 | 4.18 Android production build + upload .aab to Play Internal | — | yes (EAS build, Play Console) | S | — |
| ACA-87 | 5.2 Revoke old Sanity tokens; read token + revalidate secret | — | yes (Sanity dashboard) | S | ACA-86 |
| ACA-90 | 5.7 GA4 + PostHog projects/keys; Search Console | — | yes (Google dashboards) | S | — |
| ACA-119 | 9.6 Business facts for brand kit (215 placeholders) | — | yes (owner facts) | S | — |
| ACA-120 | 9.7 Native Arabic review; Russian review | — | yes (3rd party) | M | — |
| ACA-122 | 9.9 Recruit design partners; train reps; book tournaments | — | yes (sales) | L | — |
| ACA-174 | 13.9 Twilio out of trial; UAE sender registration; KSA Unifonic | — | yes (Twilio console) | M | — |
| ACA-275 | 18.12 Sanity re-import and token revocation (steps for 5.1, 5.2) | — | yes (Sanity dashboard) | M | ACA-86, ACA-87 |
| ACA-276 | 18.13 Store links on landing, after both listings live | — | yes (send URLs) | S | ACA-502 |
| ACA-279 | 19.2 Review contact: phone number in store.config.json | — | yes (owner phone) | S | — |
| ACA-282 | 19.5 Push the listing (eas metadata:push) | — | yes (Apple ID, 2FA) | S | ACA-281 |
| ACA-284 | 19.7 App information: category, content rights, age rating | — | yes (App Store Connect) | S | — |
| ACA-285 | 19.8 Pricing and availability: Free, UAE first | — | yes (App Store Connect) | S | — |
| ACA-287 | 19.10 App Review information: contact, demo, notes | — | yes (App Store Connect) | S | ACA-279, ACA-280 |
| ACA-288 | 19.11 Submit iOS and Android | — | yes (App Store Connect, Play Console, spending money) | M | ACA-284, ACA-285, ACA-287, ACA-501, ACA-502 |
| ACA-355 | 20.39 Domains, owner actions: buy staging domain, Cloudflare for SaaS | — | yes (spending money, Cloudflare) | S | — |
| ACA-464 | Owner: create Sentry EU org and set DSNs | — | yes (Sentry dashboard) | S | — |
| ACA-466 | Owner: Stripe Tax setup for subscription checkout | — | yes (Stripe dashboard) | S | — |
| ACA-467 | Owner: demo-account secrets once prod is up | — | yes (secret values) | S | ACA-2 |
| ACA-484 | 7.9 (follow-up) Confirm Cloudflare ratelimit namespace ids free | — | yes (Cloudflare dashboard) | S | — |
| ACA-485 | 0.3 (follow-up) Re-check GET /health on api.academorix.com | — | yes (verify) | S | ACA-2 |
| ACA-487 | 4.37 (follow-up) Check EXPO/VITE_MODULES_OFF don't disable staff modules | — | yes (EAS + Cloudflare dashboards) | S | — |
| ACA-491 | Owner: redeploy staging after seed-OOM fix, rerun seed-env.sh | — | yes (staging deploy + SeedKey) | S | ACA-498 |
| ACA-492 | Owner: deploy-frontends staging → prod with CORS + X-Tenant-Hint | — | yes (deploy) | S | ACA-353 |
| ACA-493 | Owner: set SENTRY_AUTH_TOKEN in EAS | — | yes (EAS dashboard) | S | — |
| ACA-494 | Owner: Stripe Radar list low_tier_countries | — | yes (Stripe dashboard) | S | — |
| ACA-495 | Owner: Apple Admin role on team X9L33G82W3; rotate key | — | yes (Apple Developer portal) | S | — |
| ACA-496 | Owner: Play Console — app content, data safety, listing, .aab, service account | — | yes (Play Console) | M | ACA-501 |
| ACA-497 | Owner: fill 19 empty Encore secrets when each feature wanted | — | yes (secret values) | M | — |
| ACA-499 | Owner review: builder git-write permission change | — | yes (owner review) | S | — |
| ACA-501 | Owner: capture + upload store screenshots after staging seed | — | yes (simulator, store consoles) | M | ACA-491 |
| ACA-502 | Owner: confirm EAS builds commit, upload .aab, iOS submit | — | yes (EAS, Play Console, App Store Connect, spending money) | M | ACA-495, ACA-496 |
| ACA-457 | Settings slice 1: declare 24 v1.0 keys | — | no | M | — |
| ACA-458 | Settings slice 2: numbering + due days on Registry | — | no | M (~1500 lines) | ACA-457 |
| ACA-459 | Settings slice 3: late fee (domain, job, ledger, notification) | — | no | M (~1200 lines) | ACA-458 |
| ACA-460 | Settings slice 4: tax entry, display, rounding + cash rounding | — | no | M (~1400 lines) | ACA-458 |
| ACA-461 | Settings slice 5: refund window, cancellation notice, payments.methods | — | no | M (~1000 lines) | ACA-458 |
| ACA-462 | Settings slice 6: PDF footer, refund-policy text, email copyTo | — | no | M (~800 lines) | ACA-458 |
| ACA-463 | Settings slice 7: console Sales & billing section | — | no | M (~900 lines) | ACA-459, ACA-460, ACA-461, ACA-462 |
