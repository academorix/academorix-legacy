# Academorix — master backlog

Consolidated 2026-10-04 from a full sweep: `docs/**` (TASKS, PENDING-TASKS, STATUS, LAUNCH-PLAN, staging,
MOBILE-RELEASE, AI, ANALYTICS, EMAILS, TESTING), every service/app/package README + AGENTS.md, specs
042–049 (requirements, design, worktree tasks), code markers (`INTEGRATION(…)`, stubs, "coming soon",
flags, skipped tests), `/Users/akouta/Projects/sales`, `brand-kits`, and the live environments.

> **Single source of open work.** This file is the one complete task list. `TASKLIST.md`, `TASKS.md`, `STATUS.md`,
> `LAUNCH-PLAN.md`, `PENDING-TASKS.md` and the spec checklists are history or detail: open items found there are folded
> in (section 15). `.agents/specs/001–041` belong to other products (Stackra/Vellum), are not Academorix work, and are
> ignored here; see 10.7.

**This file supersedes** LAUNCH-PLAN §5 checkboxes and PENDING-TASKS as the working list; those stay as
background. Tick items here.

Legend — **P0** blocks pilot launch · **P1** before selling widely · **P2** soon after launch · **P3** later.
Owner — **You** (a human: account, decision, value, signature) · **Claude** · **GLM** (delegated
mechanical work, reviewed by Claude) · **3rd** (lawyer, DPO, printer, Apple…).

---

## 0. Right now (found today)

| # | Task | P | Owner |
|---|---|---|---|
| 0.1 | **Prod backend has never deployed.** Every prod build fails: `services/lib/seed/coverage.test.ts` (3 full demo-world seeds, ~45 min) times out at 900 s inside Encore Cloud's build-time `encore test`. Fix on branch `fix/seed-coverage-opt-in` (opt-in via `SEED_COVERAGE=1`, GitHub CI still runs it) — push + merge (GitHub unreachable at time of writing) | P0 | Claude → You merge |
| 0.2 | Its second test also failed (`a second run is idempotent`: one table grew). Re-check once 0.1 runs in GitHub CI; fix the non-idempotent seed step | P0 | Claude |
| 0.3 | After 0.1: roll out prod; confirm `api.academorix.com` answers (today: "Encore application for custom domain not found") | P0 | You (trigger) / Claude (verify) |
| 0.4 | **Staging backend is on 72e2972 (pre-042)** — `/config/bootstrap` 404s, so console + mobile show the "You're offline" banner. Deploy main to staging (same build fix) | P0 | Claude |
| 0.5 | ✅ Offline-banner copy: when the API is unreachable but the device is online, say "Can't reach Academorix right now" instead of "You're offline" (console `config-gate.tsx` `OfflineBanner`; mobile equivalent) — **done 2026-10-15** (PR #124) | P1 | done |
| 0.6 | ✅ Console prod + staging redeployed from main (`df85b11`) — both now have the PR #11 auth layout | — | done |
| 0.7 | Merge PR #18 (ignore `.claude/worktrees`) | P1 | You |
| 0.8 | Run `seed-env.sh staging` once staging runs main (demo world; 213/217 tables covered) | P0 | Claude |
| 0.9 | **Films' Remotion project is gone** (scratchpad cleared by the reboot): locate any copies of the rendered MP4s; otherwise rebuild the project | P1 | You (search) / Claude |
| 0.10 | TestFlight staging build (terminal tab 9) — confirm it uploaded; add testers to "Academorix Internal" | P1 | You |
| 0.11 | Review + commit the finished GLM brief `web-lint-shell-footer` | P2 | Claude |

## 1. Launch blockers (pilot go/no-go)

| # | Task | P | Owner | Source |
|---|---|---|---|---|
| 1.1 | Backups + PITR configured; one restore tested on staging | P0 | You + Claude | LP:102, PT:26 |
| 1.2 | Monitoring: Better Stack uptime + `status.academorix.com`, alerts, on-call, incident runbook, one-command rollback | P0 | You + Claude | LP:103, PT:57 |
| 1.3 | Error tracking (Sentry or similar) in console, mobile, landing | P1 | You (account) + Claude | PT:58 |
| 1.4 | Staging smoke + e2e journeys green (register→pay, RSVP→attendance, pickup, refund, transfer, payroll, booking, announcement; EN + AR; desktop + phone) | P0 | Claude | LP:96-97 |
| 1.5 | ✅ Prove the production console bundle makes no fixture calls (316 KiB fixtures chunk still reported) — **done 2026-10-15** (PR #125 — build fails on any fixture marker) | P0 | Claude | done |
| 1.6 | Tenant isolation tests green for every table; RLS FORCE verified on the staging DB | P0 | Claude | LP:99 |
| 1.7 | Fix the **13** remaining RLS-only statements (tenancy ×9, commerce ×1, people ×3 — list in the code sweep) | P0 | GLM → Claude review | e28ecff follow-up |
| 1.8 | ✅ Rate limits on landing forms, public registration, every `expose: true` public endpoint — **done 2026-10-15** (already in code (d0ee7724, d4468497)) | P0 | Claude | done |
| 1.9 | Legal decision A8 recorded; terms/privacy/cookies/DPA reviewed by a UAE lawyer (or pilot on "Pending legal review" drafts + signed pilot agreement) | P0 | You + 3rd | LP:105, PT:95 |
| 1.10 | Pilot agreement template (incl. founding-offer clause, expiry, 10-academy cap, logo/quote consent) | P0 | You + 3rd (Claude drafts) | PT:97, sales |
| 1.11 | Virus scanning: every upload is marked clean today (`services/platform/files/api.ts:265`) — pick a provider or block uploads | P0 | You (decide) + Claude | PT:18 |
| 1.12 | ✅ Operator console 2FA is not enforced (`operatorFactorSatisfied` always true) — **done 2026-10-15** (already in code (625aad12; fails closed)) | P0 | Claude | done |
| 1.13 | Production secrets: provider values (Stripe, Google, Microsoft, Apple, Footbar, Expo, Resend prod, Better Auth dash) — today 10 are empty/"off" | P0/P1 | You | S5 |
| 1.14 | ~~`SECRETS-NEEDED.txt` misses 9 declared secrets → doctor drift~~ — done 2026-10-13: the doctor lists the declared `secret("…")` names itself (no list file) | P1 | done | code sweep |
| 1.15 | Resend: DMARC record; domain verified for prod | P1 | You | EMAILS:129 |

## 2. Backend

| # | Task | P | Owner |
|---|---|---|---|
| 2.1 | ~~Sample-data engine is a stub~~ — done (front-desk-sample-support): `tenancy.seedSampleTenant` / `removeSampleData` with the `sample_records` registry | P1 | Claude |
| 2.2 | Stripe Connect beyond the skeleton: Express onboarding, payouts, disputes (+ file evidence), live refunds, destination charges with `application_fee_amount`, PaymentSheet + Apple/Google Pay | P1 | Claude + You (approval) |
| 2.3 | Academorix's own subscription billing (dunning, proration, limits, trial reminders d10/d14, read-only after d15) — or a documented manual process | P1 | Claude |
| 2.4 | Staff invites: expose `/iam/invites` in the client contract; console "Invite staff" UI; invite acceptance (044 Req 8) + start personal onboarding on accept | P1 | Claude |
| 2.5 | Identity: `/identity/me/security` + `factorRequirement` wiring; academy security policy editor; `enrol_only` sessions + 2FA grace banner; security emails; challenge lockout | P1 | Claude |
| 2.6 | Data lifecycle: account deletion (Apple rule), DSAR export, tenant erasure, retention jobs. Account deletion + DSAR + per-service retention are built. **Owner decision 2026-10-15:** write the tenant-erasure policy (`docs/policies/tenant-erasure.md`, owner-approved) — triggered by the academy owner (fresh 2FA + typed academy name) or a platform operator (reason, audited); 30-day `closing` grace (read-only, cancellable, export available); then hard-delete operational/personal data, anonymise financial records kept for statutory retention (default **10 years** after the VAT period — Bahrain NBR since 2024; Saudi ZATCA is 6), keep safeguarding records sealed (default: **until the child turns 25 or 7 years after the case closes, whichever is later**), purge audit after its retention; retention periods are **academy settings in the console** (Settings → Data & privacy) with platform defaults as floors an academy may lengthen but never shorten below the statutory minimum; Figentra ID persons survive (only the tenant link goes); backups roll off. Then slice 1: `tenancy` close/cancel endpoints + versioned `tenant.erasure.requested` event; later slices: per-service handlers | P1 | Claude |
| 2.7 | Notifications: SMS for digests and leads (both skip today), `CHANNEL_INFO.sms.available`; WhatsApp (048 Phase 2) | P2 | Claude |
| 2.8 | Settings migration (049 task 9): move every service store (tenancy `scope_settings`, commerce, finance, front-desk, development, facilities, scheduling, safety, documents, notifications, calendar-sync, branding, security) + remove the `INTEGRATION(042/043/044/046/049)` stand-ins (29 markers; several already stale) | P2 | GLM (mechanical) + Claude |
| 2.9 | 042: operator UI for `/internal/config/*`; move override tables into settings; drop `tenancy.tenants.flags` | P2 | Claude |
| 2.10 | Event-wiring gaps (structure/scheduling/commerce/medical/wearables subscribers — TK:1150-1272) | P2 | Claude |
| 2.11 | Commerce subscribes to facilities booking events | P2 | Claude |
| 2.12 | Organizations & academies (Stripe-style): `account_members`, `/me/organizations`, create academy, roll-up | P2 | Claude |
| 2.13 | M8 Staff & HR module (not built; finance + front desk wait on it) | P2 | Claude |
| 2.14 | Enrollment notifications (offer, expiry, decision) + public registration page `/register/<academy>` | P1 | Claude |
| 2.15 | Messaging realtime (`api.streamOut`), documents signed PDFs, medical consent window enforcement | P2 | Claude |
| 2.16 | Coach scoping on console reads; iam grants API (replace console `accessStore`, audited) | P1 | Claude |
| 2.17 | Calendar OAuth live (Google/Microsoft ids + secrets + scope verification); commit migration 3 | P2 | You + Claude |
| 2.18 | Footbar live (tier, client id, fixtures from first real response) | P3 | You + Claude |
| 2.19 | ZATCA Phase 2 + UAE e-invoicing (needs Saudi VAT number) | P3 | You + Claude |
| 2.20 | Analytics Phase 2 endpoints on `services/insights/reports` (blocks AI M2–M5) | P2 | Claude |
| 2.21 | Wallet passes service (Apple/Google) | P3 | Claude + You (Pass Type ID) |
| 2.22 | AI engine (`services/platform/ai`, M0–M6, ~22 engineer-weeks) | P3 | Claude |
| 2.23 | Test gaps: person-registry migrations test; presence + studio-sync isolation/migration tests; wiring tests (9/26) | P1 | GLM |
| 2.24 | Re-measure backend TS errors (docs say 400–520; likely stale) and lint/format debt | P1 | Claude |
| 2.25 | ✅ Cash payment: console says receipt no. optional, API rejects empty — **done 2026-10-15** (PR #129) | P1 | done |
| 2.26 | Stale comments to fix: `front-desk/reception.ts:38`, `settings/operator.ts:4`, `packages/academorix/api/src/wearables.ts:209`, `flags.ts` staff note; un-`fixme` the trial-expiry e2e (hook exists) | P2 | GLM |
| 2.27 | Sign-up and other public rate limits are best-effort: their counters live in the `academorix` cache cluster (evictionPolicy allkeys-lru), so memory pressure can evict a counter and reset the count (seen as a flaky `tenancy/signup.test.ts` in CI). Decide: move strict limits to Postgres or a no-eviction cluster | P2 | Claude |
| 2.28 | ✅ Academorix Pay on direct charges, academy pays Stripe fees, application fee tiered by plan (Starter 1.5%, Pro 1%, Business 0.75%, Enterprise = Business's, trial = Pro, read-only / unknown = Starter; owner decision 2026-10-15) — ADR 0006; **done 2026-10-15** | P1 | done |

## 3. Console

| # | Task | P | Owner |
|---|---|---|---|
| 3.1 | ✅ Hide or wire fake Settings controls (Billing, Custom domain, Security, Data & privacy, API keys, Stripe row, ID formats, Create academy drawer) — **done 2026-10-15** (already in code) | P1 | done |
| 3.2 | Onboarding seams: preferences + colour preset saved to localStorage only; branding step should use `PATCH /tenancy/theme`; `useSecurityStatus` hard-coded | P1 | Claude |
| 3.3 | ✅ Brand logo `fil_…` refs don't resolve to signed URLs (logo upload) — **done 2026-10-15** (PR #128) | P1 | done |
| 3.4 | Loading/error/empty states, pagination, conflict UI under real latency | P1 | Claude |
| 3.5 | Disabled Edit on Team and Staff detail; read-only nav items (Organizations, Seasons, Sports, Coaches, Check-in, Progress cards, Assessments) | P2 | Claude |
| 3.6 | Arabic console for pilot screens; formatters English-locked; RTL CI check | P1 | Claude + native reviewer |
| 3.7 | Dark-mode input borders | P2 | Claude |
| 3.8 | Bundle budget decision (~1080 KiB initial / ~2300 total) + CI check | P2 | You (decide) + Claude |
| 3.9 | WCAG 2.2 AA audit; nested buttons; audit "Record" column raw id; CI a11y checks are warn-only | P2 | Claude |
| 3.10 | Full click-through QA at desktop + 375 px | P1 | Claude |
| 3.11 | `adminHouseholds` API (Families page is N+1) | P2 | Claude |
| 3.12 | Set `VITE_POSTHOG_KEY` | P2 | You |
| 3.13 | Tauri desktop app — expanded into §3D below | P2 | — |
| 3.14 | Workspace hosts: decide `.app` vs `.com`; wildcard DNS (see 15.22-15.23) | P2 | You |

### 3D. Desktop app (Tauri 2) — full-fledged

Today (2026-10-13): `apps/console/src-tauri` is a bare shell — one window loading the console build,
`core:default` permissions only. `Cargo.toml` declares window-state, deep-link, updater and single-instance
plugins but `lib.rs` registers none of them; version `0.1.0`; no CI build, no signing, no release channel.

| # | Task | P | Owner |
|---|---|---|---|
| 3D.1 | **Decisions:** target OSes (macOS universal, Windows x64/arm64, Linux AppImage/deb?); direct download vs Mac App Store / Microsoft Store; one app for all academies (workspace switch) vs per-tenant builds; staging + prod channels | P2 | You |
| 3D.2 | Spec + ADR: what the desktop app adds over the web console (offline tolerance, front-desk kiosk, printing, notifications, scanners), what stays web-only; `figentra.yaml` member (`cap-desktop` — policy already allows a custom pipeline for it) | P2 | Claude |
| 3D.3 | Wire the declared plugins in `lib.rs`: single-instance (focus the running window), window-state, deep-link (`academorix://` + console https links open in-app), updater; add `log` / `tauri-plugin-log` deps properly; least-privilege capabilities per window | P2 | Claude / GLM |
| 3D.4 | Auth in the webview: Better Auth session cookie vs bearer token in the OS keychain (`tauri-plugin-stronghold` or keyring); sign-in via system browser + deep-link return for OAuth / SSO / passkeys (WebAuthn support differs per webview: WKWebView, WebView2, WebKitGTK) | P2 | Claude |
| 3D.5 | CSP and API origins per build (staging / prod) from the build env, not hard-coded; workspace hosts (3.14) | P2 | Claude |
| 3D.6 | Native shell: app menu + keyboard shortcuts (command palette, new athlete, search), tray / dock badge with pending approvals, native notifications (`tauri-plugin-notification`) for approvals, check-ins, messages | P2 | Claude / GLM |
| 3D.7 | Front-desk kiosk mode: fullscreen check-in station window, HID barcode / QR scanner input, auto-lock to a PIN, multi-window (front desk + schedule) | P2 | Claude |
| 3D.8 | Files and printing: native save dialogs for CSV / PDF exports (`tauri-plugin-dialog`, `-fs` scoped), print receipts, invoices, badges, pickup slips | P2 | GLM |
| 3D.9 | Offline / connectivity: "can't reach Academorix" banner, retry, read-only cached shell; no PII cached on disk beyond what the web console caches (medical / safeguarding never) | P2 | Claude |
| 3D.10 | Errors + analytics: Sentry for the Rust side and the webview (no PII, like mobile ADR-0008); PostHog `platform: desktop` after consent | P3 | Claude |
| 3D.11 | Signing: Apple Developer ID certificate + notarization (`notarytool`), Windows code-signing (EV / Azure Trusted Signing), Linux GPG; updater signing key pair — private key and passwords in Infisical `/ci` (prod), set by a human | P2 | You (certs, keys) + Claude |
| 3D.12 | Release pipeline: GitHub Actions matrix (macos-latest universal, windows-latest, ubuntu) via `tauri-action`, artifacts + `latest.json` updater manifest on a release host (R2/S3 is not allowed — use GitHub Releases or Encore object storage), staging/prod channels, version tied to the console release | P2 | Claude |
| 3D.13 | Distribution: `/download` page on the landing (exists — add desktop links + checksums), store listings if 3D.1 says so | P3 | Claude + You |
| 3D.14 | Tests: `tauri-driver` / WebdriverIO smoke (launch, sign in, deep link, update check) on each OS in CI; a11y + RTL in each webview | P2 | Claude / GLM |
| 3D.15 | Docs: `apps/console/src-tauri/README.md` (dev, build, sign, release, rollback), PII table row for anything stored on the device | P3 | GLM |

## 4. Mobile & EAS

| # | Task | P | Owner |
|---|---|---|---|
| 4.1 | Security enrolment screens (passkeys, TOTP) — `SECURITY_ENROLMENT_READY = false`, routes missing | P1 | Claude |
| 4.2 | Mobile passkeys (native module + associated domains) + magic-link landing route | P1 | Claude |
| 4.3 | ✅ Serve `apple-app-site-association` + `assetlinks.json` on academorix.com — **done 2026-10-15** (already in code; set ANDROID_CERT_SHA256 after the first Play upload) | P1 | done |
| 4.4 | Push end to end (APNs key assigned ✅; FCM, permission primers, notification icon) | P1 | You (FCM) + Claude |
| 4.5 | ✅ In-app account deletion (App Store rule) — blocks store submission — **done 2026-10-15** (already in code (identity account-deletion + mobile screen)) | P0 for store | done |
| 4.6 | Store listing EN/AR, screenshots, privacy labels (children), age rating, support/privacy URLs | P1 | You + Claude |
| 4.7 | App Store Connect API key (needs an Admin / Account Holder) — or keep the app-specific password | P2 | You |
| 4.8 | Android: Play Console app, first manual upload, service account | P1 | You |
| 4.9 | Apple team transfer to Figentra (app currently on a third-party team) | P2 | You |
| 4.10 | Offline attendance/RSVP queue (SQLite, idempotency, conflict inbox) | P2 | Claude |
| 4.11 | Maestro flows green against staging | P1 | Claude |
| 4.12 | Device QA: all personas, VoiceOver, dynamic type, Arabic/RTL (garbled large titles, reverts to English), biometric re-auth | P1 | You + Claude |
| 4.13 | Orphan placeholder screens (PrivateSession, MatchDay, SquadDetail) and unused `placeholder.tsx` — wire or delete | P2 | GLM |
| 4.14 | Crash/error tracker; `useMyConfig` theme; `expo-calendar`; `expo-local-authentication`; Android ML Kit for subject-lift | P2 | Claude |
| 4.15 | Mobile presence/live boards (047), Intercom behind consent (046) | P3 | Claude |
| 4.16 | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (prod) + `EXPO_PUBLIC_POSTHOG_KEY` values | P1 | You |

## 5. Landing, Sanity, SEO

| # | Task | P | Owner |
|---|---|---|---|
| 5.1 | Sanity imports in order (backup → migration → landing `--missing` → en-replace → ar-full → library → case studies → cleanups) | P0 | You (token) + Claude |
| 5.2 | Revoke the two old Sanity tokens; read token + revalidate secret per Worker | P0 | You |
| 5.3 | Deploy Studio; revalidate webhook; draft mode | P1 | You + Claude |
| 5.4 | ✅ Pricing copy = 15-day trial + AED 249/449/799/2,500+; remove Free plan; 36 pricing TODOs — **done 2026-10-15** (already in code (academy-plans.ts)) | P0 | done |
| 5.5 | Make Sanity the only content source (drop local fallbacks) | P2 | Claude |
| 5.6 | ✅ Arabic landing: OG images, body copy, clipped "ORIX" wordmark, 404 — **done 2026-10-15** (PR #130) | P1 | done |
| 5.7 | GA4 + PostHog projects/keys; Search Console | P1 | You |
| 5.8 | ✅ "Sign in" falls back to localhost when env unset; form errors use `role=status` — **done 2026-10-15** (PR #123) | P1 | done |
| 5.9 | Deploy the landing (prod) | P0 | Claude |

## 6. Infra & CI

| # | Task | P | Owner |
|---|---|---|---|
| 6.1 | Production region: decide Encore Cloud vs AWS me-central-1 (data residency N2) | P1 | You |
| 6.2 | GitHub environments `production`/`mobile-production` with reviewers; Turbo remote cache | P2 | You |
| 6.3 | ~~Tools scripts point at deleted docs (`verify-deployment.sh`, `validate-production-env.sh`)~~ — done: both unused scripts deleted (repo cleanup, 2026-10-13) | P2 | done |
| 6.4 | CI gates: `pnpm audit`, secrets doctor, licence check, Lighthouse/axe as failing gates (now `|| true`), i18n check | P2 | Claude |
| 6.5 | Load/perf tests (API p95) | P2 | Claude |
| 6.6 | Confirm WebSockets through Cloudflare; CDN caching for `/config/bootstrap` | P2 | Claude |
| 6.7 | vitest 3 → 4 | P3 | GLM |
| 6.8 | Local Docker down since reboot (needed for `encore run`/tests) | P1 | You |

## 7. Security & compliance

| # | Task | P | Owner |
|---|---|---|---|
| 7.1 | Child-data DPIA, UAE/KSA PDPL review, sub-processor list, DPA | P1 | You + DPO |
| 7.2 | Threat model + external pen test | P2 | 3rd |
| 7.3 | Data residency decision; encryption/key management confirmation; person registry stays off until then | P1 | You |
| 7.4 | Privacy notice: Intercom region; AI providers if shipped; App Store/Play children's labels | P1 | You + 3rd |
| 7.5 | Marketing consent texts, Arabic STOP keywords, promo opt-in, TDRA sender ID, Meta templates | P2 | 3rd + You |
| 7.6 | DPO decisions: breach check fail-open/closed; `front_desk` protected role; support grant durations; Special Allowance; retention floors | P1 | You + DPO |
| 7.7 | WAF in front of the API | P2 | Claude |
| 7.8 | Photography of minors: guardian consent before capture/use | P1 | You |

## 8. Owner decisions (blocking work)

1. Brand override depth (043 Q1) — **blocking**
2. Settings owner service (049 Q1) — **blocking** (de facto: `services/platform/settings` exists; confirm)
3. Max session lifetime (044 Q1; 30 days assumed)
4. Protected 2FA roles + grace (044 Q4; 14 days assumed)
5. Personal onboarding steps per role (045 Q1)
6. Sample data shape (045 Q4/Q5)
7. Intercom region (046 Q1; EU assumed)
8. Operator identity (046 Q2; roster now, SSO later)
9. Collaboration phasing (047 Q1) — **blocking**
10. Marketing: managed vs BYO, credits/top-ups, one WABA vs shared (048 Q1/Q2/Q7) — **blocking Phase 2**
11. Public branding by slug (042 Q3)
12. Stricter-only settings keys (049 Q4)
13. Billing per organization vs per academy; owner/admin entering assessments; console-only staff on mobile; "by figentra" endorsement
14. Russian locale timing; Cyrillic fonts
15. AI: inference location, spend cap, pricing — when AI is scheduled
16. Maps provider for production
17. Founding offer: written expiry date; referral reward (1 month free?)
18. Help centre host (`help.academorix.com`?)
19. Academorix Pay checks before go-live (BL 2.28, ADR 0006): Stripe's UAE card processing rates for the academy-facing copy; Saudi Arabia and Bahrain connected-account support with these `controller` settings (full Dashboard, Stripe-owned losses); mada (KSA) and Benefit (Bahrain) through Stripe; (the marketing / legal pages and the charge now share the per-plan `payFeeBps`)

## 9. Sales & marketing

| # | Task | P | Owner |
|---|---|---|---|
| 9.1 | Deck v3 Phase B full redesign (Phase A hotfix live) | P1 | Claude |
| 9.2 | Update deck truth tables now 043/044/048 are merged (brand, 2FA, SMS no longer "coming soon") | P1 | Claude |
| 9.3 | Regenerate the internal sales-team deck; capture missing screens (access log, credentials, invoicing, front desk, pickup, pay, attendance) | P1 | Claude |
| 9.4 | Films: owner/coach/family EN+AR × 9:16/16:9 + AR overview re-render (after 0.9); 1:1 cuts, 15 s bumpers, subtitles (WebVTT), covers; recreate music licence record | P1 | Claude |
| 9.5 | Collateral: pricing sheet, child-safety FAQ, demo cheat sheet, import CSV template, case-study template, WhatsApp clips; fill `[Contact]` in the one-pager | P1 | Claude + You (facts) |
| 9.6 | Business facts for brand kit (215 placeholders: legal name, CR, VAT, IBAN, address, phone, socials) | P1 | You |
| 9.7 | Native Arabic review (985 brand-kit strings, i18n catalogs, emails, decks, films); Russian review | P1 | 3rd |
| 9.8 | Printer proof of CMYK/Pantone (Volt out of gamut → test PANTONE 802 C) | P3 | 3rd |
| 9.9 | Recruit 3 design-partner academies; train 2 field reps; book 2 tournaments; 3 Instagram posts/week; pipeline + KPI tracking | P1 | You |
| 9.10 | App Store listing text EN/AR | P1 | Claude |
| 9.11 | Real testimonials/logos (case studies are illustrative — never publish as real) | P2 | You |
| 9.12 | Sales demo academy + help-centre content | P2 | Claude |

## 10. Docs hygiene

| # | Task | P | Owner |
|---|---|---|---|
| 10.1 | `academorix-domain-blueprint.md` referenced by AGENTS.md but missing — restore or remove the reference | P2 | You/Claude |
| 10.2 | STATUS.md, LAUNCH-PLAN.md, root README.md stale (dates, coverage numbers, "no commits") — rewrite or point here | P2 | Claude |
| 10.3 | PENDING-TASKS stale items (#4 SetupIntent built, #6 SMS built, #54 eas.json, #56 SECRETS-NEEDED exists) | P2 | GLM |
| 10.4 | Copy worktree `tasks.md` for specs 042–049 into `.agents/specs/`; tick 046/048 to match commits | P2 | GLM |
| 10.5 | ~~Delete or reconcile stray agent reports (console COMPLETION_SUMMARY vs PRODUCTION_READINESS, mobile FINAL_REPORT vs COMPLETION_STATUS, HTTP_COVERAGE_REPORT, services ENTITY_FIX_*)~~ — done: deleted (repo cleanup, 2026-10-13) | P3 | done |
| 10.6 | `services/academy/scheduling` and `apps/pitch` have no README | P3 | GLM |
| 10.7 | `.agents/specs/001–041` are Stackra/Vellum/Figentra specs — confirm they belong in this repo | P3 | You |

## 11. Share, SEO, localization, email (owner request 2026-10-14)

Goal: every URL anyone can share (landing, public academy pages, invitations, QR codes, events, pay
and sign links, the app) previews well, ranks, and deep-links; every module owns its own translations;
every email is machine-readable.

| # | Task | P | Owner |
|---|---|---|---|
| 11.1 | **Share-surface inventory**: list every shareable URL (landing, academy public page, invite, QR, trial/camp/event, player card, pay link, sign link, app store links) with its audience and what its preview may show | P1 | Claude |
| 11.2 | ✅ **No PII in previews**: crawlers and chat apps fetch OG for invites, QR, pay and sign links — they show the academy brand and a generic title only, never a child's name, amount or document title (test it) — **done 2026-10-15** (PR #126) | P1 | done |
| 11.3 | **OG + Twitter cards everywhere** from one factory (`defineShareMeta`): title, description, locale, canonical, `og:image`; dynamic OG images (satori on Workers) per academy / event / player card, en + ar (RTL) | P2 | GLM |
| 11.4 | **JSON-LD**: Organization, WebSite (+SearchAction), SportsOrganization/LocalBusiness per academy, SportsEvent for public sessions/camps/trials, Product/Offer for plans, FAQPage, BreadcrumbList, MobileApplication; validated in CI against schema.org | P2 | GLM |
| 11.5 | **Technical SEO to 100**: sitemap index per locale, hreflang en/ar + x-default, canonical, robots per environment (staging/preview `noindex`), localized 404/500; Lighthouse SEO = 100 as a blocking `figentra ci` budget; Core Web Vitals budget | P2 | Claude + GLM |
| 11.6 | **Universal links / App Links**: `apple-app-site-association`, `assetlinks.json`, Smart App Banner; every share link opens the app when installed, the web otherwise | P1 | Claude |
| 11.7 | **Short links + QR service**: signed, expiring, revocable codes; UTM convention; scan analytics without PII; printable QR with academy branding | P2 | Claude |
| 11.8 | **Preview test matrix**: WhatsApp, iMessage, Telegram, Slack, LinkedIn, X, Facebook — automated OG fetch check + manual pass per release | P2 | GLM |
| 11.9 | **Console (SPA)**: public routes (sign-in, invite accept, pay, sign) get server-rendered meta; everything else `noindex` + generic OG | P2 | Claude |
| 11.10 | **Per-module localization**: each package / service / app owns `locales/<lang>/<namespace>.json` (namespace = package or service); `@academorix/i18n` becomes the loader + registry (`defineMessages`, typed keys per namespace, lazy per-namespace load); emails and notifications use the same; scripted migration out of the shared JSON | P2 | Claude (design) + GLM (migration) |
| 11.11 | **Translation checks in CI**: missing / unused keys per namespace, en ↔ ar parity, ICU syntax, no hard-coded strings (lint) | P2 | GLM |
| 11.12 | **Email markup (Gmail / Outlook)**: schema.org JSON-LD — EventReservation (bookings, trials), reminders, ConfirmAction / ViewAction (accept invite, sign, pay, view invoice); requires Google sender registration (SPF, DKIM, DMARC aligned) | P2 | Claude + You (registration) |
| 11.13 | ✅ **One-time codes**: code in subject + first line + plain-text part so Gmail / Apple Mail offer "copy code"; SMS in domain-bound format (`@academorix.com #123456`) for iOS / Android autofill and WebOTP — **done 2026-10-15** (PR #127) | P1 | done |
| 11.14 | **Calendar**: `.ics` attachment on every booking / session / reminder; "Add to Google / Apple / Outlook" links; per-member calendar feed | P2 | GLM |
| 11.15 | **Inbox requirements**: one-click `List-Unsubscribe` (RFC 8058) on marketing mail, BIMI logo (+ VMC), DMARC reports + Google Postmaster monitoring | P1 | You + Claude |
| 11.16 | **Store listings**: localized ASO metadata, screenshots en/ar, deep-link previews for app store links | P2 | You + Claude |
| 11.17 | **Web app PWA**: manifest, icons, theme colour per academy brand, install prompt; web push where the app isn't installed | P3 | GLM |
| 11.18 | **Consent mode v2** for GA4 / PostHog on the landing (default denied until consent) | P1 | Claude |
| 11.19 | **Assets**: AVIF/WebP images, Arabic font subsetting, preload of hero fonts, image CDN sizes per breakpoint | P2 | GLM |
| 11.20 | **`security.txt`, `humans.txt`, status page link** in footer + `/.well-known` | P3 | GLM |

## 12. Console canonical UX plan — gaps (review 2026-10-14)

Full analysis: `docs/plans/console-ux-gap-analysis.md`. GLM work is briefed in lane `console-kit-adoption`
(01–17), coach-studio 24 and the Dashboard Studio briefs (console-kit 21–26, 38, 40); the items below need backend
work or a decision.

| # | Task | P | Owner |
|---|---|---|---|
| 12.1 | **Global entity search**: search endpoint across athletes, guardians, staff, teams, invoices, orders (scoped, permission-filtered, no special-category data) + ⌘K results (spec 051 2.4) | P1 | Claude |
| 12.2 | **Invoice PDF in English and Arabic** (RTL, invoice entity from Settings, VAT/ZATCA fields, brand), download + email attachment. **Owner decision 2026-10-15:** React components rendered to PDF with `@react-pdf/renderer` (fontkit shaping; pdf-lib + bidi-js is the fallback if Arabic joining/bidi fails the visual check) in a brand-agnostic `packages/figentra/pdf` (render fn, page/table/money primitives, fonts passed in as options — no HeroUI: it needs a browser DOM). **Follow the brand kit** at `~/Projects/brand-kits/academorix` (separate repo — read its README decisions, `stationery/{en,ar}/invoice.html` + `receipt.html` are the layouts to reproduce, `fonts/` has the OFL WOFF2 files: Tajawal = Arabic body, Changa = Arabic display, Barlow/Barlow Condensed = Latin; Latin digits in both languages; outlined logos from `assets/logos/`). Copy the font + logo files the PDF needs into the repo with their OFL licence. Invoice template + endpoint in commerce. Verify by rendering EN and AR samples to PNG and looking at them | P1 | Claude |
| 12.3 | Merchant wallet view: Stripe Connect balance, settlements, payouts (read model) beside the payer wallets | P2 | Claude |
| 12.4 | Development skills taxonomy (technical / tactical / physical / mental: current, previous, target, trend, history) + Development overview data | P2 | Claude |
| 12.5 | Injury lifecycle: merge or link `medical.injuries` and `safety.incidents`; diagnosis, treatment, media, restrictions, recovery timeline | P2 | You (decision) + Claude |
| 12.6 | Business entity: IBAN/bank, legal document upload, verification status | P2 | Claude |
| 12.7 | Branding: favicon, PDF and portal branding; remove hex from the branding preview | P2 | GLM (after 12.6) |
| 12.8 | Integrations app directory (cards, install, configure, permissions) and capability unlock in the domain (e.g. Unifonic → SMS provider) | P2 | Claude |
| 12.9 | Settings groups missing: Wallets, Referrals (Developer Tools is settings-lane brief 20) (see 15.25) | P2 | Claude |
| 12.10 | Security: login history, security events, trusted devices | P2 | Claude |
| 12.11 | Coach Studio: wire the operation layer (`commitBatch`, batch audit), formation as a first-class object (X.79), board comments slot (X.76) | P2 | Claude |
| 12.12 | Studio AI: tool definitions on `platform/ai` + proposal → preview → apply/reject UI (X.82) | P3 | Claude |
| 12.13 | OCR / document processing service (passport, ID, visa, certificates, invoices, receipts) with confidence + user review | P3 | Claude |
| 12.14 | Journey engine (definitions, conditions, step types, progress, analytics) on top of onboarding runs | P3 | Claude |
| 12.15 | Shared/default saved views with permissions (spec 051 6.3) | P2 | Claude |
| 12.16 | Front Desk QR scanning (check-in and pickup codes) | P2 | Claude |
| 12.17 | Discounts applicable to registrations and payment plans, not only order kinds | P3 | Claude |
| 12.18 | Reports overview page + exports history | P2 | GLM |
| 12.19 | Campaign workflow: explicit validation and analytics stages | P2 | GLM (comms lane) |
| 12.20 | Status semantics: eligibility and attention as separate dimensions | P3 | Claude |
| 12.21 | Forms: schema → renderer pipeline; ComboBox for searchable selectors (see 15.24) | P3 | Claude |
| 12.22 | Remaining kit cleanup: hex colours (~10 files), dark-mode surface hierarchy, shared skeleton/optimistic primitive, table → card fallback, bundle budget | P3 | GLM |
| 12.23 | Package structure for domains/UI primitives (`packages/domains/*`, tables/drawers/dashboards) — with ADR 0010 Wave C | P3 | Claude |

## 13. Messaging channels and CI/CD resilience (owner request 2026-10-14)

**Decision.** SMS and WhatsApp are unified in `platform/notifications`, not under one vendor: WhatsApp stays on the
Meta Cloud API direct (no per-message markup; already built), SMS stays behind the provider registry (Twilio as the
managed default, Unifonic for KSA sender IDs, bring-your-own per academy). Email templates stay internal (React Email,
versioned, en/ar, tenant-branded); Resend is transport + webhooks only — templates are **not** pushed to Resend.
CI: GitHub Actions stays the gate and the normal deploy path (Encore push-to-deploy stays off); a documented manual
fallback covers an Actions outage. Figentra CI takes over after launch with the encore-compose work.

| # | Task | P | Owner |
|---|---|---|---|
| 13.1 | **Channel router**: pick WhatsApp / SMS / email / push per message from the recipient's consent, the message kind (transactional, OTP, marketing) and the country; one decision record per send | P1 | Claude |
| 13.2 | **Fallback**: WhatsApp fails or the number has no WhatsApp → SMS (then email); one charge per message, every attempt in the delivery log | P1 | Claude |
| 13.3 | **OTP over WhatsApp** (authentication templates, copy-code button) with SMS fallback; rate limits and single-use codes unchanged. **Owner decision 2026-10-15:** phone sign-in + phone verification for families on mobile (staff keep password/passkey + TOTP step-up). Use **Twilio Verify** (owner has Twilio): Verify issues, rate-limits and checks the code, uses its auto-created WhatsApp Copy-Code authentication templates on the owner's own WhatsApp sender, and falls back to SMS itself. Better Auth phone-number plugin wired to Verify; secrets declared by name only (Verify service SID; existing Twilio account creds) — values set by the owner | P1 | Claude |
| 13.4 | **Unified delivery status**: Meta, Twilio, Unifonic and Resend webhooks → one status model (queued, sent, delivered, read, failed + reason) on the delivery log | P1 | Claude |
| 13.5 | WhatsApp template catalogue: sync templates and approval status from Meta, map each to the per-module message (link to 11.x email/OTP schemas), en/ar variants | P2 | GLM (after 13.1) |
| 13.6 | **Inbound WhatsApp** into messaging threads, keeping the safeguarding rule (guardian copied on every staff ↔ under-18 thread) and retention | P2 | Claude |
| 13.7 | Per-academy cost and quota limits for the managed senders; usage in Settings → Messaging; BYO stays unlimited | P2 | Claude |
| 13.8 | Console: channel preferences, fallback order, template status, test send per channel | P2 | GLM |
| 13.9 | Twilio account out of **trial** (trial sends only to verified numbers with a prefix); UAE alphanumeric sender registration; KSA via Unifonic | P1 | You |
| 13.10 | Restricted Twilio API key (Messaging → Messages: Create + Read) instead of the auth token; webhook signing keeps the auth token | P3 | Claude |
| 13.11 | Email: keep React Email rendering internal; send rendered HTML + text via Resend; Resend webhooks → 13.4; no Resend-hosted templates or Broadcasts (marketing consent stays in `comms/marketing`) | P2 | Claude |
| 13.12 | **CI fallback runbook**: deploy a locally-gated commit when Actions is down (workflow "deploy only" input or Encore dashboard deploy by SHA), smoke test, record it | P1 | Claude |
| 13.13 | Self-hosted GitHub runner (small VM, not a laptop) so a hosted-minutes or billing block doesn't stop CI | P2 | You + Claude |
| 13.14 | Fix GitHub org billing / spending limit (Actions `startup_failure` since 2026-10-14) | P0 | You |
| 13.15 | Figentra CI generates the pipelines (post-launch, with `docs/plans/structure-v2.md` and the encore-compose plan) | P3 | CI agent |

## 14. API data layer and Encore extensions (owner request 2026-10-14, post-launch)

**Decision.** No in-house Refine clone and no all-in Refine: generate the glue from Encore's metadata plus one
hand-written resource map, and keep Refine as a console-only adapter. Design brief:
`docs/plans/api-hooks-generator.md`. Encore partnership: publish proven `figentra/*` capabilities as libraries
first; core changes (workflows, extension API) only agreed with Encore upstream.

| # | Task | P | Owner |
|---|---|---|---|
| 14.1 | Hooks generator reads the **endpoint registry** (14.17): TanStack hooks (`useX`, `useInfiniteX`, `useXMutation`), query keys and typed fixtures for athletes first; same exported names, hand-written file re-exports | P2 | Claude |
| 14.2 | Hooks/Refine generation as a stage of `figentra encore compose`; its single `--check` replaces `gen:client:check` and a separate `gen:hooks:check` | P2 | Claude + CI agent |
| 14.3 | Generator rules: idempotency key inside every mutation, declared invalidations, `gcTime: 0` for `sensitive` endpoints, no tenant/scope params, streaming wrappers | P2 | Claude |
| 14.4 | Move the remaining domains to generated hooks, one brief per domain (~56 files) | P3 | GLM (after 14.1–14.3) |
| 14.5 | Generated Refine data provider from the resource map; delete the hand-written one and its special cases | P3 | Claude |
| 14.6 | Generate the `AcademorixClient` interface + fixture adapter skeleton; delete the duplicates | P3 | Claude |
| 14.7 | Lint: no hand-written query keys or `newIdempotencyKey()` outside generated code | P3 | GLM |
| 14.8 | Test: every write endpoint belongs to exactly one resource and declares ≥ 1 invalidation | P2 | Claude |
| 14.9 | **Encore partnership scoping**: ask about an extension API, durable workflows, multi-package app assembly, hook generation and licence terms before building anything upstream | P2 | You |
| 14.10 | Strip product literals from `packages/figentra/*` (tenancy, iam, audit, db, backend-kit, settings) so they can be published | P3 | Claude |
| 14.11 | Publish tier 1 as `@figentra/encore-*`: tenancy + RLS + isolation test kit, transactional outbox, idempotency, audit, prefixed ids + cursor pagination | P3 | Claude |
| 14.12 | Tier 2: authz (`check()` over the scope tree), MikroORM adapter, webhook intake (verify, dedupe, replay), realtime presence fan-out, vault → Encore secret sync, per-tenant settings, API → MCP tools, privacy ops (export, erasure, retention) | P3 | Claude |
| 14.13 | Publish the generator as `@figentra/encore-query` (TanStack hooks + Refine adapter) | P3 | Claude |
| 14.14 | Tier 3 with Encore: durable workflows/sagas, extension hooks (transactions, middleware order), multi-package app assembly (the encore-compose plan), per-tenant data residency | P3 | Encore + CI agent |
| 14.15 | **Durable workflows on Encore** (`docs/plans/workflows.md`, Medusa-style; library first, upstream later): transactional outbox (publish only after commit) + `defineWorkflow()` steps persisted in Postgres, retries with backoff, timers ("wait 10 min, then SMS"), compensation, a sweeper cron and a console view of stuck runs. First users: scope-node provisioning, enrolment → invoice → payment, messaging fallback (13.2), journeys (12.14) | **P1 (first post-launch track)** | Claude |
| 14.16 | **Provider fakes + seeded previews** (`docs/plans/provider-fakes.md`): Laravel-style fakes in `encore test` (`fakeSms()` … `assertSent`, `failNext`) via an override seam on each provider registry; in PR previews a `fake` provider per integration with a recorded inbox (test-only endpoint, Mailpit-style), signed webhook replay and a seeded demo academy; fakes refuse to run outside test/preview | P2 | Claude (seam, inbox, previews) + GLM (one fake per provider) |
| 14.17 | **`defineEndpoint()` + endpoint registry on encore-compose** (`docs/plans/define-app.md`, revised): endpoint options (method, path, auth) and metadata (resource, invalidates, idempotent, permission, sensitive, audit, MCP tool) in the package; compose emits literal `api()` wrappers and `services/endpoints.json`, read by hooks, Refine, permission catalog, MCP tools and ⌘K. Superseded: `app.ts` / `service.def.ts` / `figentra encore gen` / `container.ts` | P2 | Claude + CI agent |
| 14.18 | Consolidate the ~15 hand-rolled service outboxes (e.g. `GoalOutbox`) into the workflow engine's outbox, service by service | P2 | Claude (pattern) + GLM |
| 14.19 | System workflow runs (no tenant): `tenant_id NULL`, operator-only, migration-template bypass clause, per-tenant child runs | P1 (with 14.15) | Claude |
| 14.20 | Event versioning policy: v1 → v2 dual publish, consumer cut-over, removal; compose validates `version` and the predecessor | P2 | Claude |
| 14.21 | ADRs on acceptance: workflows engine, provider fakes, hooks generator, `defineEndpoint` + registry (compose has its own) | P2 | Claude |
| 14.22 | Ask the CI agent to add to encore-compose: `defineEndpoint` options + `endpoints.json`, presets in `kind-encore-app`, `workflows: true`, event `version` validation (`docs/plans/define-app.md` → "Manifest additions") | P1 | You (hand-off) |

### Post-launch order (sections 13–14)

1. Structure Wave B (Tue 2026-10-20).
2. In parallel: **workflows engine (14.15, 14.19) → messaging fallback (13.2) and channel router (13.1)**, and
   **provider fakes (14.16)** — neither waits for compose.
3. encore-compose ships (CI agent, with 14.22) → `defineEndpoint` + registry (14.17) with structure Wave C.
4. Hooks + Refine generation from the registry (14.1–14.8).
5. Outbox consolidation (14.18), event versioning (14.20), then publishing (14.10–14.14).
## 15. Found in the 2026-10-15 inventory

Open items found by sweeping every other task list, the specs and the unmerged branches against this file and the code. Sources are paths under `docs/` unless noted. Lane rows below hold finished-but-unmerged work; the work is GLM-written.

| # | Task | P | Owner | Source |
|---|---|---|---|---|
| 15.1 | Prod review academy for Apple/Google: run `POST /ops/seed-demo` mode `review`, set demo login, `apple.review.phone` (`store.config.json:88` is empty) and the Play review sign-in | P0 | You (phone, password) + Claude (run) | TASKLIST L.3/1.7:33,106; store/CHECKLIST.md:19-26; OWNER-ACTIONS §7 |
| 15.2 | Landing: 13 integrations marked "planned" on solutions pages and 10 "Benefits in numbers" blocks with invented figures — build and list, or remove / replace with measured pilot numbers (`apps/web/lib/marketing/content/docs/solutions.ts`; 9.11 covers case studies only) | P1 | You (decide) + Claude | TASKLIST S.56, S.57:512-513 |
| 15.3 | Families-policy SDK check (PostHog, Sentry) for an under-13 audience; gates the Play target-audience form | P1 | You + Claude | TASKLIST L.25/M.7:65,175; mobile-release.md 6.3 #9 |
| 15.4 | Mobile release route + credits: choose EAS cloud workflows vs scripted local pipeline, restore EAS credits, add CI check that `app.json` version == `store.config.json` `apple.version` and a runtimeVersion policy | P1 | You (decide) + Claude | runbooks/mobile-release.md 6.3 #11-13; launch-week B4 |
| 15.5 | Family invites, client slice 1: web `/join/:token` + universal link, mobile accept screen with "This isn't me" (backend done in `services/academy/people/invites.ts`; 2.4 is staff invites only) | P1 | Claude | TASKLIST 4.3-4.4:206-207 (L.22:62); specs/052-athlete-invite/plan.md |
| 15.6 | Family invites, client slice 2: family checklist per child (4.4) and adult-athlete `athlete_self` path (4.5) | P1 | Claude | TASKLIST 4.4-4.5:207-208; specs/052-athlete-invite/plan.md |
| 15.7 | Family invites, console slice: "Families to chase" widget + resend / revoke / paper-mode UI (4.6) | P1 | Claude | TASKLIST 4.6:209; specs/052-athlete-invite/plan.md |
| 15.8 | Walkthrough stories (spec 053), mobile half: player (story slide, `use-tab-story`, a11y mode) and push primer after a story; flag `walkthroughs` is still dev-only | P2 | Claude | specs/053-walkthrough-stories/tasks.md:109-249; TASKLIST 5.x:224-226 |
| 15.9 | Walkthrough stories (spec 053), content: EN/AR/RU copy for 24+14 stories, illustrations, a11y + perf gates, turn the flag on | P2 | Claude + You (copy review, translators) | specs/053-walkthrough-stories/tasks.md:109-249 |
| 15.10 | Mobile staff mode (spec 054) waves 0-1: `staff` persona + `STAFF_MODE_ROLE_KEYS` (`identity/me.ts`), staff tabs (Today / Athletes / Incidents / Inbox); owner decisions OD-1..OD-12 (spec 054) first | P1 (v1.1) | Claude + You (decisions) | specs/054-mobile-staff-mode/tasks.md:32-244; TASKLIST 5.7, 5.14 |
| 15.11 | Mobile staff mode (spec 054) waves 2-3: desk check-in with offline queue lanes + `observedAt`, pickup scan, take payment | P1 (v1.1) | Claude | specs/054-mobile-staff-mode/tasks.md:32-244 |
| 15.12 | Mobile staff mode (spec 054) wave 4: approvals / expenses / clearance, staff push, Check-in Pass, store readiness | P1 (v1.1) | Claude | specs/054-mobile-staff-mode/tasks.md:32-244 |
| 15.13 | Mobile E2E gate (spec 050) part 1: `check-route-inventory` + `check-i18n-literals` scanners, seed fixes (names, titles, ratings, progress), testIDs | P1 | Claude / GLM | specs/050-mobile-e2e/tasks.md:38-491 |
| 15.14 | Mobile E2E gate (spec 050) part 2: `mobile-contract` Playwright project, J1-J6 run + screenshot baselines, `e2e` EAS workflow gating `production.yml`, `docs/DEVICE-CHECKLIST.md` (4.11/4.12 only say "Maestro green" / "device QA") | P1 | Claude + You (devices) | specs/050-mobile-e2e/tasks.md:38-491 |
| 15.15 | Mobile K-fixes (spec 050): list virtualisation, image caching, privacy cover on special-category screens, deep-link resume after sign-in, unregister push device on sign-out (14.2, 16.4, 16.7, 16.8, 16.11-16.13) | P1 | Claude | specs/050-mobile-e2e/tasks.md:345,399,414,419,434-449 |
| 15.16 | Session entitlements + pricing (spec 058) Phase 1a: price book, unit lots, funding engine (E.1-E.33, commerce side; migrations end at `8_zatca_phase2`) | P2 (v1.1) | Claude + You (SOW confirmations) | specs/058-session-entitlements-billing/tasks.md; TASKLIST §12:698 |
| 15.17 | Session entitlements + pricing (spec 058) Phase 1b: session bookings, extras, PAYG, deferred revenue | P2 (v1.1) | Claude | specs/058-session-entitlements-billing/tasks.md |
| 15.18 | Session entitlements + pricing (spec 058) Phase 1c: mobile wallet + booking sheet, console Pricing / Entitlements / Exceptions; Phase 2 (E.34-41) and 3 (E.42-44) follow | P2 (v1.1) | Claude | specs/058-session-entitlements-billing/tasks.md |
| 15.19 | App icons + academy branding (spec 057) part 1: alternate app icons, `appIcon` setting key, icon art | P2 (v1.1) | Claude + You (icon art) | specs/057-app-icons-branding-persona-settings/tasks.md; TASKLIST §11:686 |
| 15.20 | App icons + academy branding (spec 057) part 2: `brandingFor` on email / push / PDF (overlaps 11.14, 11.15, 12.7) | P2 (v1.1) | Claude | specs/057-app-icons-branding-persona-settings/tasks.md |
| 15.21 | App icons + academy branding (spec 057) part 3: persona settings, first-run, MVP recommendations (V.1-V.47) | P2 (v1.1) | Claude + You (decisions) | specs/057-app-icons-branding-persona-settings/tasks.md |
| 15.22 | Tenant website `apps/sites`: subdomain / custom-domain resolution, menus, sections, SEO (3.14 is only the host decision) | P2 | Claude | TASKLIST X.69:661, S.12:458; STATUS.md:255 |
| 15.23 | Tenant CMS pages (policies, terms) and finish custom-domain serving: host -> tenant lookup + TLS via Cloudflare for SaaS (`workspace-host.ts` parses only `<slug>.CONSOLE_APEX`) | P2 | Claude + You (Cloudflare token) | TASKLIST X.70:662 |
| 15.24 | Document templates editor (Tiptap, variables, branding, versions, preview, publish) on the existing versioned-template backend in `services/care/documents` | P2 | Claude | TASKLIST X.68:660 |
| 15.25 | Referral programme: dashboard, rewards, mobile invite flow, landing join (owner decision: 1 month free both sides; 12.9 lists only the settings group) | P2 | Claude | TASKLIST X.59:646; OWNER-ACTIONS §16 #10 |
| 15.26 | Realtime: `record-changed` publishers for tenancy, people/athletes, scheduling, attendance (spec 051 X.42) | P2 | Claude | TASKLIST 3.10:141, X.42:619 |
| 15.27 | Staging seed errors: "pickup people" and "inbox" internal errors; 4 empty tables (`notifications.provider_credentials`, `studio.board_documents`, ...); prerequisite for 0.8 | P1 | Claude | TASKLIST 1.6:105 |
| 15.28 | Audit health: confirm no `audit-append` errors on staging/prod after #52/#54 | P1 | Claude | TASKLIST B.2:193 |
| 15.29 | Extend the `catalog-coverage` guard to permissions + flags | P3 | Claude | TASKLIST B.3:194 |
| 15.30 | File uploads everywhere: wire the remaining surfaces to `useFileUpload` + `FileDropzone` (19 planned, 10 files use it) | P2 | Claude | TASKLIST 3.3:134, X.28, X.66 |
| 15.31 | Public `brand-assets` bucket so the academy logo works before sign-in and in emails (owner accepted 2026-10-11); confirm 3.3 (signed URLs, PR #128) has not superseded it | P2 | Claude | TASKLIST 3.4:135; OWNER-ACTIONS §16 #2 |
| 15.32 | Landing fonts self-hosted (drop `next/font/google` in `apps/web/components/site/fonts.ts`) so the landing builds offline | P2 | GLM | TASKLIST 1.8:107 |
| 15.33 | Mobile press latency (HeroUI `Button` taps late in simulator) + audit other `BottomSheet` uses on pushed screens (same portal bug as reason sheets) | P2 | Claude | TASKS.md:104-105 |
| 15.34 | Player-card follow-ups: `AdminAthleteDetail.can.assess` from the server, past-season enrollments on `AthleteDetail`, `AthleteCardPanel` in the athlete drawer, Footbar deltas pre-fill `suggested`, card-as-image | P3 | Claude | TASKS.md:574-579; PENDING-TASKS #38 |
| 15.35 | Dedicated `lead-received` email template (landing leads reuse `announcement`) + a shared rate limit for landing forms (check 1.8) | P2 | Claude | TASKS.md:777 |
| 15.36 | Per-user server flags for dismissals (onboarding checklist, academy-notice) instead of per-browser localStorage | P2 | Claude | TASKLIST S.28:474 |
| 15.37 | Console nav items still `partial`, delivery-log retry disabled reason, `refetch: () => {}` in awards / pathways (3.5 covers only the read-only nav items) | P3 | Claude / GLM | TASKLIST S.4, S.20, S.21:450,466-467 |
| 15.38 | Resend webhook secret + signature-verified endpoint for bounce / complaint suppression (13.4 covers the status model only) | P1 | Claude + You (secret) | EMAILS.md:125-136 #3 |
| 15.39 | `secrets-doctor` compares against `encore secret list` per env; provider smoke tests after each staging deploy; Apple client-secret JWT generated in code (no 6-month expiry) | P3 | Claude | runbooks/integrations-and-secrets.md "Automate later" |
| 15.40 | Spec 051 leftovers: Check-in and credentials page under Attendance, Studio audit task list (3.1), Competition ops workspace (3.4), mobile parity review (6.5), `check-platform` error mode with empty allow-list (6.6), Phase 1 gate sign-off (1.17) | P2 | Claude + You | specs/051-console-canonical-ux-ia/tasks.md:47,61,66,69,88-89 |
| 15.41 | Spec 055 academy community (feed, stories, live streaming): idea only, no spec dir yet — write the spec before any build | P3 | Claude | TASKLIST 5.15:232 |
| 15.42 | Staff head-coach-only console role: `consoleRoleOf` returns `coach` only for the `coach` grant, so head-coach-only staff get no console role | P2 | Claude | TASKS.md:1336; `services/platform/identity/me.ts:64` |
| 15.43 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. `feat/comms-documents-cms` (`.claude/worktrees/lane-comms-documents-cms`): 13 unpushed commits + 3 uncommitted files (messaging fanout/hub/realtime.test); messaging stream, typing/presence, mentions search, client hooks, console + mobile UI, notification templates, announcement translations, email blocks renderer; 78 files, +6884 (split). Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. | P1 | Claude | Branch inventory 2026-10-15 |
| 15.44 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. `feat/settings-control-plane`: 10 unpushed commits; member theme selectors, locale digits, UI dismissals, workspace wildcard routes + by-host client, Cloudflare custom hostnames, settings hero standard, invoicing entity move; 45 files (overlaps 15.23, 15.36). Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. | P1 | Claude | Branch inventory 2026-10-15 |
| 15.45 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. `feat/console-structure-development`: 11 unpushed commits + 4 uncommitted files (facility-drawer, i18n en/ar/ru); structure read tree, branch page shell, staff/notes tabs, facility history, teams season drawer, region edit drawer + `PATCH /tenancy/regions/:id`; 34 files. Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. | P1 | Claude | Branch inventory 2026-10-15 |
| 15.46 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. `feat/backend-privacy-realtime`: 2 unpushed commits (wiring tests for files + front desk) + uncommitted `iam/api.ts` and untracked `iam/wiring.test.ts` (failed brief 27-wiring-iam, finish or redo); 4 files. Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. | P1 | Claude | Branch inventory 2026-10-15 |
| 15.47 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. `feat/console-kit-adoption`: 1 commit, no upstream (tables sortable by default, 2 files). Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. | P1 | Claude | Branch inventory 2026-10-15 |
| 15.48 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. Local branch `wip/marketing-template-versions`: stray lane brief 13 work found in the main checkout (migration `5_template_versions.up.sql`, `template-versions.test.ts`, wire / entities / api-library, generated client). Never commit the untracked `apps/mobile/build-*.ipa`. Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. | P1 | Claude | Branch inventory 2026-10-15 |

## 16. UAE PASS sign-in and verified identity (owner request 2026-10-15)

UAE PASS is the national digital identity (OAuth 2.0 / OIDC; staging `stg-id.uaepass.ae`, production `id.uaepass.ae`, `/idshub/authorize|token|userinfo|logout`). Login returns verified profile attributes (`fullnameEN`/`fullnameAR`, `firstnameEN`…, `nationalityEN`/`AR`, `gender`, `mobile`, `email`, `idn` = Emirates ID number, `userType` = SOP1/2/3, `uuid`/`spuuid`). SOP1 = only mobile + email verified (no `idn`); SOP2/3 = Emirates ID verified. Trade-licence / company data is **not** in the login profile — it needs UAE PASS corporate accounts / Data & Document Sharing (private entities only) or another registry (16.7). Docs: https://docs.uaepass.ae (Attributes List, Web Integration, Mobile SDK, Buttons Guidelines).

| # | Item | Priority | Owner |
|---|---|---|---|
| 16.1 | **Onboarding with UAE PASS** (private entity): register on the UAE PASS Developer Portal with the trade licence; submit the Authentication questionnaire (+ Data Sharing if 16.7 goes that way), user-journey diagram and UI wireframes (Claude drafts them from 16.2); receive staging credentials; sign the SPA. Phases: Initiation → Development → Assessment → Go-live | P1 | You (Claude drafts the documents) |
| 16.2 | **ADR: UAE PASS in identity** — placement `services/platform/identity` (product-agnostic: any Figentra product in the UAE needs it); which personas may use it (guardians, adult athletes, coaches, staff, owners — minors never sign in); SOP policy (SOP1 = login only, "verified" needs SOP2+); account linking (match on verified email/mobile only after the signed-in user confirms; never auto-merge); `idn` handling (special PII: encrypted at rest + salted hash for dedupe, never logged, never sent to clients, masked last 4); verified-name source of truth vs. user-edited names; consent text EN/AR; audit events; retention; PII table rows | P1 | Claude |
| 16.3 | **Backend: UAE PASS OIDC provider** via Better Auth generic OAuth (state, exact redirect URI, back-channel token with Basic auth, userinfo mapping → person verified attributes); `secret("UaePassClientId")`/`secret("UaePassClientSecret")` declared, values set by the owner per environment; logout propagates to `/idshub/logout`; tests with a fake IdP | P1 | Claude |
| 16.4 | **Console + web: "Sign in with UAE PASS"** button per the UAE PASS Buttons Guidelines (official assets, EN/AR); link/unlink in Settings → Security; "Verified with UAE PASS" badge; sign-out also signs out of UAE PASS | P1 | Claude |
| 16.5 | **Mobile: UAE PASS app-to-app** — `acr_values` `…mobileondevice` when the UAE PASS app is installed (iOS `LSApplicationQueriesSchemes` `uaepass`/`uaepassstg`, Android package `ae.uaepass.mainapp[.stg]`), own URI scheme callback, web fallback (`…authentication:level:low`); Expo config plugin; needs a new store build | P1 | Claude |
| 16.6 | **Verified identity in the product**: verified badge on guardian/staff profiles and the Figentra ID; prefill EN/AR names from UAE PASS; staff onboarding can require a verified identity (academy setting); safeguarding/credential checks can show "identity verified" (never the `idn`) | P2 | Claude |
| 16.7 | **Academy KYB (trade licence)** (superseded by section 17): research and pick the source — UAE PASS corporate account / Data & Document Sharing vs. the emirate's economic-department or Ministry of Economy registry; prefill and verify the academy's legal name, licence number and expiry in Settings → Business entity (also helps Stripe onboarding and ZATCA/VAT data) | P2 | Claude (research) + You (access) |
| 16.8 | **UAE PASS assessment and go-live**: staging assessment with video recordings of every scenario (checklist from UAE PASS), Go-Live form, production credentials set as secrets, production assessment, service-desk contact recorded in OWNER-ACTIONS | P1 | You + Claude |

## 17. Identity verification — KYC + KYB (owner request 2026-10-15)

Plan: `docs/plans/identity-verification-kyc-kyb.md` (provider-neutral orchestration; Didit KYC + Didit KYB as first POC; Veriff as comparison). **Adapted to our architecture:** an Encore service `services/platform/verification` (product-agnostic; not NestJS — ADR-0090), secrets via `secret()` (not Doppler), MikroORM + `withTenant`/RLS FORCE, versioned events on `encore.dev/pubsub`, signed raw webhooks via `api.raw`. UAE PASS (section 16) covers verified identity for UAE residents at sign-in; this section covers document/selfie KYC where UAE PASS isn't available and business KYB (supersedes the research in 16.7).

| # | Item | Priority | Owner |
|---|---|---|---|
| 17.1 | **Phase 0 decisions**: launch countries + ID types; which roles need document KYC (proposal: coaches/staff working with children, tenant admins; guardians only when policy requires; athletes via guardian, no child biometrics); when KYB is required (proposal: before Academorix Pay / payouts, not at trial); AML off by default | P1 | You (decide) + Claude (drafts) |
| 17.2 | **Vendor due diligence**: Didit written answers — UAE mainland + free-zone + KSA KYB coverage matrix and live tests, document support (Emirates ID, GCC IDs, passports), EU-default processing vs residency, DPA, deletion, pricing after 1 Nov 2026; Veriff scorecard | P1 | You (contract) + Claude (questions + scorecard) |
| 17.3 | **ADR + domain contract**: `verification` service placement, provider-neutral `IndividualVerificationProvider` / `BusinessVerificationProvider`, normalized statuses + reason codes, policy versioning, events, PII table (no raw IDs/selfies stored; registration numbers restricted) | P1 | Claude |
| 17.4 | **Backend MVP**: cases, attempts, evidence references, consent records, policy engine, Didit KYC + KYB adapters, signed idempotent webhooks, KYB parent/linked-person aggregation, retention/deletion jobs, audit, isolation tests | P1 | Claude |
| 17.5 | **Manual review console** (platform operators): queue, reason codes, least-privilege reviewer role with MFA, audited decisions, appeal/resubmit | P2 | Claude |
| 17.6 | **Product workflows**: coach/staff onboarding check, guardian step-up, academy KYB before Pay activation (feeds Stripe onboarding + Settings → Business entity), verified badges; "verified business" never grants admin rights | P2 | Claude |
| 17.7 | **Pilot + launch gate**: live UAE (and KSA if in scope) tests, security review of webhooks/tenant isolation/reviewer console, deletion + incident drills, cost dashboard, feature flag + kill switch per provider | P2 | You + Claude |
