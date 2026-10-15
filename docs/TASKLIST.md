# Academorix — master task list

One tracker for everything open: the 4–10 October sessions, console / mobile / landing feedback, the
canonical console plan (spec 051, `docs/specs/051-console-canonical-ux-ia/plan.md`, quoted as `§n`),
the backlog carry-over (`docs/BACKLOG.md`, quoted as `BL n.n`) and the `INTEGRATION(…)` seams in
code. Update the status in place; add the PR number when something lands.

**Status:** `[ ]` open · `[~]` in progress · `[x]` done · `[!]` blocked (reason given)
**Owner:** **C** Claude · **G** GLM (from a brief) · **Y** you (owner) · **3rd** outside party
**Priority:** P0 launch blocker · P1 before pilot · P2 soon after · P3 later

**Repo:** `figentra/academorix` (remote `origin`) is canonical since 2026-10-10.
`academorix/academorix` was the legacy repo (removed 2026-10-14); its PRs #47–#60 were merged in via branch
`spec-051/integrate`.

---

## Launch line — must be done before production

Owner steps for every `Y` row: **`docs/OWNER-ACTIONS.md`** (2026-10-11).

Owner decision 2026-10-10: Academorix ships with **no** shims, stubs, placeholders, TODOs,
"coming soon", fake controls, fixtures in production paths or "future" notes. Production opens
only when every row below is `[x]` **and** every P0/P1 row in §9 is `[x]`. The detail stays in
the section each row points to; this table is the gate.

### Mine (Claude)

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| L.1 | API findings fixes (1.3, `docs/audits/api-findings-2026-10-10.md`): 36 × 5xx, 3 isolation, 74 wrong status, 2 schema gaps → re-run `pnpm api:e2e` to zero | P0 | C | [~] #60 merged (remaining findings); re-run `pnpm api:e2e` to zero still open; wave 2 merged #35 #36 #37 #57; re-run `pnpm api:e2e` to zero still open |
| L.2 | CI green on figentra main: `encore test`, a11y, E2E landing, Maestro (1.4) | P0 | C | [ ] |
| L.3 | Prod review academy for Apple / Google (`POST /ops/seed-demo` `{"mode":"review"}`) (1.7) | P0 | C | [ ] |
| L.4 | Tenant isolation tests green for every tenant-owned table; `ENABLE` + `FORCE` RLS verified on the staging DB (BL 1.6) | P0 | C | [ ] |
| L.5 | The 13 RLS-only statements (tenancy ×9, commerce ×1, people ×3) run inside `withTenant` / `withScope` (BL 1.7) | P0 | G → C | [ ] |
| L.6 | Rate limits on every public endpoint: landing forms, public registration, every `expose: true` + no-auth route (BL 1.8; only identity has `auth-rate-limit.ts` today) | P0 | C | [x] #68; feat/auth-launch-hardening: lib/rate-limit.ts + 429 Retry-After middleware, per-address /auth/* limits, public registration per email, OAuth callbacks, landing forms (Workers binding + memory); webhooks signature-gated, /dev/* local-only |
| L.7 | Operator 2FA: code now requires `AuthData.secondFactor` (`services/lib/support-access.ts:116`); prove on staging that an operator without TOTP / passkey is refused, add the e2e (BL 1.12) | P0 | C | [~] |
| L.8 | Prod console + app bundles make no fixture / demo calls (fixture adapter is gone from `packages/academorix/api`; prove with a bundle grep + network log in CI) (BL 1.5) | P0 | C | [ ] |
| L.9 | Staging smoke + e2e journeys green, EN + AR, desktop + phone (register→pay, RSVP→attendance, pickup, refund, transfer, payroll, booking, announcement) (BL 1.4) | P0 | C | [ ] |
| L.10 | Pricing copy = 15-day trial + AED 249 / 449 / 799 / 2,500+: no pricing TODO left in `apps/web` (done 2026-10-04); left: the live Sanity pricing docs match after L.16 | P0 | C | [~] |
| L.11 | Every §9 stub row at P0 / P1 closed (implemented on a real backend, never hidden) — incl. the 25 modules that are `pilot: false` and show "Coming soon" in production (S.1) | P0 | C | [ ] |
| L.12 | Virus scanning: provider chosen (GuardDuty S3, §8.3; owner steps `OWNER-ACTIONS.md` §5) and `scan()` in `services/platform/files/api.ts:312` calls it; infected files quarantined (3.5, BL 1.11, S.62) | P0 | Y decide → C | [~] #51 merged (ADR 0004); left (Y): AWS buckets, GuardDuty, IAM user, ScanAws* secrets, staging EICAR check; code done, `feat/files-malware-scan` (ADR 0004: GuardDuty via scan-staging bucket); owner: `OWNER-ACTIONS.md` §5 (buckets, GuardDuty, IAM user, `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey`) |

### Owner's (you, or a third party)

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| L.13 | Backups + PITR on the prod database, one restore tested on staging (BL 1.1) | P0 | Y + C | [ ] |
| L.14 | (`OWNER-ACTIONS.md` §2) Backend redeploy after the repo move: relink the Encore app (`academorix-xt52`) to `figentra/academorix`, then redeploy staging + prod from figentra main | P0 | Y relink → C deploy | [ ] |
| L.15 | (`OWNER-ACTIONS.md` §6 — rotate the Apple sign-in secret with it) Rotate the App Store Connect key `5N7FA2XD53`; point EAS at the new key (1.5) | P0 | Y | [ ] |
| L.16 | (`OWNER-ACTIONS.md` §12) Sanity imports in order (BL 5.1) + revoke the two old Sanity tokens (BL 5.2) | P0 | Y + C | [ ] |
| L.17 | (`OWNER-ACTIONS.md` §7) Store builds + submissions: Android `.aab` to Play Internal → production (M.1), iOS build → 1.0.0 → Add for Review (M.2) | P0 | Y | [ ] |
| L.18 | (`OWNER-ACTIONS.md` §7, answers drafted) Play Console forms: review sign-in details, Target audience + Families policy, Data safety (M.3) | P0 | Y → C | [ ] |
| L.19 | (`OWNER-ACTIONS.md` §8: placeholder list + hosting-region mismatch) Legal review of terms / privacy / cookies / DPA by a UAE lawyer, or pilot on "Pending legal review" drafts + signed pilot agreement (BL 1.9, W.2) | P0 | Y + 3rd | [ ] |
| L.20 | (`OWNER-ACTIONS.md` §3–4, §9–10: redirect URIs, secret names) Production provider secrets set by a human (Stripe, Google, Microsoft, Apple, Footbar, Resend prod, Twilio / Unifonic, Intercom) (BL 1.13) + `SECRETS-NEEDED.txt` drift fixed (BL 1.14, C) | P0 | Y (+ C) | [ ] |
| L.21 | (`OWNER-ACTIONS.md` §1 — every Actions job refused for failed payment, 2026-10-10) GitHub billing on the `figentra` org (Actions minutes / payment method) so CI and the release jobs run | P0 | Y | [ ] |

### P1 before public launch

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| L.22 | Family invite flow: quick-add + `guardian_links.status` + `family_invites` (4.2); `/join/:token`, OTP, accept, "This isn't me" (4.3) | P1 | C | [ ] |
| L.23 | Staff invites end to end: client contract, console UI (replaces the Users & access `ComingSoonCard`), acceptance (BL 2.4, S.9) | P1 | C | [ ] |
| L.24 | FCM V1 key (Android push) (M.8; `OWNER-ACTIONS.md` §6) | P1 | Y | [ ] |
| L.25 | Families-policy SDK check (PostHog, Sentry) for the under-13 audience (M.7) | P1 | C | [ ] |
| L.26 | Cash payment: console says receipt no. optional, API rejects empty (BL 2.25) | P1 | C | [x] (done — verified 2026-10-15) |
| L.27 | Stale backend tests green in CI (B.1) | P1 | C | [~] |
| L.28 | No `audit-append` errors on staging / prod (B.2) | P1 | C | [ ] |
| L.29 | Sentry in the app (M.10; removes `INTEGRATION(error-tracker)` in `mobile/lib/appearance.ts`) | P1 | C | [x] prefs-sync |
| L.30 | `apple-app-site-association` + `assetlinks.json` served on academorix.com (BL 4.3) | P1 | C | [x] (done — verified 2026-10-15) |
| L.31 | Arabic store screenshots re-captured (BL 4.6, M.6) | P1 | C | [ ] |
| L.32 | Maestro flows green against staging (BL 4.11) | P1 | C | [ ] |
| L.33 | Device QA: personas, VoiceOver, dynamic type, Arabic / RTL, biometric re-auth (BL 4.12) | P1 | Y + C | [ ] |
| L.34 | Child-data DPIA, PDPL review, sub-processors, DPA (BL 7.1; `OWNER-ACTIONS.md` §8) | P1 | Y + DPO | [ ] |
| L.35 | Guardian consent for photos of minors (BL 7.8) | P1 | Y | [ ] |
| L.36 | Data residency decision (BL 7.3, 6.1) — decided §8.5 (EU pilot, me-central-1 before KSA / GA); unblocks Global ID (`person-registry` off in `DEFAULT_HTTP_SERVICES`, S.5, X.34) | P1 | Y | [ ] |
| L.37 | Security enrolment screens (passkey, TOTP, backup codes) on mobile + console; `/identity/me/security` + factor requirement (BL 2.5, 4.1; replaces the onboarding "coming soon" cards, S.25, S.42) | P1 | C | [x] #50; feat/passkeys-2fa-enrolment: `GET /identity/me/security` (grace from `memberships.factor_grace_started_at`), console `/me/security` banner + codes left, mobile `/security/passkeys` + `/security/two-factor` (react-native-passkey, ADR 0005), AASA on academorix.com; owner: native build + Android cert SHA-256 |
| L.38 | Sample-data engine real (onboarding "load sample data" creates zero rows today) (BL 2.1, S.66) | P1 | C | [x] #59; front-desk-sample-support |
| L.39 | Stripe Connect beyond the skeleton + Academorix Pay (BL 2.2, X.55) and Academorix subscription billing or a documented manual process (BL 2.3, S.10) | P1 | C + Y | [~] #48 merged (ADR 0006); code done (ADR 0006, lane billing-connect): destination charges + fee, payouts → ledger, merchant wallet, Stripe Billing subscriptions with trial carry-over / proration / portal / dunning → plan status; left (Y): Stripe live keys, webhook endpoints + signing secrets, portal + retry settings in the Dashboard, fee rate confirmed |
| L.40 | "Pending legal review" banner on the Arabic legal pages until L.19 (W.2) | P1 | C | [x] (done — verified 2026-10-15) |

---

## 0. Live state (2026-10-10)

| Surface | Staging | Prod | Notes |
|---|---|---|---|
| Backend (Encore `academorix-xt52`) | `090d8e8` ✅ | `090d8e8` ✅ | all modules on in staging; prod = pilot set |
| Console | ✅ latest legacy main | ✅ latest legacy main | deployed by hand (wrangler) |
| Landing | old build | ✅ 2026-10-10 (CI) | build from figentra CI only: this Mac can't reach `fonts.googleapis.com` |
| Mobile | — | no store build yet | see §M |
| Staging demo seed | ✅ | review academy ❌ | seed errors: pickup people, inbox (see 1.6) |

---

## 1. Now — blockers and in-flight work

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| 1.1 | Merge legacy `academorix/main` (PRs #47–#60) into figentra main: branch `spec-051/integrate`, 19 conflicts | P0 | C | [x] PR #2 |
| 1.2 | Full API e2e suite: generated endpoint inventory, sweeps (no auth / malformed / valid / cross-tenant), per-module lifecycle + role-matrix + isolation scenarios, `pnpm api:e2e`, CI job, `FINDINGS.md` | P0 | C | [x] PR #2 (`docs/audits/api-findings-2026-10-10.md`) |
| 1.3 | Fix every P0/P1 finding from 1.2 (isolation leaks, 5xx) — 115 findings: 36 × 5xx, 3 isolation, 74 wrong status, 2 schema gaps | P0 | C | [~] wave 2 merged #35 #36 #37 #57; re-run `pnpm api:e2e` to zero still open |
| 1.4 | figentra CI red: `encore test` failures (backend), a11y audit, E2E landing, Maestro | P0 | C | [ ] |
| 1.5 | Rotate App Store Connect key `5N7FA2XD53` (it sat in the working tree; spec 051 task 0.5) and point EAS at the new key | P0 | Y | [ ] |
| 1.6 | Staging seed errors: "pickup people" and "inbox" internal errors; 4 empty tables (`notifications.provider_credentials`, `studio.board_documents`, …) | P1 | C | [ ] |
| 1.7 | Prod review academy for Apple/Google (`POST /ops/seed-demo` `{"mode":"review"}`) | P0 | C | [ ] |
| 1.8 | Landing fonts self-hosted (drop `next/font/google`, like the console's `@fontsource`) so the landing builds anywhere | P2 | C | [ ] |
| 1.9 | Infisical CI identity: bound to `figentra/academorix` only (legacy repo removed 2026-10-14) | P3 | Y | [x] decide |
| 1.10 | `LHCI_GITHUB_APP_TOKEN` missing in Infisical `/ci` (Lighthouse works without it) | P3 | Y | [ ] |

---

## 2. Sessions 4–10 October — done

- [x] Encore secrets: the 5 missing provider secrets (Intercom, Twilio ×2, Unifonic ×2) set empty in Infisical dev/staging/prod and synced to Encore; `sync-to-encore.sh` now syncs empty values; 24 other missing names added empty.
- [x] Staging + prod backend deployed (prod for the first time); staging demo seed ran.
- [x] DMARC, Better Stack monitors + `status.academorix.com`, Sentry projects + DSNs in Infisical/EAS/Encore.
- [x] In-app account deletion (#43), emails + server in Russian (#39, #40), pilot agreement v1.0 + company facts (#45).
- [x] Play Console app `app.academorix.mobile`; service account for submissions; 7 of 10 App content declarations (privacy policy, ads, government, financial, health, advertising ID, content rating Everyone/PEGI 3).
- [x] Console: roomier sidebar + settings footer no longer overlaps (#47); spinner on every pending button (#48); CSS brace fix (#49); every module on in staging (#50); academy brand applied before entering the console (#51); regions "turn on" fix + audit of scope-less events + table row corners (#52); brand-kit Arabic fonts (#53); 9 missing audit actions + coverage test (#54); drafts restore at the saved step, per tenant × user (#55); searchable select-style pickers (#56); realtime tables via `record-changed` + `/live/changes` (#57); academy-less sign-in resumes trial sign-up (#58); page + field help on Seasons / Regions / Structure (#59); discard-changes prompt on 31 more sheets/drawers (#60).
- [x] Email logo: landing redeployed, `academorix.com/brand/email/*` serve again.
- [x] CI ↔ Infisical: all 28 `/ci` secrets present in staging + prod; OIDC identity `github-ci` logs in from figentra CI (vault step green in all 8 Verify jobs).

---

## 3. Feedback from 4–10 October — open

### Console (web)

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| 3.1 | **Translate the whole console** (≈4,000 hard-coded strings): 9 of 10 batch fragments written in `.claude/worktrees/i18n` — merge fragments, finish `ops` batch, Arabic + Russian review, put every clean folder under the i18n checker | P1 | C | [x] #9 |
| 3.2 | Settings framework page bodies ("Manage seasons", "Registration defaults", …) still English in AR/RU | P1 | C | [~] #42 (console i18n pass; a few template-literal / enum-map strings remain) |
| 3.3 | **File uploads everywhere:** `useFileUpload` + `<FileDropzone>` (HeroUI Pro drop-zone) built in `.claude/worktrees/uploads` (uncommitted); wire 19 surfaces (registration documents step, Documents & Media, branding logos, academy logo, staff photos/credentials, athlete/pickup photos, incidents, medical, expense receipts, message attachments, marketing images, facilities, competition, Studio, imports, support, refund evidence) | P1 | C | [~] wave 1 done #8 (5 surfaces + staff photo); the remaining surfaces stay open (see X.28, X.66) |
| 3.4 | Public assets: academy logo is shown before sign-in and in emails, but the files service is private-only → decide public "brand-assets" purpose/bucket | P1 | Y decide → C | [ ] |
| 3.5 | Virus scanner is a placeholder (every file "clean") — pick a provider | P0 | Y decide → C | [~] #51 merged; left (Y): owner steps OWNER-ACTIONS.md §5; code done, `feat/files-malware-scan` (ADR 0004: GuardDuty via scan-staging bucket); owner: `OWNER-ACTIONS.md` §5 (buckets, GuardDuty, IAM user, `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey`) |
| 3.6 | **Subdomains:** pick `elite.console.academorix.com` (rec., needs Cloudflare Advanced Certificate ~$10/mo) vs `elite.academorix.com` vs `.app`; then switch `workspace-host.ts`, wildcard DNS + Worker route, sign-in page uses the bootstrap `academy` branding (server already returns it) | P1 | Y decide → C | [~] #66: sign-in branding from the bootstrap payload; subdomain choice + wildcard DNS still open (Y); (BL 3.14) |
| 3.7 | Dynamic branding: verify end to end on staging (change Elite colour → console, app, emails) | P2 | C | [ ] |
| 3.8 | Field-level info popovers on every critical field (template exists from #59; list the fields, then GLM fills content) | P2 | C → G | [x] #30 (90 critical fields) |
| 3.9 | Page help drawer on every page (3 done) | P2 | G | [x] #30 (+ Marketing → Automations added at merge) |
| 3.10 | Realtime: add `record-changed` publish to the remaining services (pilot: tenancy, athletes, scheduling) | P2 | G | [ ] |
| 3.11 | Every button that starts a request must pass `isPending` (spinner CSS is global since #48; audit callers) | P2 | G | [x] #28 |
| 3.12 | Coach Studio (staging) and other non-pilot modules: smoke each page, list what is not wired to a backend | P1 | C | [x] #7 (docs/audits/console-wiring.md) |
| 3.13 | Import errors: say the accepted birth-date range ("U10 Boys accepts 2017-01-01 – 2018-12-31") and offer "use the right age group" | P2 | C | [x] #28 (fix button now on the shared ImportDrawer) |
| 3.14 | Create-flow leftovers: "Picked up where you left off" / "Start over" / "Step x of y" not translated; season create idempotency key regenerates on refresh | P2 | C | [x] #9 |
| 3.15 | Drafts: verify restore on staging (refresh on step 3 / Review) | P2 | C | [x] #28 (tests); staging check open |

#### Console UI/UX polish (2026-10-10 review)

| # | Task | P | Owner | Status |
| --- | --- | --- | --- | --- |
| U.1 | **Auth + onboarding pages loaded behind the dashboard's table skeleton** (full-width rows on a blank page): they now use a centred spinner; every loading fallback fades in after 300 ms so fast loads show nothing | P1 | C | [x] #3 |
| U.2 | **Skeletons shaped like the page.** One `RowsSkeleton` (avatar + bar rows) is used 234 times, also on dashboards, detail pages, profile and settings forms (coach dashboard, season detail, my profile, order detail, plan, users & access …). Add `KpiSkeleton`, `DetailSkeleton`, `FormSkeleton` and use the one that matches each page | P2 | C → G | [x] #23 |
| U.3 | Loading labels are hard-coded English (`label="Loading"`, "Loading teams", ~100 places) — screen readers in AR/RU hear English; move to `t("console.common.loading…")` (fold into 3.1) | P2 | G | [x] #9 |
| U.4 | Lazy chunks: prefetch the sign-in / dashboard chunks on idle (or on link hover) so first navigation doesn't wait on a network round trip | P3 | C | [x] #23 |
| U.5 | Branded loading: the session spinner (`Loading the console`) shows before the academy theme loads — show the academy logo / brand colour once `/bootstrap` answers (ties to 3.6, 3.7) | P3 | C | [x] #23 |
| U.6 | Pages that render `ComingSoon` / `PlannedModulePage` — **implement, never hide** (owner 2026-10-10): each gets its real screen on a real backend; rows in §9 | P1 | C | [x] #31 |
| U.7 | Empty states: every list has an illustrated empty state with a primary action (audit pages that show a bare "No results") | P2 | G | [x] #38 |
| U.8 | Error states: a failed query shows the `ApiError` message + Retry inline instead of an endless skeleton (audit queries with no `isError` branch) | P1 | G | [x] #10 |
| U.9 | Mobile web (≤ 640 px): tables scroll horizontally inside their card, sheets go full height, sidebar becomes a drawer — smoke each top-level page at 375 px | P2 | C | [~] #25 (phone sheets for nav/account/prefs); tables → cards still open |
| U.10 | RTL pass (Arabic): icons that point (arrows, chevrons) mirror, number/date alignment, sidebar collapse side — screenshot every top-level page in `ar` | P2 | C | [x] #42 (check-rtl rules + fixes) |
| U.11 | Dark mode pass: contrast of muted text, chart colours and table row hover on every top-level page | P3 | C | [x] #21 |
| U.12 | Earlier feedback, done — keep as regression checks: sidebar spacing / user menu / collapse (#47), button spinners (#48, see 3.11), table row corners, searchable dropdowns, unsaved-change prompt on sheets, Arabic brand fonts, help popovers (#59) | — | C | [x] |

### Mobile

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| M.1 | Android local build failed: broken NDK 27.0.12077973 (replaced) → re-run `eas build --platform android --profile production --local`, upload `.aab` to Play Internal testing | P0 | Y | [ ] |
| M.2 | iOS production build → attach to 1.0.0 → Add for Review | P0 | Y | [ ] |
| M.3 | Play Console: save sign-in details (type the review password), then Target audience (ages 6–8 → 18+, Families policy) and Data safety | P0 | Y → C | [ ] |
| M.4 | Public account-deletion page `academorix.com/legal/delete-account` (EN/AR) — required by Play Data safety | P0 | C | [x] #5 |
| M.5 | Block `com.google.android.gms.permission.AD_ID` in `app.json` (matches "no advertising ID" declaration) | P1 | C | [x] #4 |
| M.6 | Play store graphics: icon 512, feature graphic 1024×500, phone + 7"/10" tablet screenshots | P1 | C | [~] #6 icon + feature graphic; screenshots need the app on a device |
| M.7 | Families policy check for SDKs (PostHog, Sentry) since target audience includes under-13 | P1 | C | [ ] |
| M.8 | FCM V1 key (push on Android) | P1 | Y | [ ] (BL 4.4) |
| M.9 | Delete the Play drafts `com.academorix.app`, `com.academorix.coach` | P3 | Y | [ ] |
| M.10 | Sentry in the app (sentry-wiring brief ran, 15 files uncommitted in `.claude/worktrees/glm-sentry-wiring`) | P1 | C | [x] prefs-sync |

### Landing (web)

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| W.1 | Russian landing (`landing-ru` GLM run failed: 12 content files untranslated; 42 dirty files in its worktree) | P2 | C/G | [x] #12 |
| W.2 | "Pending legal review" banner on the Arabic legal pages | P1 | C | [x] (done — verified 2026-10-15) |
| W.3 | Email wordmark as a public PNG of the full wordmark (only the icon PNGs are public today) | P3 | C | [ ] |

### Backend

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| B.1 | 7 stale `encore test` tests (locales incl. ru, rate-limit retryAfter, studio collaboration/sync, level changes, member payload locale) — GLM 050.1 says fixed on figentra main; confirm green in CI | P1 | C | [~] |
| B.2 | Audit: confirm no `audit-append` errors remain on staging/prod after #52/#54 | P1 | C | [ ] |
| B.3 | Expand `services/platform/audit/catalog-coverage.test.ts`-style guards to other catalogues (permissions, flags) | P3 | C | [ ] |

---

## 4. Athlete onboarding — invite the family (design done 2026-10-04)

Full plan: workflow `athlete-invite-flow-design` result (to be written to `docs/specs/052-athlete-invite/plan.md`).

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| 4.1 | **Security fix first:** `identity.createUser` sets `emailVerified=true` on a staff-typed email and `afterGuardianLinked` grants access at once → a typo gives a stranger access to a child. Grant nothing until the invitee proves the email (OTP) | P0 | C | [x] #11 + #18 |
| 4.2 | Quick-add mode in register flow; `guardian_links.status` (`pending_claim`/`pending_confirmation`/`active`/`suspended`); `family_invites` table; access honours `active` only | P1 | C | [ ] |
| 4.3 | `/join/:token` (web + universal link `app/join/[token].tsx`), email OTP, `/people/invites/mine`, accept (claims all siblings), "This isn't me", new-guardian alert | P1 | C | [ ] |
| 4.4 | Family checklist screen per child (before first session / within 14 days / optional), reminders as one digest | P1 | C | [ ] |
| 4.5 | Adult athlete (18+) path: `athlete_self` invite, L1 verification on accept, staff ID-document review → Verified | P1 | C | [ ] |
| 4.6 | Staff tracker: onboarding chip, "Families to chase" widget, resend / revoke / change email / suspend link / paper-form mode | P2 | C | [ ] |
| 4.7 | Owner decisions: token lifetime (7 days rec.), invite channels (email first; SMS/WhatsApp later), DOB check as tenant option, co-guardian needs staff approval, age for a child's own login | P1 | Y | [ ] |

## 4b. Walkthroughs, mobile staff mode, app polish (owner decision 2026-10-10)

Inspired by SportEasy's onboarding (story slides per feature, permission priming, post-create checklist). Own illustrations from our real screens — never stock photos; no in-app paywall (academies pay on the web).

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| 5.1 | **Spec 053 — walkthrough stories.** One content model (title, body, illustration, CTA, roles, module, locale en/ar/ru) defined once as data; native player on mobile (3–4 slides, progress bars, auto-advance ~5 s, hold to pause, swipe, Skip, last slide = real action) and a carousel dialog on the console | P1 | C | [x] #39 (console dialog) + #34 (mobile player) |
| 5.2 | Console: story on first visit of each main section, per role + module (hidden when the plan lacks the module); **info / replay icon next to every page title** opens it, then links to the page help drawer (3.9). Reuse the sign-in carousel (`components/auth` Carousel, `SLIDE_INTERVAL_MS`) | P1 | C | [x] #39 |
| 5.3 | Mobile: story on first open of each main tab (Home, Schedule, Athletes, Messages, Me) per persona | P1 | C | [x] |
| 5.4 | "Seen" stored server-side per user (Member Config / preferences), not per device; Settings → "Replay tours" | P2 | C | [x] #39 + #34 (mobile hooks in tours-device) |
| 5.5 | Notification permission priming screen on mobile before the iOS / Android system prompt (one shot on iOS) | P1 | C | [x] |
| 5.6 | Story content for ~18 console sections and 5 mobile tabs per role (GLM drafts from the spec, owner reviews, ar/ru translated) | P2 | G → Y | [x] #39 (24 console stories) + #34 (14 mobile) |
| 5.7 | **Spec 054 — mobile staff mode** (after §4): owner / admin / branch manager get today's overview, approvals, alerts, messages, athlete lookup, take payment, incidents; front desk gets check-in + pickup scanner, take payment, register athlete, today's sessions; finance / medical get alerts + approve expense / record clearance. Everything else = "Open in console" deep link to the same record. Console keeps all staff roles; families + athletes stay mobile-only | P1 | C | [ ] |
| 5.8 | Mobile polish: soft "verify your email" screen with Skip (ties to 4.1), share-your-academy-link sheet (ties to `/join/:token`, 4.3), first-run checklist on mobile (spec 045 journeys) | P2 | C | [x] |
| 5.9 | Story analytics: catalogued PostHog events (story shown / completed / skipped / CTA tapped, no personal data) to see which tours help | P3 | C | [ ] (mobile story events catalogued and emitted; console events pending) |
| 5.10 | "Explore with sample data" for a new academy (switchable demo teams/sessions, one click to clear) so the first look isn't empty | P2 | C | [ ] |
| 5.11 | "What's new" sheet in console + app fed from the changelog, once per release | P3 | C | [ ] |
| 5.12 | WhatsApp as an invite / reminder channel (most GCC families live there) — owner approved 2026-10-10 (4.7 channel: email + WhatsApp); needs a WhatsApp Business provider account | P2 | Y account → C | [ ] |
| 5.13 | Offline attendance for coaches: mutation queue with idempotency keys, sends when the connection returns, conflicts shown for review (no sync engine, R16) | P1 | C | [ ] |
| 5.14 | Tablet front-desk kiosk: full-screen check-in / pickup scanner, locked to the front-desk role, auto sign-out (part of spec 054) | P2 | C | [ ] |
| 5.15 | **Spec 055 — academy community** (owner idea 2026-10-10): academy-scoped feed (posts, photos, clips, reactions, comments, emoji picker), 24 h stories (match highlights), live match streaming with live comments/reactions. Academy members only, never public; media of a child only with the guardian's photo consent; staff posts, guardians/adult athletes comment; no child-to-child or adult-to-child DMs outside messaging's safeguarding rules; report / block / moderation queue (App Store 1.2); Play content rating + Families policy answers change (UGC = yes). Needs architecture-guardian ADRs: streaming provider (e.g. Mux / AWS IVS — Cloudflare R2 and storage SDKs are off the list), video storage, emoji-picker + video-player dependencies (not in HeroUI Native Pro) | P2 | C → Y | [ ] |


---

## 5. Canonical console plan (spec 051) — phase tracker

Source of truth for each task: `docs/specs/051-console-canonical-ux-ia/tasks.md` (statuses copied
2026-10-10). The plan's governing rule: **reuse HeroUI/HeroUI Pro and existing Academorix primitives
first (§12, §98); never invent a pattern per page.**

### Phase 1 — Foundation (§3–§18, §81–§85)

- [x] 1.1–1.4 Preferences (density, sidebar, date/time format, timezone, language in the header) — §4–§5
- [x] 1.5 Sidebar preference + ⌘B — §3.2 · rail tooltip audit: `platform-rail.spec.ts` (hover tooltips pass; keyboard-focus tooltip is a known gap, see TESTING.md)
- [x] 1.6 Breadcrumbs — §4
- [x] 1.7 Command center (Recent, Create, Commands, Help, Shortcuts) — §6 · "Search" group waits for 2.4
- [x] 1.8 Nav page kinds + create entries — §2 (GLM)
- [x] 1.9 Density tokens — §14
- [x] 1.10 `ResourceTable` (page sizes 10/20/50/100, resize, reorder, memory, saved views) — §9, §94
- [x] 1.11 Status semantics (`platform/status.tsx`) — §11 (GLM)
- [x] 1.12 Errors (9 categories), error / empty states — §83–§84
- [x] 1.13 `notify` (toast policy) — §82
- [x] 1.14 Page header + KPI group — §8
- [x] 1.15 `check-platform` ratchet (no new toast/table/hex outside the platform) — §98
- [~] 1.16 Platform e2e — runnable against `encore run` + seed (`pnpm --filter @academorix/e2e e2e:platform`); `platform-a11y.spec.ts` (axe, light/dark × ltr/rtl) and `platform-rail.spec.ts` green; `platform.spec.ts` stays red until X.1–X.10 (shell, header, tables) merge
- [ ] 1.17 Phase 1 gate: `pnpm verify`, e2e green, checklist, screenshots light/dark/RTL/phone — C + Y sign-off
- [ ] Drawer stack audit against §15–§16 (back, tabs/steps, widths sm–full, Escape, unsaved-change) — partly covered by #60
- [ ] Forms per §18 (searchable selects done #56; server-error mapping, preserved input audit)
- [ ] Theme radius review against brand (§14) · dark-mode surface hierarchy (§81)
- [ ] Mobile/responsive rules (§85): filters as sheet, tables → cards, sticky primary actions

### Phase 2 — Core academy operations (§19–§25, §56 for these domains)

- [x] 2.1 Canonical routes + legacy redirects per §88 (`/academy/*`, `/people/*`, `/teams/*`, `/enrollment/*`, `/schedule/*`, `/attendance/*`) · #43 merged (one map `lib/legacy-routes.ts`, `/schedule/events/:id`)
- [~] 2.2 Migrate 14 hand-built tables to `ResourceTable`/`SummaryTable` (GLM, briefs 2.2-tables-1..7)
- [~] 2.3 `toast` → `notify` (95 files; GLM, briefs 2.3-notify-1..6)
- [ ] 2.4 Global entity search (read model + `search.query`, grants-aware) + ⌘K Search group — §93
- [ ] 2.5 Dashboard Studio (widget registry, layout persistence, Overview on it) — §7
- [ ] 2.6 People 360 frame (athlete / guardian / staff / coach), Activity + Documents capabilities — §20–§25, §19
- [ ] 2.7 Reusable import stepper (Upload → Map → Validate → Confirm → Complete) — §17
- [ ] 2.8 Check-in & credentials page under Attendance
- [ ] 2.9 Phase 2 gate
- [ ] Guardians show explicit relationships, never "Guardian 1/2" — §22

### Phase 3 — Coach and athlete operations (§26–§44, §70–§77)

- [ ] 3.1 Studio audit vs §70–§77 (document model, tools, timeline/playback, collaboration, context menus, export PDF/PNG/SVG, AI proposals) → own task list
- [ ] 3.2 Development as a first-class domain: Overview, Assessments, Skills (technical/tactical/physical/mental), Progress with direction, Goals, Awards vs Certificates — §26–§35
- [ ] Team Load provider-neutral (Footbar is one provider) — §31
- [ ] Pathways & scouting with explanations — §32
- [ ] 3.3 Health: Ratios & pickup under the domain (move from `/settings/safeguarding`); medical never exposed by ordinary profile access — §36–§43
- [ ] 3.4 Competition operations workspace — §44
- [ ] 3.5 Canonical routes + Phase 3 gate
- [ ] MorphButton / SwipeableRow (GLM failed: the briefed MorphButton API doesn't exist in HeroUI Native Pro) — rewrite briefs

### Phase 4 — Finance, Commerce, Front Desk (§45–§50)

- [ ] Finance Overview as first entry; invoice EN/AR PDF; expenses with drop-zones (see 3.3); real payroll — §45
- [ ] Order drawer wider with product image, variants, fulfilment — §46
- [ ] 4.1 Wallet split customer vs merchant; Academorix Pay; discounts/promo engine not tied to one flow — §47–§49
- [ ] Front Desk as POS workspace (check-in/out, QR, cashier open/close, receipts) — §50
- [ ] 4.2 Canonical routes + Phase 4 gate

### Phase 5 — Communication & Marketing (§51–§55)

- [ ] Messaging platform (conversations, typing, read state, realtime, attachments, mentions, search) — §51
- [ ] 5.1 Notification templates at scale (search/filter/channel/version/preview); global behaviour in Settings — §52
- [ ] Campaign workflow (draft → audience → channel → language → content → validation → schedule → send → analytics) — §53
- [ ] Email templates stored as versioned schema rendered with React Email (never executable components in the DB) — §54
- [ ] Providers configured once in Settings → Integrations; Marketing consumes them — §55, §67
- [ ] 5.2 Canonical routes + Phase 5 gate

### Phase 6 — Intelligence and control plane (§56–§69, §78–§80)

- [ ] 6.1 Reports & Exports: overview / catalog / saved / scheduled / exports — §56
- [ ] 6.2 Settings control plane gaps: domains & workspace (§63), developer tools / JSON inspector (§66), app directory (§67), tenant CMS (§68), calendar & sync (§69), subscription & billing merged (§62), security sessions/devices (§64), audit viewer with code view (§65)
- [ ] 6.3 Shared + default saved views with permissions (backend) — §94
- [ ] 6.4 Realtime event layer (#57 is the start), journey engine (§78), OCR service (§79) — each starts with an ADR
- [ ] 6.5 Mobile parity review for every domain touched in phases 2–5
- [ ] 6.6 Final gate: `check-platform` in error mode, empty allow-list
- [ ] Permissions as `domain.resource.action` (§91); permission-aware nav (§92)
- [ ] Performance: route/domain code splitting, virtualised tables, Studio isolated from normal pages — §97

### Definition of done (every screen, §99–§100)

Route · permissions · loading/empty/error · responsive · a11y · theme + dark · keyboard · i18n
(en/ar/ru) · API through `@academorix/api` · activity/audit where relevant · reused primitives · tests.

---

## 6. Backlog carry-over (`docs/BACKLOG.md`, still open)

**Launch blockers**
- [ ] BL 1.1 Backups + PITR, one restore tested on staging — P0 · Y + C
- [ ] BL 1.4 Staging smoke + e2e journeys green (EN + AR, desktop + phone) — P0 · C (feeds 1.2)
- [ ] BL 1.5 Prove the prod console bundle makes no fixture calls — P0 · C
- [ ] BL 1.6 Tenant isolation tests green for every table; RLS FORCE verified on staging DB — P0 · C (feeds 1.2)
- [ ] BL 1.7 13 RLS-only statements (tenancy ×9, commerce ×1, people ×3) — P0 · G → C
- [ ] BL 1.8 Rate limits on every public endpoint — P0 · C
- [ ] BL 1.9 UAE lawyer review of terms/privacy/cookies/DPA (or pilot on drafts + signed pilot agreement) — P0 · Y + 3rd
- [~] BL 1.12 Operator console 2FA — no longer always true: `operatorFactorSatisfied` now requires the sign-in's `secondFactor` (`services/lib/support-access.ts:116`, stamped in `identity/better-auth.ts:147`); left: prove on staging that an operator without TOTP / passkey is refused (L.7) — P0 · C
- [ ] BL 1.13 Production provider secrets (Stripe, Google, Microsoft, Apple, Footbar, Resend prod, Twilio/Unifonic, Intercom) — P0/P1 · Y
- [ ] BL 1.14 `SECRETS-NEEDED.txt` drift — P1 · C

**Backend**
- [ ] BL 2.1 Sample-data engine is a stub — P1
- [ ] BL 2.2 Stripe Connect beyond the skeleton (Express onboarding, payouts, disputes, live refunds, PaymentSheet + Apple/Google Pay) — P1
- [ ] BL 2.3 Academorix subscription billing (dunning, proration, trial reminders, read-only after day 15) — P1
- [ ] BL 2.4 Staff invites (client contract, console UI, acceptance) — P1
- [ ] BL 2.5 Security: `/identity/me/security`, factor requirement, policy editor, 2FA grace — P1
- [ ] BL 2.6 DSAR export, tenant erasure, retention jobs — P1
- [ ] BL 2.14 Enrollment notifications + public registration page `/register/<academy>` — P1
- [ ] BL 2.16 Coach scoping on console reads; iam grants API — P1
- [ ] BL 2.23 Test gaps (person-registry migrations, presence/studio-sync isolation, wiring tests) — P1 · G
- [ ] BL 2.25 Cash payment: console says receipt optional, API rejects empty — P1
- [ ] BL 2.7–2.13, 2.15, 2.17–2.22, 2.24, 2.26 — P2/P3 (see BACKLOG)

**Console**
- [~] BL 3.1 **Implement, never hide** the fake Settings controls (Billing, Custom domain, Security, Data & privacy, API keys, ID formats) — P1 · lane unready-settings · rows in §9 · #41 merged; 2FA enforcement done (feat/auth-launch-hardening: authHandler empties grants after grace, console gate + banner; mobile screen left to the mobile lane); left: webhooks, custom-domain TLS, Academorix invoices (BL 2.3), full DSAR export (BL 2.6)
  - settings-controls: invites, Stripe Connect, units + document numbers, billing, privacy (DSAR), custom domains, API keys built; Security policy now enforced for password / session keys (identity reads the settings framework). Remains: factor requirement enforcement (L.37), webhooks, host → tenant resolution + edge TLS for custom domains, Academorix invoice automation (BL 2.3)
- [ ] BL 3.2 Onboarding seams (localStorage-only prefs, branding step, `useSecurityStatus`) — P1
- [~] BL 3.4 Loading/error/empty, pagination, conflict UI under real latency — P1 · #38 merged (empty/error/stale states); pagination under real latency open
- [x] BL 3.6 RTL CI check; English-locked formatters — P1 · #42 merged (check-rtl)
- [ ] BL 3.10 Full click-through QA at desktop + 375 px — P1
- [ ] BL 3.5, 3.7–3.9, 3.11–3.13 — P2/P3

**Mobile**
- [ ] BL 4.1–4.3 Security enrolment screens, passkeys, `apple-app-site-association` + `assetlinks.json` — P1
- [ ] BL 4.6 Arabic screenshots re-capture after RTL/i18n merges — P1
- [ ] BL 4.11 Maestro flows green against staging — P1
- [ ] BL 4.12 Device QA (personas, VoiceOver, dynamic type, Arabic/RTL, biometric re-auth) — P1 · Y + C
- [ ] BL 4.16 `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (prod), `EXPO_PUBLIC_POSTHOG_KEY` — P1 · Y
- [ ] BL 4.9 Apple team transfer to Figentra — P2 · Y
- [ ] BL 4.10, 4.13–4.15 — P2/P3

**Landing / Sanity**
- [ ] BL 5.1 Sanity imports in order — P0 · Y + C
- [ ] BL 5.2 Revoke the two old Sanity tokens — P0 · Y
- [~] BL 5.4 Pricing copy = 15-day trial + AED 249/449/799/2,500+ — code done 2026-10-04 (0 pricing TODOs left in `apps/web` / `apps/studio`); left: live Sanity pricing re-import (L.10, L.16) — P0 · C
- [ ] BL 5.3, 5.6–5.8 — P1

**Infra / security / compliance**
- [ ] BL 6.1 Production region (Encore Cloud vs AWS me-central-1) — P1 · Y
- [ ] BL 6.4 CI gates as failing gates (audit, secrets doctor, licences, Lighthouse/axe, i18n) — P2
- [ ] BL 7.1 Child-data DPIA, PDPL review, sub-processors, DPA — P1 · Y + DPO
- [ ] BL 7.3 Data residency; person registry stays off until decided — P1 · Y
- [ ] BL 7.6 DPO decisions (breach check, `front_desk` role, grant durations, retention floors) — P1 · Y
- [ ] BL 7.8 Guardian consent for photos of minors — P1 · Y
- [ ] BL 7.2, 7.4, 7.5, 7.7 — P2

---

## 7. `INTEGRATION(…)` seams in code (grep `INTEGRATION(`)

| Seam | Where | What's left |
|---|---|---|
| 042 member config | `console/lib/theme-sync.tsx`, `console/lib/auth-branding.ts`, `console/settings/registry.ts`, `branding-page.tsx`, `mobile/lib/theme-runtime.tsx`, `mobile/lib/theme-store.ts` | read theme/appearance from `useMyConfig()`; sign-in branding from bootstrap `academy`; branding plan flag later |
| 043 theming | `console/auth/auth-frame.tsx`, `onboarding/integrations.ts` | theme provider on auth pages; per-user preset + academy theme writes via 049 |
| 044 security | `onboarding/integrations.ts`, `mobile/app/onboarding.tsx`, `mobile/app/sign-in.tsx` | factor status/requirement, enrolment screens |
| 045 onboarding | `console/appearance/appearance-editor.tsx`, `mobile/appearance/appearance-editor.tsx` | personal journey's appearance step |
| 049 settings | `branding-page.tsx`, `onboarding/integrations.ts`, `mobile/app/onboarding.tsx`, `mobile/lib/support-chat.ts` | user/tenant scope keys (`appearance.*`, `branding.theme`, `support.chat.mobile`) |
| 051 | `console/dashboard/datetime.ts` | "academy" timezone from the tenancy region |
| files | `console/appearance/brand-logo.tsx` | `fil_…` logo refs → signed URLs (see 3.3, 3.4) |
| error tracker | `mobile/lib/appearance.ts` | Sentry in the app (M.10) |

---

## 8. Owner decisions (blocking)

Owner instruction 2026-10-11: "apply all recommendations". Steps for everything only the owner can
do (accounts, keys, billing, counsel) are in **`docs/OWNER-ACTIONS.md`**; its §16 holds the full
wording of each decision.

| # | Decision | Status |
|---|---|---|
| 1 | Subdomain host (3.6): `<slug>.console.academorix.com` + Advanced Certificate | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 2 | Public brand assets (3.4): separate public `brand-assets` bucket, logos / brand images only | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 3 | Virus scan (3.5): GuardDuty Malware Protection for S3 via scan-staging buckets, eu-west-1 (OWNER-ACTIONS §5; `care-files` is Encore-managed, so not attachable directly) | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 4 | Invite defaults (4.7): 7-day token, email + WhatsApp, DOB check on by default, co-guardian needs staff approval, own login from 13 | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 5 | Residency (BL 6.1, 7.3): pilot on Encore Cloud EU (Ireland), disclosed truthfully; move to own-AWS me-central-1 before first KSA customer / GA; registry off until then | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 6 | Brand override depth (043 Q1): academy-level logo, colours (contrast-checked), curated fonts, email header; no custom CSS, no per-branch | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 7 | Collaboration phasing (047 Q1): phase 1 presence + Live Boards; comments / mentions phase 2 | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 8 | Marketing (048): managed by default with prepaid credits, BYO SMS optional, one shared WABA at launch | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 9 | Sessions + 2FA (044): 30-day max; 2FA for owner, admin, finance, medical, DSL, operators; 14-day grace | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 10 | Founding offer ends 2026-12-31 or at 10 academies; referral = 1 month free both sides | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 11 | Help centre at `academorix.com/help` (landing Worker) | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 12 | Maps: native maps on mobile, MapLibre + MapTiler in the console | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 13 | AI inference: Bedrock eu-west-1 (EU profiles); per-academy hard cap, USD 500/month platform budget in pilot | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 14 | **AI entry points** (S.36, S.39, S.55, S.91): **implement all** — build the AI engine before launch (wave B lane `ai-engine`, BL 2.22, DPO review) | [x] decided by owner 2026-10-11 ("implement all") |
| 15 | Household balance: every linked guardian sees the child's invoices + balance; only the payer pays / sees payment methods; custody-restricted guardians see no money | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |
| 16 | Academorix subscription billing (BL 2.3, S.10): Stripe Billing on the platform account, AED plan prices, 15-day trial | [x] recommended — accepted by owner 2026-10-11 ('apply all recommendations') |

---

## 9. Stubs, placeholders and TODOs — implement all (owner decision 2026-10-10)

Sweep of `apps/`, `services/`, `packages/` on 2026-10-10 (markers, "coming soon", no-op
controls, device-only prefs, constant answers, fixture paths, skipped tests) plus
`docs/audits/console-wiring.md`, `docs/audits/api-findings-2026-10-10.md`, BACKLOG, PENDING-TASKS,
spec 051 tasks and §7. **Rule: implement, never hide** — "done" is the real feature on a real
backend, not a flag that keeps it out of sight. Where a row is already tracked elsewhere it
points there (X.n = §10, BL = §6) instead of duplicating it. `[~]` = a running `ui-ux-sweep`
lane covers it (unready-pages, unready-settings, api-5xx, api-validation, api-isolation).

Clean (checked, nothing to do): no fixture adapter left in `packages/academorix/api` (every contract method
has an HTTP route); no `APIError.unimplemented` / "not implemented"; all 21 CronJob handlers do
work; no Subscription handler only logs; Stripe fake provider refuses outside local/test
(`commerce/stripe.ts:359`); operator second factor fails closed (`lib/support-access.ts:116`);
no pricing TODO left in `apps/web` / `apps/studio`; no lorem ipsum; landing forms really submit.

### 9A. Console (`apps/console/src`)

| # | Where | What is fake / missing | Done means | P | Owner | Status |
|---|---|---|---|---|---|---|
| S.1 | `packages/academorix/api/src/flags.ts` (25 × `pilot: false`) → `route-gate.tsx:37`, `lib/modules.ts` | 25 modules show "Coming soon" in production: bookings, staff, coaches, globalIds, trials, privateSessions, attendanceAnalytics, performance, pathways, awards, wearables, studio, competition, medicalRecords, safeguarding, raiseConcern, credentials, accessLog, expenses, payroll, financeOps, messages, marketing, reports, frontDesk | each module smoke-tested on staging (wiring audit says the code is wired) and `pilot: true`; the production "Coming soon" route never renders | P0 | C | [~] unready-pages |
| S.2 | `marketing/automations-view.tsx:12`, `nav.ts:891` | `/marketing/automations` is `<ComingSoon>`; no API designed; only nav entry with status `soon` | automations builder (trigger → audience → message → schedule) on a `services/comms/marketing` API | P1 | C | [x] unready-pages — `/marketing/automations` list + editor drawer on `GET/POST/PATCH /marketing/automations`, `PUT …/status`; dispatcher enrols joiners and sends through the campaign pipeline (`2_automations.up.sql`, RLS ENABLE + FORCE, isolation + e2e tests) |
| S.3 | `routes/planned.tsx`, `planned-module.tsx:27,63`, `catalog.ts` (45 entries) | catch-all `PlannedModulePage`: hard-coded empty list, no-op `refetch`, "Add" button with no `onPress` | delete the scaffold + catalog once every nav href has its route (true today); unknown paths → "Page not found" | P2 | C | [x] unready-pages — scaffold + catalog deleted; `*` renders `NotFoundRoute` (i18n) |
| S.4 | `nav.ts:95,113,122,185,375,427,436` | nav items with status `partial`: structure, seasons, sports, coaches, check-in, progress, assessments | every gated action on those pages wired (S.6–S.8), status removed | P1 | C | [ ] |
| S.5 | `/people/links`; `person-registry` missing from `DEFAULT_HTTP_SERVICES` (`http/routes.ts:89`); `lib/env-config.ts:121` `PERSON_REGISTRY_ENABLED = false` | Global ID links reject with `NotAvailableError` | after the residency decision (L.36): service on, client mapped, page live | P1 | Y → C | [!] N2 · X.34 |
| S.6 | `teams-view.tsx:72-95,246` | bulk Assign coach / Message families / Archive gated "available in M3/M10"; team Edit has no `onPress` | each calls a team mutation; Edit opens a saving drawer | P1 | C | [x] #55; console-stubs |
| S.7 | `staff-view.tsx:159-162,196` | bulk Message / Assign team / Request documents gated, no handler; staff Edit has no `onPress` | wired to mutations; Edit saves | P1 | C | [x] #55; console-stubs |
| S.8 | `athletes-view.tsx:443` | bulk "Message guardians" has no handler | sends through messaging | P1 | C | [x] #55; console-stubs |
| S.9 | `settings/users-access-page.tsx:254` | Invite card is a `ComingSoonCard` ("email invites arrive in a later release") although `POST /iam/invites` exists | invite flow from Settings → Users (L.23, BL 2.4) | P1 | C | [x] feat/settings-controls-built |
| S.10 | `settings/specs.tsx:175` → `spec-page.tsx:71` | `/settings/billing` whole page "Coming soon" | Academorix subscription billing page: plan, invoices, payment method, change plan (BL 2.3) | P1 | C | [x] #48; feat/settings-controls-built + feat/stripe-connect-billing — subscription (Stripe Billing), invoices (hosted + PDF), card via Stripe portal, plan change monthly / yearly with proration |
| S.11 | `settings/specs.tsx:215` | `/settings/privacy` whole page "Coming soon" | retention, DSAR export, consent policy on real endpoints (BL 2.6) | P1 | C | [~] feat/settings-controls-built — retention, DSAR export (people data), consents; cross-service export + tenant erasure remain (BL 2.6) |
| S.12 | `settings/specs.tsx:200` | custom domain card "Coming soon" | custom domain: add, DNS check, certificate, status (3.6, X.69) | P1 | C | [~] feat/settings-controls-built — add, TXT + CNAME check, status, remove (any academy may add a pending host; only one verifies it). "Verified" means DNS ownership + routing only — the domain does not serve the workspace yet. Remaining: host → tenant resolution for custom domains (`workspace-host.ts` parses only `<slug>.CONSOLE_APEX`; needs a public verified-host lookup) and the TLS certificate at the edge (Cloudflare for SaaS + token, owner) |
| S.13 | `settings/specs.tsx:244` | API keys / webhooks card "Coming soon" | API keys (create, scope, revoke, last used) + webhook endpoints, audited | P1 | C | [~] feat/settings-controls-built — API keys (hashed, shown once, read / write, revoke, last used, audited); webhook endpoints remain |
| S.14 | `settings/specs.tsx:292` | Payments → Stripe Connect row value is "Coming soon" | live Connect status + onboarding link (X.55) | P0 | C | [x] feat/settings-controls-built; merchant wallet + payouts cards: feat/stripe-connect-billing |
| S.15 | `settings/general-page.tsx:231` | "Units & ID formats" is a `ComingSoonCard` | units + ID format settings saved and applied (X.46) | P1 | C | [x] feat/settings-controls-built — `units.system` applied to wearable metrics; document-number prefixes editable |
| S.16 | `settings/specs.tsx:208` | dead `security.comingSoon` spec (route goes to `FrameworkSettings`) | remove the dead spec data | P3 | C | [x] feat/settings-controls-built |
| S.17 | `settings/organization-page.tsx:42` | "Create academy" is a drawer stub | create academy under an organization end to end (BL 2.12) | P2 | C | [x] feat/settings-controls-built — already wired (`POST /signup/academy`); stale comment fixed |
| S.18 | `marketing/content-editor.tsx:187` | Russian locale tab hard-coded disabled "planned" | Russian content editable like en/ar | P2 | C | [x] #55; console-stubs |
| S.19 | `drawer/resource-drawer.tsx:81`, `crud/resource-form.tsx:138` | any drawer action without a handler becomes a disabled "available in M11" button; form preview "saving is available in …" | no caller left without a handler; remove the fallback text | P1 | C | [~] ux-wave-a `drawers` (X.14) |
| S.20 | `notifications/delivery-log-view.tsx:203` | retry disabled with an "available in M10" reason | permission reason only | P3 | C | [ ] |
| S.21 | `development/awards-view.tsx:335`, `pathways-view.tsx:595` | `refetch: () => {}` | pass the parent query's `refetch` | P3 | G | [ ] |
| S.22 | `components/onboarding/integrations.ts:13-31` (`academorix.console.userSettings`) | onboarding locale / digits / mode answers only in localStorage, reported as saved | `PUT /settings/values` user scope (INTEGRATION(049)) | P1 | C | [x] prefs-sync |
| S.23 | `components/onboarding/integrations.ts:36-50` (`academorix.console.preset`) | colour preset only on this device | `PATCH /identity/me/appearance` (INTEGRATION(043)) | P1 | C | [x] prefs-sync |
| S.24 | `components/onboarding/integrations.ts:53` | academy theme write in onboarding not sent | `PATCH /tenancy/theme` → `branding.theme` | P1 | C | [x] prefs-sync |
| S.25 | `components/onboarding/integrations.ts:60-76`, used at `personal-journey.tsx:558` | `useSecurityStatus()` always "recommended", 0 passkeys, no TOTP; `SECURITY_ENROLMENT_READY` constant | reads `GET /identity/me/security`; capability from the API (BL 2.5) | P1 | C | [x] #50; `useMySecurity()`; stub + constant removed |
| S.26 | `lib/i18n.tsx:20-21` | locale + digits browser-only; `setLocale` never writes the server | sync through `useSaveSetting` user scope | P1 | C | [~] ux-wave-a `shell` (X.3) |
| S.27 | `lib/auth-branding.ts:27,73` (`knownAcademies`) | sign-in academy branding from this browser's memory | from bootstrap `academy` payload (INTEGRATION(042)) | P1 | C | [x] #66 (sign-in branding from the bootstrap academy payload); (3.6) |
| S.28 | `onboarding/onboarding-checklist.tsx:28`, `help/academy-notice.tsx:16` | checklist / support-notice dismissals per browser | per-user server flag | P2 | C | [ ] |
| S.29 | `athletes/saved-views.ts:85`, `crud/table-memory.ts:63` | saved views + column layouts per browser, never shared | server-side saved views (6.3, X.9) | P2 | C | [ ] |
| S.30 | `marketing/campaign-wizard/results.tsx:17,30,66` | "conversions" always 0 ("Phase 4") | real conversion attribution (S.66) | P2 | C | [x] #55; console-stubs |
| S.31 | `auth/slides.tsx:338-342` | sign-in slide shows invented KPIs (AED 48,200, 91 %, 214) | labelled as illustration, or real screens | P2 | C | [x] #66 |
| S.32 | `dashboard/datetime.ts:19` | "academy" timezone = device zone | academy region's zone (INTEGRATION(051)) | P1 | C | [x] prefs-sync |
| S.33 | `schedule-page.tsx:51`, `facilities-view.tsx:58,191`, `bookings-view.tsx:272`, `match-drawer.tsx:137`, `wallets-view.tsx:548`, `invoice-actions.tsx:190`, `payroll-view.tsx:528`, `report-view.tsx:83`, `refund-flow.tsx:125,198,211`, `discounts-view.tsx:47` | hard-coded `"Asia/Dubai"` / `"AED"` fallbacks | tenant currency + zone everywhere | P1 | C | [x] prefs-sync |
| S.34 | `appearance/brand-logo.tsx:9` | `fil_…` logo refs never display | signed URLs (INTEGRATION(files), 3.4, BL 3.3) | P1 | C | [x] prefs-sync (signed in; before sign-in waits on 3.4 brand-assets) |
| S.35 | `auth/auth-frame.tsx:31`; `settings/branding-page.tsx:56`, `settings/registry.ts:70` | 043 theme not on auth pages; branding plan flag not read | theme provider on auth pages; `useFlag("branding")` (INTEGRATION(042/043)) | P2 | C | [x] #66; (U.5) |
| S.36 | `assistant/assistant-panel.tsx:48-52,239,290,367` | Assistant answers every prompt with a fixed "coming soon" note | real engine (BL 2.22) — owner: build before launch or ship without the panel | P1 | Y decide → C | [x] #58; feat/ai-assistant-engine: streaming chat, quick drafts, AI switch in the panel |
| S.37 | `platform/notify.ts:50`, `dashboard/ui.tsx:117-138` | generic "isn't available yet" / "Coming soon" on any `NotAvailableError` | no endpoint answers not-available; remove the copy | P1 | C | [~] unready-pages |
| S.38 | `onboarding/sample-banner.tsx:50` | banner says sample data is a stub (honest) | goes away with S.66 | P1 | C | [x] front-desk-sample-support |

### 9B. Mobile (`apps/mobile`)

| # | Where | What is fake / missing | Done means | P | Owner | Status |
|---|---|---|---|---|---|---|
| S.39 | `components/ai/assistant.tsx:93` (`available: !!persona`) + `tab-stack.tsx:68`, `_layout.tsx:599`, `ai/assistant-sheet.tsx:51`, `coach/(today)/index.tsx:302`, `players/[id].tsx:61`, `event/coach-panel.tsx:258`, `coach/assess-sheet.tsx:174`, `athlete/(progress)/progress.tsx:38,43`, `family/(home)/index.tsx:75`, `messages/[id].tsx:186` → `ai/thread-ai-actions.tsx:40` | 11 "Coming soon" AI entry points shown to every signed-in user in production | real engine behind each (BL 2.22, DPO review PENDING #68) — owner decides: engine before launch, or launch without them | P0 | Y decide → C | [x] #58 (Bedrock eu-west-1, EU inference profile); feat/ai-assistant-engine: every entry point runs a real capability (editable AI drafts) |
| S.40 | `components/ai/assistant.tsx:46,75` (`academorix.ai.notifyMe`) | "notify me" saved on the device only | stored server-side (`services/insights/assistant`) | P2 | C | [x] (done — verified 2026-10-15) |
| S.41 | `app/coming-soon.tsx`, `lib/modules.ts:16-60`, `_layout.tsx:63-76` | 40+ routes go to "Coming soon" when the module is off | every module on in production (S.1) | P0 | C | [~] unready-pages |
| S.42 | `app/onboarding.tsx:74,788,803` | `SECURITY_ENROLMENT_READY = false`: passkey + two-step cards disabled "Coming soon" | working `/security/passkeys` + `/security/two-factor` screens (BL 4.1, L.37) | P1 | C | [x] #50; cards open the working screens |
| S.43 | `app/onboarding.tsx:79-82` | `securityStatus` hard-coded "recommended", no grace date | from the 044 factor-status API | P1 | C | [x] #50; `useMySecurity()` (requirement + grace date) |
| S.44 | `app/sign-in.tsx:179` | INTEGRATION(044) auth redesign marker | redesign landed, marker gone | P2 | C | [x] #50; marker removed |
| S.45 | `lib/screens/squads/MatchDayScreen.tsx`, `PrivateSessionScreen.tsx`, `SquadDetailScreen.tsx`; `components/placeholder.tsx` | orphan fake screens (no imports): text-only match day, Book → alert, Add member with no `onPress`; unused placeholder component | delete them + their strings (`mobile.squads.*`, `mobile.placeholder.*`); real screens live elsewhere (BL 4.13) | P2 | G | [x] #64 |
| S.46 | `lib/i18n.tsx:67-68,187` | language + digits saved on the device only | user settings keys `appearance.locale` / `.digits` (INTEGRATION(049)) | P1 | C | [x] prefs-sync |
| S.47 | `lib/analytics.tsx:41-52` | analytics consent per device | consent recorded per member server-side | P2 | C | [x] prefs-sync |
| S.48 | `lib/theme-store.ts:25`, `lib/theme-runtime.tsx:43` | theme read from a local cache | `useMyConfig()` member config (INTEGRATION(042)) | P2 | C | [x] #52; prefs-sync |
| S.49 | `lib/support-chat.ts:21-23` | `mobileChatFlag()` always false | reads `support.chat.mobile` (after S.67) | P2 | C | [x] prefs-sync |
| S.50 | `lib/appearance.ts:49` | no error tracker, `console.warn` only | Sentry (M.10, L.29) | P1 | C | [x] prefs-sync |
| S.51 | `screenshots/*ai*.png` (5) | store screenshots of AI features that are not live | removed from the store folder (until S.39 ships) | P1 | C | [x] #64 |

### 9C. Landing + Studio (`apps/web`, `apps/studio`)

| # | Where | What is fake / missing | Done means | P | Owner | Status |
|---|---|---|---|---|---|---|
| S.52 | `components/marketing/store-badges.tsx:21,28` (used `sections/core.tsx:669`, `share/share-route.tsx:129`; copy `content/docs/site.ts:230,233`) | App Store / Google Play badges link to `#`, labelled "(coming soon)" | real store URLs once L.17 lands | P0 | C || [x] #54 |
| S.53 | `lib/marketing/content/docs/legal.ts:21,95,226,357-358,396,560,736,768,886` (+ 9 each in `ar/legal.ts`, `ru/legal.ts`) | bracketed placeholders: effective date, fee refund, liability caps, breach notice, retention, cookie names; draft banner | counsel signs off, every bracket replaced, banner removed (L.19) | P0 | Y + 3rd → C | [ ] |
| S.54 | `lib/marketing/content/docs/safety.ts:641-711` | 7 sub-processor regions "To be confirmed" | confirmed regions filled in (BL 7.1, 7.4) | P0 | Y → C | [~] #54 merged; Neon, Stripe, Resend, Expo, Footbar, Better Stack, Sanity, GA4, Twilio/Unifonic, Intercom regions still "To be confirmed" (Y) |
| S.55 | `content/docs/ai.ts:24-259`, `content/navigation.ts:300,352-357`, `content/docs/pricing.ts:171,291` | `/ai` page, nav badge, "What's new" and pricing rows all "Coming soon" + waitlist | follows S.39's decision: live AI, or the AI copy is not on the site | P1 | Y decide → C | [ ] |
| S.56 | `content/docs/solutions.ts:847-1984` | 13 integrations marked "planned" | each built (and listed as live) or not listed | P1 | C | [ ] |
| S.57 | `content/docs/solutions.ts:120,277,459,615,764,991,1219,1461,1686,1904` | 10 "Benefits in numbers" blocks with invented figures ("Illustrative") | measured figures from pilots | P1 | Y facts → C | [ ] |
| S.58 | `content/docs/pages.ts:506` | Careers: "No open roles listed yet" | real roles or page out of the nav | P2 | Y || [x] #54 |
| S.59 | `content/docs/safety.ts:731-741` | SOC 2 / ISO 27001 "planned" | status updated as each is achieved | P3 | Y | [ ] |
| S.60 | `public/brand/crest.placeholder.svg` | unreferenced placeholder crest | deleted | P3 | C | [x] #64 |
| S.61 | `apps/studio/scripts/case-study-drafts.ts:1-40`; `scripts/seed.ts:135-148`; `schemaTypes/sections/core.ts:174`, `sections/ai.ts` | made-up case-study drafts; stale Free-plan comments; `comingSoon` section type | real stories with written permission (BL 9.11); comments trimmed + `page-pricing` re-imported (L.16); `comingSoon` section retired | P2 | Y + C | [~] #54 merged; `comingSoon` type stays until the Sanity re-import; case studies need written permission (Y) |

### 9D. Backend (`services/`, `packages/`)

| # | Where | What is fake / missing | Done means | P | Owner | Status |
|---|---|---|---|---|---|---|
| S.62 | files — `services/platform/files/api.ts:312-321` (`scan()`), `events.ts:5`, `encore.service.ts:10` | every upload (incl. safeguarding + medical) marked `clean` unscanned | real provider; `infected` quarantined + removed (3.5, BL 1.11, L.12) | P0 | Y decide → C | [~] #51 merged (ADR 0004); left (Y): owner steps OWNER-ACTIONS.md §5 + staging EICAR check; code done, `feat/files-malware-scan` (ADR 0004: GuardDuty via scan-staging bucket); owner: `OWNER-ACTIONS.md` §5 (buckets, GuardDuty, IAM user, `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey`) |
| S.63 | identity — `security-settings.ts:28-33` | `academySecurityValues()` returns an empty Map: academy password minimum + session lifetime ignored | batch `effectiveValues` read of `security.*` via `lib/settings-client.ts` | P0 | C | [x] #45 |
| S.64 | identity — `account-erase-job.ts:28-51` | cron re-erases every past deletion and republishes `accountErased` forever; phone not cleared; not one transaction | `erased_at` filter, one transaction, phone cleared | P0 | C | [x] #45 |
| S.65 | identity / `lib/env-config.ts:72-119` | prod Google + Microsoft sign-in ids, Google / Microsoft calendar ids, Footbar prod id, Stripe `pk_live_` empty → "not configured" in production; Apple sign-in secret expires 2027-04-01 | values set by a human (L.20); calendar a reminder for the Apple secret | P0 | Y | [ ] |
| S.66 | onboarding — `sample-engine.ts:34-47` (`SAMPLE_ENGINE_STUB = true`), `sample.ts:36,49,63,131,183`, `packages/academorix/api/src/onboarding.ts:60` | "load sample data" creates zero rows | `tenancy.seedSampleTenant` / `removeSampleData` writing a marker table; stub flag deleted (BL 2.1, L.38) | P1 | C | [x] #59; front-desk-sample-support |
| S.67 | support — `settings-stub.ts:86-97`, `intercom.ts:81-82`, `help.ts:48,148` | hard-coded settings: chat off, Intercom app id `""` → identity endpoint always `off`, `IntercomIdentitySecret` never read; help URL + mailbox from the stub | `support.*` keys registered in `settings/definitions.ts`, resolved through 049 | P1 | C | [x] #59; front-desk-sample-support |
| S.68 | support / tenancy — `support/operator.ts:60`, `tenancy/plans.ts:124` | plan usage `athletes` / `staffLogins` always `null` (PENDING #13) | counts from people + identity | P2 | C | [x] #59; front-desk-sample-support |
| S.69 | notifications — `channels.ts:64-74` | missing `ResendApiKey` in staging / prod → every email "skipped" with `log.info` | outside local/test: error status + alert | P0 | C | [x] #47; feat/notifications-delivery |
| S.70 | notifications — `channels.ts:205` (`sendStub`), `core.ts:540,840`, `lead-messages.ts:33-41` | SMS digests + all WhatsApp (incl. lead messages) silently skipped | digests through the SMS provider; WhatsApp provider (5.12, BL 2.7) | P1 | C (+ Y account) | [x] #47; feat/notifications-delivery |
| S.71 | notifications — `sms-config.ts:135-200` | in-service stand-in for 049 secrets (`provider_credentials`) | `settings.writeSecret` / `readSecret`, rows migrated (BL 2.8) | P2 | C | [!] settings exposes `readSecret` only — no internal `writeSecret` to migrate into |
| S.72 | domain — `packages/academorix/domain/src/notifications.ts:115-116` | `CHANNEL_INFO.sms.available: false` static; `notifications/api.ts:310` reports SMS unavailable | derived from SMS verification | P1 | C | [x] #47; feat/notifications-delivery |
| S.73 | marketing — `settings.ts:17,147,201` | own `marketing_settings` table; keys not in `settings/definitions.ts` | moved into 049 (BL 2.8) | P2 | C | [x] front-desk-sample-support |
| S.74 | marketing — `api-consent.ts:425` | no Resend webhook: opened / clicked always 0, async bounces never captured | signed Resend webhook publishing `deliveryUpdated` | P1 | C | [x] #47; feat/notifications-delivery |
| S.75 | marketing — `campaigns.ts:196`, `packages/academorix/domain/src/marketing.ts:563` | `conversions: 0` always | conversion tracking (pairs with S.30) | P2 | C | [x] (done — verified 2026-10-15) |
| S.76 | commerce — `api-zatca.ts:22-26`, `billing.ts:397-400` | ZATCA Phase 2 not built (QR tags 1-5 only) | CSID onboarding, signing, clearance (BL 2.19) | P1 (KSA) | C + Y VAT no. | [ ] |
| S.77 | commerce — `webhook.ts:130-315` | no `charge.refunded` / `refund.*` handling: dashboard or async refunds never reach the ledger | refund event handler into the ledger | P0 | C | [~] #62 merged; left: failed refund doesn't move the order back or issue a ZATCA debit note; no family notice for a failed refund; feat/commerce-refunds |
| S.78 | commerce — `internal.ts:453` | credit-expiry idempotency key includes `newPublicId(…)`: a replayed cron run double-expires | key on day + tenant | P1 | C | [x] #62 (dunning key fixed too); feat/commerce-refunds |
| S.79 | commerce — Stripe Connect skeleton (`api-connect.ts`, `webhook.ts`) | no Express onboarding, payouts, disputes, live refunds, PaymentSheet + Apple / Google Pay | X.55, BL 2.2 | P0 | C + Y | [~] #48 merged; Express onboarding, destination charges + fee, payouts, reverse-transfer refunds done (feat/stripe-connect-billing); left: mobile PaymentSheet + Apple / Google Pay, dispute evidence upload |
| S.80 | front-desk — `approvals.ts:163,316` | approving a `discount` or `leave` request hits `default: break`: nothing applied, row closed | approval calls the owning module | P1 | C | [x] front-desk-sample-support |
| S.81 | front-desk — `reception.ts:38` | stale "verifyPickup not available until safety ships" (it exists, `safety/coach.ts:337`) | comment removed (BL 2.26) | P3 | G | [x] front-desk-sample-support |
| S.82 | reports — `analytics.ts:441` | refund metrics always `null` | refund read model | P2 | C | [x] #62; feat/commerce-refunds |
| S.83 | config — `compose.ts:185,256`; `packages/academorix/api/src/config.ts:145` | `appearance: null` hard-coded in member config | composed from `identity/appearance.ts` (unblocks S.48) | P2 | C | [x] front-desk-sample-support |
| S.84 | tenancy — `theme.ts:35`, `entities.ts:27` | branding not gated by the `branding` entitlement; theme not yet `branding.theme` | entitlement check; moved to 049 | P2 | C | [~] gate done (front-desk-sample-support); `branding.theme` 049 move open |
| S.85 | settings — `integration/config-042.ts`, `internal.ts:68` | stand-in for `services/platform/config/settings.ts` | moved, `definitions.ts` updated (BL 2.9) | P2 | C | [x] front-desk-sample-support |
| S.86 | tenancy — `console.ts:1056` | moving a branch between organizations "not supported yet" | supported (with scope-path rewrite) | P2 | C | [x] front-desk-sample-support |
| S.87 | lib — `seed/policy.ts:81` (`openDevSeedAllowed`) | any Encore env of type `development` answers `/dev/seed-*` unauthenticated | local only, or SeedKey required | P1 | C | [x] #45 |
| S.88 | dead interim feeds — `calendar-sync/api.ts:480`, `development/internal.ts:256,265`, `competition/internal.ts:134,159`, `people/internal.ts:170` | endpoints with 0 callers | deleted (or a caller confirmed) | P2 | G | [x] #64 |
| S.89 | test plumbing in prod modules — setters in `calendar-sync/config.ts:103`, `wearables/config.ts:80`, `wearables/access.ts:51`, `person-registry/registry.ts:67`, `notifications/providers/sms.ts:99`; `*/test-world.ts` (9), `people/testing.ts`, `settings/test-fixtures.ts`, `calendar-sync/test-recordings.ts` bundled | test-only code ships in services | guarded to test or excluded from the build | P2 | G | [x] #64 |
| S.90 | packages — `flags.ts:56-61` (staff note), `flags.ts:95-100` (safeguarding "stay on the fixture"), `wearables.ts:209`, `client.ts:874`, `documents.ts:4`, `packages/academorix/domain/src/athletes.ts:312,479`, `ids.ts:110`; `services/platform/identity/settings.ts:11-12` | stale "no backend / placeholder / until M11" comments on wired code | comments corrected when S.1 flips the flags (BL 2.26) | P3 | G | [x] #64 |
| S.91 | assistant — `services/insights/assistant/*` | records interest only; no engine | engine (BL 2.22) per S.39 / S.36 decision | P1 | Y decide → C | [x] #58; `services/platform/ai` engine + capabilities in `services/insights/assistant` (docs/adr/0007-ai-engine.md) |
| S.92 | tests — `tests/e2e/journeys/05-trial-expiry.spec.ts:51` (`test.fixme`) | trial-expiry journey skipped: no local-only expire-trial hook | `POST /dev/expire-trial` (local only, tenant from AuthData) + test green (BL 2.26) | P1 | C | [x] (done — verified 2026-10-15) |
| S.93 | API e2e findings (`docs/audits/api-findings-2026-10-10.md`) | 36 × 5xx (structure 17, commerce 6, facilities 5 …), 3 isolation (attendance athlete read, audit admin mask, identity), 74 wrong status, 2 schema gaps | zero findings on re-run (L.1) | P0 | C | [~] #60 merged; #35 #36 #37 #57 merged; household-balance visibility waits for the owner; `/webhooks/stripe` 503 without a secret (by design) |
| S.94 | `INTEGRATION(042/043/044/045/049/051)` seams not covered above — `packages/academorix/api/src/theming.ts:4,7`, `react/theming.tsx:10`, `react/onboarding.tsx:466`, `tenancy/events.ts:218`, `identity/appearance.ts:21-22`, `domain/src/onboarding.ts:240`, `console/appearance/appearance-editor.tsx:18`, `mobile/components/appearance/appearance-editor.tsx:16` | stand-ins until 042 / 049 / 045 land | 049 settings migration (BL 2.8) + 042 member config; `rg 'INTEGRATION\('` returns nothing (§7 emptied) | P1 | C | [ ] |

---

## 10. Console UX standard — owner review 2026-10-10 (spec 056)

Source: `docs/specs/056-console-ux-standard/brief.md` (governing standard) + `decisions.md` (D1–D13).
Owner: C unless noted. Everything ships working end to end — no stubs or "coming soon".

### 10A. Platform shell and design system

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.1 | App shell on HeroUI Pro App Layout: collapsible + auto-collapse sidebar, persistent preference, obvious toggle, right contextual sidebar, stronger academy switcher + logo | P1 | C | [x] #25 |
| X.2 | Header component: sidebar toggle, academy switcher, breadcrumb, ⌘K, **language switcher in the header**, account menu (account only) | P1 | C | [x] #25 |
| X.3 | Preferences drawer: appearance, density (comfortable / compact / dense), sidebar mode, language, digits, date, time, timezone — global | P1 | C | [x] #25 |
| X.4 | Mobile web: sheets for nav, filters, account, preferences, search, column customizer, multi-step flows | P1 | C | [~] #25 partly (nav/account/prefs sheets; filters sheet from main) |
| X.5 | Command center v2 (Raycast-like): entities, actions, recent, frequent, contextual commands per page, help, `Kbd` on every shortcut, AI-ready command registry | P1 | C | [~] #27 — preferences / sidebar commands wired in #25 merge; staff search and filter mode open |
| X.6 | Page layout standard: header (title, subtitle, actions) → KPI group → action bar (search, filters, view, bulk) → content, on every CRUD page | P1 | C | [x] #26 |
| X.7 | KPI groups on every relevant CRUD (trends, warnings, capacity, utilisation…), composable | P1 | C | [~] #26 — KPIs derive from loaded lists; server aggregates once lists page server-side; log/read-only tables have none |
| X.8 | Tables: one system — pagination 10/20/50/100 + page numbers + "Showing x–y of n", sort, filter, density, responsive | P1 | C | [~] #26 — saved views (spec 051 6.3) not wired into the table |
| X.9 | Shared column customizer (show / hide, dnd-kit reorder, rename, reset) | P1 | C | [x] #26 |
| X.10 | Actions: page / bulk / row separation; row menus with icons, danger separated | P1 | C | [x] #26 |
| X.11 | Status semantics: status vs eligibility vs attention as separate token sets; brand sport colours authoritative | P1 | C | [x] #21 |
| X.12 | Radius from brand tokens on every component; dark-mode surface hierarchy (background / surface / elevated / card / border / hover / selected) | P1 | C | [x] #21 |
| X.13 | Toasts themed via HeroUI variants (contrast, close, icon, placement); warning looks like a warning | P2 | C | [x] #21 |
| X.14 | Drawer primitive (header back/title/context/close · sub-header tabs/steps · content · footer) with `sm md lg xl full` widths only | P0 | C | [x] #24 |
| X.15 | `DrawerStack`: layered sheets (scaled, shadowed, dimmed), Escape/backdrop closes top only, unsaved-changes prompt, Cancel returns to the drawer below | P0 | C | [x] #24 |
| X.16 | Drawer-vs-page rule applied everywhere (D1) — season detail stays a page, contextual CRUD in drawers | P1 | C | [x] #24 (audit: nothing to move) |
| X.17 | Import drawer stepper (Upload → Map → Validate → Confirm → Complete) used by every import | P1 | C | [x] #24 |
| X.18 | Forms: ComboBox for every select with real option volume; grouped sections instead of toggle lists; toggle labels on the same line; info popovers | P0 | C | [~] #28 — ToolbarToggle in schedule/pathways/facilities; rest of the forms audit open |
| X.19 | Error messages: backend-authoritative, actionable, translated (en/ar/ru), mapped to fields; audit every message | P1 | C | [~] #28 — error catalog + field mapping in ResourceForm/CreateFlow; other forms open |
| X.20 | Performance pass: interaction latency, DOM size, re-renders, waterfalls, caching / invalidation, optimistic updates — no refresh ever needed | P0 | C | [~] #23 — delay removed, batched refresh, optimistic inbox; DOM-size / latency profiling open |
| X.21 | Auth refinement: academy discovery layout, card hierarchy, back button consistency, magic link / Google / Apple / passkeys where available | P1 | C | [x] #20 (Google/Apple shown only when GoogleClientSecret / AppleClientSecret are set) |
| X.22 | Help & support centre: FAQ, topics, tutorials, getting started, contact (phone / email / WhatsApp), contextual help, banners + illustrations; data-driven library (100–150 topics) managed in Studio | P2 | C → G content | [ ] |
| X.23 | Dashboard Studio per role: widget library, add / remove / reorder / resize / configure, saved layouts | P1 | C | [ ] |
| X.24 | Fix broken interactions found in review: non-working toggles (athlete), squad drag / sort, summary shifting | P0 | C | [x] #29 |

### 10B. People 360

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.25 | People 360 shell shared by athlete / guardian / staff / coach (cover, avatar, name, status, •••, ID · role · org, tabs, footer) | P0 | C | [x] #29 (athlete, guardian) + #33 (staff, coach) |
| X.26 | Athlete 360: wider, photo + cover, Global ID, team, age / category, guardians, documents, consents, enrollment, transfers (normal-width drawer), goals, billing with KPIs, attendance, performance, player card with photo, ••• with icons | P0 | C | [x] #29 |
| X.27 | Guardians: relationship badges (Mother / Father / Primary / Emergency), stacked edit, wider grouped edit form, "All invoices" → Finance filtered by payer, better "Link a guardian", Cancel returns to the guardian drawer | P1 | C | [x] #29 |
| X.28 | Documents: view (PDF), edit, replace (status becomes valid again), archive, delete where authorised, expiry, drop zone, metadata with info (type combobox, name, number, issued, expiry) | P0 | C | [x] #29 |
| X.29 | Staff 360: documents, certificates, experience, CV, passport, visa, expiries, own expenses, payroll, salary, insurance, flights, annual benefits, compensation, timeline | P1 | C | [x] #33 — staff self-service view open |
| X.30 | Coach 360: teams, matches, schedule, sessions, KPIs, performance, achievements, milestones, attendance, player outcomes, career timeline, certifications | P1 | C | [x] #33 |
| X.31 | Team selectors with team avatar / logo, sport, age group (one TeamPicker) | P2 | C | [~] #33 — teams have no logo field (avatar derived); athlete-lane team selects still plain |
| X.32 | History = HeroUI Pro Timeline everywhere | P1 | C | [x] #29 |
| X.33 | Collaboration capability: Activity (timeline + comments, mentions, replies, attachments, reactions, edit / delete / resolve / pin) on every relevant entity (D10) | P1 | C | [x] #32 |
| X.34 | Global ID day one: display id per entity type, Copy ID everywhere, in URLs / search / ⌘K / audit / import-export / QR (signed token) (D8); Global ID link end to end | P0 | C | [~] #32 — Global ID link (S.5) blocked on L.36/N2; ids assigned on first show |

### 10C. Academy structure

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.35 | Branch detail page: overview, map, opening hours, facilities, resources, teams, staff, capacity, maintenance, notes, activity | P1 | C | [ ] |
| X.36 | Hierarchy tree with explicit node types (Academy → Branch → Facility → Sport → Team → Age group) | P1 | C | [ ] |
| X.37 | Facilities: type, capacity, availability, opening hours with copy days / times, resources, maintenance, notes, status, history, icons; better edit view | P1 | C | [ ] |
| X.38 | Regions: editable; name, country, branches, currency (searchable selectors) | P1 | C | [ ] |
| X.39 | Seasons: lifecycle (upcoming / active / closed / archived) in subtitle + status; season page as a workspace | P2 | C | [ ] |
| X.40 | Teams: unified drawer, table with KPIs, progress bars (capacity, attendance, registration, performance, season), coach, season | P1 | C | [ ] |
| X.41 | Focus Mode for roster / attendance / sessions / match ops / live dashboards | P2 | C | [ ] |
| X.42 | Real-time from backend events for attendance, roster, sessions, capacity, check-ins, trials, bookings | P1 | C | [ ] |
| X.43 | Sessions / trials review end to end on the standard patterns | P1 | C | [ ] |
| X.44 | 3D academy / facility view — deferred (D12), recorded | P3 | C | [ ] later |

### 10D. Settings — revise every page

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.45 | Settings page standard: small hero banner + illustration, explanation, docs / video link, per-domain theme colour, info popovers, sticky Save · Discard bar | P1 | C | [ ] |
| X.46 | Organization: invoicing entity refactor (who invoices whom), units & ID formats implemented | P1 | C | [ ] |
| X.47 | Seasons & registration: system-wide season-registration settings only | P2 | C | [ ] |
| X.48 | Notifications: categories, quiet hours, templates at scale (search / filter / paging) | P1 | C | [ ] |
| X.49 | Safeguarding: explain DSL rota / ratios / pickup policy, paginated pickups, expiries, illustrations | P1 | C | [ ] |
| X.50 | Locations vs facilities vs branches: one source, no duplication | P1 | C | [ ] |
| X.51 | Calendar & sync: clear subscribe semantics, full calendar settings + integrations | P2 | C | [ ] |
| X.52 | Language: translation management (override strings per academy), not only a picker | P2 | C | [ ] |
| X.53 | Sports & terminology restructure with guidance | P2 | C | [ ] |
| X.54 | Support & programme: toolbar toggle label alignment | P3 | C | [ ] |

### 10E. Payments, commerce, finance, marketing

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.55 | Academorix Pay (Stripe Connect destination charges) + merchant wallet (derived ledger balance, payouts) (D6) | P0 | C + Y Stripe | [~] #48 merged (ADR 0006); code done (ADR 0006, feat/stripe-connect-billing); left (Y): Connect platform approval + live keys |
| X.56 | Payment methods as apps in the App directory; enabled ones appear in Payments; cards / methods shown properly | P1 | C | [ ] |
| X.57 | Parent wallet settings + where wallet lives (Payments settings, Commerce views) | P1 | C | [ ] |
| X.58 | Promotions engine: coupon codes + automatic discounts for sessions, memberships, programmes, products (D7) | P1 | C | [ ] |
| X.59 | Referral programme: dashboard, rewards, mobile invite flow, landing-page join, under Marketing (D7) | P2 | C | [ ] |
| X.60 | Order drawer wider with product image, variants, fulfilment; catalog / product management visible | P1 | C | [ ] |
| X.61 | Payment plans labelled as instalments; clear active subscriptions | P2 | C | [ ] |
| X.62 | Finance Overview first with extensive KPIs | P1 | C | [ ] |
| X.63 | Invoice PDF in Arabic + English: view / print / download (D4) | P0 | C | [ ] |
| X.64 | Finance navigation fixes: Payments link → payments (not orders), membership plan links | P1 | C | [ ] |
| X.65 | Full payroll: staff + contractor / coach pay, benefits, payslips (D13) | P1 | C | [ ] |
| X.66 | Expenses with drop zone (and every file field app-wide) | P1 | C | [ ] |

### 10F. Forms, templates, website

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.67 | Form builder: versioned schema, dnd builder, conditional logic, renderer on web + native; used for registration, seasons, enrollment, applications, custom forms (D2) | P1 | C | [ ] |
| X.68 | Document templates: Tiptap editor with variables, branding, versions, preview, publish, archive (D3, ADR) | P1 | C | [ ] |
| X.69 | Tenant website app `apps/sites`: subdomain / custom-domain resolution, branding, menus, footer, sections, SEO / OG, images (D5) | P1 | C | [ ] |
| X.70 | Tenant CMS: pages with WordPress-like templates (policy, terms, membership…); policies live here | P1 | C | [ ] |

### 10G. Front Desk and wallet passes

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.71 | Front Desk POS view: check-in / out, booking, member search, QR scan, reservation lookup, cashier open / close, cash handling, payments, receipts, daily transactions | P0 | C | [ ] |
| X.72 | Apple Wallet + Google Wallet passes for athletes and reservations, QR = signed revocable token (D9) | P2 | C + Y certs | [ ] |

### 10H. Coach Studio

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.73 | Studio application mode: `CoachStudioShell` (header, grouped toolbar, viewport, right context panel, command menu, comments, status bar); app sidebar collapses; Normal / Focus / Presentation | P1 | C | [ ] |
| X.74 | `StudioDocument` + operation layer (undo / redo, realtime, audit, conflicts, AI) on studio-sync (D11) | P0 | C | [ ] |
| X.75 | Object-aware custom context menus (player, arrow, generic) | P1 | C | [ ] |
| X.76 | Live cursors, anchored comments, mentions | P1 | C | [ ] |
| X.77 | Drills as timeline of board states: per-step transformations, play / pause / prev / next, animated transitions | P1 | C | [ ] |
| X.78 | Player replace / remove-from-board; squad DnD (dnd-kit) fixed; board manipulation layer separate | P0 | C | [ ] |
| X.79 | Formation as first-class object with templates (4-3-3, 4-4-2, 4-2-3-1, custom) | P1 | C | [ ] |
| X.80 | Tool set + contextual properties (select, move, draw, arrow, line, zone, text, player, ball, cone, marker, measure) | P1 | C | [ ] |
| X.81 | Export PDF / PNG / SVG / share (MP4 / GIF later) | P2 | C | [ ] |
| X.82 | Studio AI: command-driven agent producing reviewable operation proposals (Preview / Apply / Reject) | P2 | C | [ ] |

## 11. v1.1 — spec 057

App icons, branding everywhere, persona settings, first run (owner request 2026-10-11; after 1.0).
Detail, sizes and "done means": [`docs/specs/057-app-icons-branding-persona-settings/tasks.md`](specs/057-app-icons-branding-persona-settings/tasks.md).

- Decisions and spikes: V.1–V.3
- Foundations: V.4–V.8
- App icon and branding surfaces: V.9–V.21
- Settings by persona: V.22–V.30
- First run: V.31–V.40
- MVP recommendations: V.41–V.47

## 12. v1.1 — spec 058 entitlements & session billing

How an academy bills a family for sessions: monthly allowances, prepaid credit packs, pay-as-you-go,
funding order, extra-session authorization, versioned prices (owner SOW "Billing & Subscription
Management" v1.0, 11 Oct 2026). Pricing and entitlements are sub-domains of `services/money/commerce`;
scheduling and attendance keep bookings and attendance. SOW Phase 1 = v1.1, Phase 2 = v1.2,
Phase 3 = later. Detail, sizes, "done means" and the AC each task proves:
[`docs/specs/058-session-entitlements-billing/tasks.md`](specs/058-session-entitlements-billing/tasks.md)
(brief and gap analysis beside it).

- Phase 1 (v1.1) — decisions: E.1–E.2 · domain rules: E.3–E.5 · data: E.6 · pricing, grants,
  funding, bookings: E.7–E.12 · attendance, consumption, policies, money: E.13–E.20 · PAYG modes and
  guests: E.21–E.22 · mobile and console: E.23–E.28 · notifications, reports, offline, AC gate,
  docs: E.29–E.33
- Phase 2 (v1.2) — family billing, promotions, make-up credits, freezes, upgrades / carryover,
  waitlists, dunning, detailed reports: E.34–E.41
- Phase 3 (later) — AI billing assistant, forecasting, plan recommendations: E.42–E.44
