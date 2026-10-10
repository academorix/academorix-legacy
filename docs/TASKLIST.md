# Academorix — master task list

One tracker for everything open: the 4–10 October sessions, console / mobile / landing feedback, the
canonical console plan (spec 051, `docs/specs/051-console-canonical-ux-ia/plan.md`, quoted as `§n`),
the backlog carry-over (`docs/BACKLOG.md`, quoted as `BL n.n`) and the `INTEGRATION(…)` seams in
code. Update the status in place; add the PR number when something lands.

**Status:** `[ ]` open · `[~]` in progress · `[x]` done · `[!]` blocked (reason given)
**Owner:** **C** Claude · **G** GLM (from a brief) · **Y** you (owner) · **3rd** outside party
**Priority:** P0 launch blocker · P1 before pilot · P2 soon after · P3 later

**Repo:** `figentra/academorix` (remote `origin`) is canonical since 2026-10-10.
`academorix/academorix` is legacy; its PRs #47–#60 are being merged in via branch
`spec-051/integrate`.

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
| 1.1 | Merge legacy `academorix/main` (PRs #47–#60) into figentra main: branch `spec-051/integrate`, 19 conflicts | P0 | C | [~] workflow `integrate-and-api-e2e` |
| 1.2 | Full API e2e suite: generated endpoint inventory, sweeps (no auth / malformed / valid / cross-tenant), per-module lifecycle + role-matrix + isolation scenarios, `pnpm api:e2e`, CI job, `FINDINGS.md` | P0 | C | [~] same workflow |
| 1.3 | Fix every P0/P1 finding from 1.2 (isolation leaks, 5xx) | P0 | C | [ ] after 1.2 |
| 1.4 | figentra CI red: `encore test` failures (backend), a11y audit, E2E landing, Maestro | P0 | C | [ ] |
| 1.5 | Rotate App Store Connect key `5N7FA2XD53` (it sat in the working tree; spec 051 task 0.5) and point EAS at the new key | P0 | Y | [ ] |
| 1.6 | Staging seed errors: "pickup people" and "inbox" internal errors; 4 empty tables (`notifications.provider_credentials`, `studio.board_documents`, …) | P1 | C | [ ] |
| 1.7 | Prod review academy for Apple/Google (`POST /ops/seed-demo` `{"mode":"review"}`) | P0 | C | [ ] |
| 1.8 | Landing fonts self-hosted (drop `next/font/google`, like the console's `@fontsource`) so the landing builds anywhere | P2 | C | [ ] |
| 1.9 | Infisical CI identity: also trust `academorix/academorix`? Only if we ever go back (currently bound to figentra repo only) | P3 | Y | [ ] decide |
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
| 3.2 | Settings framework page bodies ("Manage seasons", "Registration defaults", …) still English in AR/RU | P1 | C | [ ] |
| 3.3 | **File uploads everywhere:** `useFileUpload` + `<FileDropzone>` (HeroUI Pro drop-zone) built in `.claude/worktrees/uploads` (uncommitted); wire 19 surfaces (registration documents step, Documents & Media, branding logos, academy logo, staff photos/credentials, athlete/pickup photos, incidents, medical, expense receipts, message attachments, marketing images, facilities, competition, Studio, imports, support, refund evidence) | P1 | C | [~] #8 (5 surfaces + staff photo; resolving conflicts) |
| 3.4 | Public assets: academy logo is shown before sign-in and in emails, but the files service is private-only → decide public "brand-assets" purpose/bucket | P1 | Y decide → C | [ ] |
| 3.5 | Virus scanner is a placeholder (every file "clean") — pick a provider | P0 | Y decide → C | [ ] (BL 1.11) |
| 3.6 | **Subdomains:** pick `elite.console.academorix.com` (rec., needs Cloudflare Advanced Certificate ~$10/mo) vs `elite.academorix.com` vs `.app`; then switch `workspace-host.ts`, wildcard DNS + Worker route, sign-in page uses the bootstrap `academy` branding (server already returns it) | P1 | Y decide → C | [ ] (BL 3.14) |
| 3.7 | Dynamic branding: verify end to end on staging (change Elite colour → console, app, emails) | P2 | C | [ ] |
| 3.8 | Field-level info popovers on every critical field (template exists from #59; list the fields, then GLM fills content) | P2 | C → G | [ ] |
| 3.9 | Page help drawer on every page (3 done) | P2 | G | [ ] |
| 3.10 | Realtime: add `record-changed` publish to the remaining services (pilot: tenancy, athletes, scheduling) | P2 | G | [ ] |
| 3.11 | Every button that starts a request must pass `isPending` (spinner CSS is global since #48; audit callers) | P2 | G | [ ] |
| 3.12 | Coach Studio (staging) and other non-pilot modules: smoke each page, list what is not wired to a backend | P1 | C | [x] #7 (docs/audits/console-wiring.md) |
| 3.13 | Import errors: say the accepted birth-date range ("U10 Boys accepts 2017-01-01 – 2018-12-31") and offer "use the right age group" | P2 | C | [ ] |
| 3.14 | Create-flow leftovers: "Picked up where you left off" / "Start over" / "Step x of y" not translated; season create idempotency key regenerates on refresh | P2 | C | [x] #9 |
| 3.15 | Drafts: verify restore on staging (refresh on step 3 / Review) | P2 | C | [ ] |

#### Console UI/UX polish (2026-10-10 review)

| # | Task | P | Owner | Status |
| --- | --- | --- | --- | --- |
| U.1 | **Auth + onboarding pages loaded behind the dashboard's table skeleton** (full-width rows on a blank page): they now use a centred spinner; every loading fallback fades in after 300 ms so fast loads show nothing | P1 | C | [x] #3 |
| U.2 | **Skeletons shaped like the page.** One `RowsSkeleton` (avatar + bar rows) is used 234 times, also on dashboards, detail pages, profile and settings forms (coach dashboard, season detail, my profile, order detail, plan, users & access …). Add `KpiSkeleton`, `DetailSkeleton`, `FormSkeleton` and use the one that matches each page | P2 | C → G | [ ] |
| U.3 | Loading labels are hard-coded English (`label="Loading"`, "Loading teams", ~100 places) — screen readers in AR/RU hear English; move to `t("console.common.loading…")` (fold into 3.1) | P2 | G | [x] #9 |
| U.4 | Lazy chunks: prefetch the sign-in / dashboard chunks on idle (or on link hover) so first navigation doesn't wait on a network round trip | P3 | C | [ ] |
| U.5 | Branded loading: the session spinner (`Loading the console`) shows before the academy theme loads — show the academy logo / brand colour once `/bootstrap` answers (ties to 3.6, 3.7) | P3 | C | [ ] |
| U.6 | 10 pages still render `ComingSoon` / `PlannedModulePage` — each either gets its screen (spec 051 phases) or is hidden from the sidebar for the plan/module that lacks it | P2 | C | [ ] |
| U.7 | Empty states: every list has an illustrated empty state with a primary action (audit pages that show a bare "No results") | P2 | G | [ ] |
| U.8 | Error states: a failed query shows the `ApiError` message + Retry inline instead of an endless skeleton (audit queries with no `isError` branch) | P1 | G | [x] #10 |
| U.9 | Mobile web (≤ 640 px): tables scroll horizontally inside their card, sheets go full height, sidebar becomes a drawer — smoke each top-level page at 375 px | P2 | C | [ ] |
| U.10 | RTL pass (Arabic): icons that point (arrows, chevrons) mirror, number/date alignment, sidebar collapse side — screenshot every top-level page in `ar` | P2 | C | [ ] |
| U.11 | Dark mode pass: contrast of muted text, chart colours and table row hover on every top-level page | P3 | C | [ ] |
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
| M.10 | Sentry in the app (sentry-wiring brief ran, 15 files uncommitted in `.claude/worktrees/glm-sentry-wiring`) | P1 | C | [ ] |

### Landing (web)

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| W.1 | Russian landing (`landing-ru` GLM run failed: 12 content files untranslated; 42 dirty files in its worktree) | P2 | C/G | [~] #12 (review fixes in progress) |
| W.2 | "Pending legal review" banner on the Arabic legal pages | P1 | C | [ ] |
| W.3 | Email wordmark as a public PNG of the full wordmark (only the icon PNGs are public today) | P3 | C | [ ] |

### Backend

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| B.1 | 7 stale `encore test` tests (locales incl. ru, rate-limit retryAfter, studio collaboration/sync, level changes, member payload locale) — GLM 050.1 says fixed on figentra main; confirm green in CI | P1 | C | [~] |
| B.2 | Audit: confirm no `audit-append` errors remain on staging/prod after #52/#54 | P1 | C | [ ] |
| B.3 | Expand `services/audit/catalog-coverage.test.ts`-style guards to other catalogues (permissions, flags) | P3 | C | [ ] |

---

## 4. Athlete onboarding — invite the family (design done 2026-10-04)

Full plan: workflow `athlete-invite-flow-design` result (to be written to `docs/specs/052-athlete-invite/plan.md`).

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| 4.1 | **Security fix first:** `identity.createUser` sets `emailVerified=true` on a staff-typed email and `afterGuardianLinked` grants access at once → a typo gives a stranger access to a child. Grant nothing until the invitee proves the email (OTP) | P0 | C | [~] #11 (review findings being fixed) |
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
| 5.1 | **Spec 053 — walkthrough stories.** One content model (title, body, illustration, CTA, roles, module, locale en/ar/ru) defined once as data; native player on mobile (3–4 slides, progress bars, auto-advance ~5 s, hold to pause, swipe, Skip, last slide = real action) and a carousel dialog on the console | P1 | C | [ ] |
| 5.2 | Console: story on first visit of each main section, per role + module (hidden when the plan lacks the module); **info / replay icon next to every page title** opens it, then links to the page help drawer (3.9). Reuse the sign-in carousel (`components/auth` Carousel, `SLIDE_INTERVAL_MS`) | P1 | C | [ ] |
| 5.3 | Mobile: story on first open of each main tab (Home, Schedule, Athletes, Messages, Me) per persona | P1 | C | [ ] |
| 5.4 | "Seen" stored server-side per user (Member Config / preferences), not per device; Settings → "Replay tours" | P2 | C | [ ] |
| 5.5 | Notification permission priming screen on mobile before the iOS / Android system prompt (one shot on iOS) | P1 | C | [ ] |
| 5.6 | Story content for ~18 console sections and 5 mobile tabs per role (GLM drafts from the spec, owner reviews, ar/ru translated) | P2 | G → Y | [ ] |
| 5.7 | **Spec 054 — mobile staff mode** (after §4): owner / admin / branch manager get today's overview, approvals, alerts, messages, athlete lookup, take payment, incidents; front desk gets check-in + pickup scanner, take payment, register athlete, today's sessions; finance / medical get alerts + approve expense / record clearance. Everything else = "Open in console" deep link to the same record. Console keeps all staff roles; families + athletes stay mobile-only | P1 | C | [ ] |
| 5.8 | Mobile polish: soft "verify your email" screen with Skip (ties to 4.1), share-your-academy-link sheet (ties to `/join/:token`, 4.3), first-run checklist on mobile (spec 045 journeys) | P2 | C | [ ] |
| 5.9 | Story analytics: catalogued PostHog events (story shown / completed / skipped / CTA tapped, no personal data) to see which tours help | P3 | C | [ ] |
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
- [x] 1.5 Sidebar preference + ⌘B — §3.2 · open: rail tooltip audit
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
- [~] 1.16 Platform e2e (`tests/e2e/console/platform.spec.ts`) — needs `encore run` + seed
- [ ] 1.17 Phase 1 gate: `pnpm verify`, e2e green, checklist, screenshots light/dark/RTL/phone — C + Y sign-off
- [ ] Drawer stack audit against §15–§16 (back, tabs/steps, widths sm–full, Escape, unsaved-change) — partly covered by #60
- [ ] Forms per §18 (searchable selects done #56; server-error mapping, preserved input audit)
- [ ] Theme radius review against brand (§14) · dark-mode surface hierarchy (§81)
- [ ] Mobile/responsive rules (§85): filters as sheet, tables → cards, sticky primary actions

### Phase 2 — Core academy operations (§19–§25, §56 for these domains)

- [ ] 2.1 Canonical routes + legacy redirects per §88 (`/academy/*`, `/people/*`, `/teams/*`, `/enrollment/*`, `/schedule/*`, `/attendance/*`)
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
- [ ] BL 1.12 Operator console 2FA not enforced (`operatorFactorSatisfied` always true) — P0 · C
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
- [ ] BL 3.1 Hide or wire fake Settings controls (Billing, Custom domain, Security, Data & privacy, API keys, ID formats) — P1
- [ ] BL 3.2 Onboarding seams (localStorage-only prefs, branding step, `useSecurityStatus`) — P1
- [ ] BL 3.4 Loading/error/empty, pagination, conflict UI under real latency — P1
- [ ] BL 3.6 RTL CI check; English-locked formatters — P1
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
- [ ] BL 5.4 Pricing copy = 15-day trial + AED 249/449/799/2,500+; 36 pricing TODOs — P0 · C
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

1. Subdomain host (3.6) · 2. Public brand-asset storage (3.4) · 3. Virus-scan provider (3.5)
4. Invite-flow defaults (4.7) · 5. Production region / data residency (BL 6.1, 7.3)
6. Brand override depth (043 Q1) · 7. Collaboration phasing (047 Q1) · 8. Marketing managed vs BYO (048)
9. Max session lifetime, protected 2FA roles + grace (044) · 10. Founding offer expiry + referral reward
11. Help-centre host · 12. Maps provider · 13. AI inference location / spend cap (when scheduled)

---

## 10. Console UX standard — owner review 2026-10-10 (spec 056)

Source: `docs/specs/056-console-ux-standard/brief.md` (governing standard) + `decisions.md` (D1–D13).
Owner: C unless noted. Everything ships working end to end — no stubs or "coming soon".

### 10A. Platform shell and design system

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.1 | App shell on HeroUI Pro App Layout: collapsible + auto-collapse sidebar, persistent preference, obvious toggle, right contextual sidebar, stronger academy switcher + logo | P1 | C | [ ] |
| X.2 | Header component: sidebar toggle, academy switcher, breadcrumb, ⌘K, **language switcher in the header**, account menu (account only) | P1 | C | [ ] |
| X.3 | Preferences drawer: appearance, density (comfortable / compact / dense), sidebar mode, language, digits, date, time, timezone — global | P1 | C | [ ] |
| X.4 | Mobile web: sheets for nav, filters, account, preferences, search, column customizer, multi-step flows | P1 | C | [ ] |
| X.5 | Command center v2 (Raycast-like): entities, actions, recent, frequent, contextual commands per page, help, `Kbd` on every shortcut, AI-ready command registry | P1 | C | [ ] |
| X.6 | Page layout standard: header (title, subtitle, actions) → KPI group → action bar (search, filters, view, bulk) → content, on every CRUD page | P1 | C | [ ] |
| X.7 | KPI groups on every relevant CRUD (trends, warnings, capacity, utilisation…), composable | P1 | C | [ ] |
| X.8 | Tables: one system — pagination 10/20/50/100 + page numbers + "Showing x–y of n", sort, filter, density, responsive | P1 | C | [ ] |
| X.9 | Shared column customizer (show / hide, dnd-kit reorder, rename, reset) | P1 | C | [ ] |
| X.10 | Actions: page / bulk / row separation; row menus with icons, danger separated | P1 | C | [ ] |
| X.11 | Status semantics: status vs eligibility vs attention as separate token sets; brand sport colours authoritative | P1 | C | [ ] |
| X.12 | Radius from brand tokens on every component; dark-mode surface hierarchy (background / surface / elevated / card / border / hover / selected) | P1 | C | [ ] |
| X.13 | Toasts themed via HeroUI variants (contrast, close, icon, placement); warning looks like a warning | P2 | C | [ ] |
| X.14 | Drawer primitive (header back/title/context/close · sub-header tabs/steps · content · footer) with `sm md lg xl full` widths only | P0 | C | [ ] |
| X.15 | `DrawerStack`: layered sheets (scaled, shadowed, dimmed), Escape/backdrop closes top only, unsaved-changes prompt, Cancel returns to the drawer below | P0 | C | [ ] |
| X.16 | Drawer-vs-page rule applied everywhere (D1) — season detail stays a page, contextual CRUD in drawers | P1 | C | [ ] |
| X.17 | Import drawer stepper (Upload → Map → Validate → Confirm → Complete) used by every import | P1 | C | [ ] |
| X.18 | Forms: ComboBox for every select with real option volume; grouped sections instead of toggle lists; toggle labels on the same line; info popovers | P0 | C | [ ] |
| X.19 | Error messages: backend-authoritative, actionable, translated (en/ar/ru), mapped to fields; audit every message | P1 | C | [ ] |
| X.20 | Performance pass: interaction latency, DOM size, re-renders, waterfalls, caching / invalidation, optimistic updates — no refresh ever needed | P0 | C | [ ] |
| X.21 | Auth refinement: academy discovery layout, card hierarchy, back button consistency, magic link / Google / Apple / passkeys where available | P1 | C | [ ] |
| X.22 | Help & support centre: FAQ, topics, tutorials, getting started, contact (phone / email / WhatsApp), contextual help, banners + illustrations; data-driven library (100–150 topics) managed in Studio | P2 | C → G content | [ ] |
| X.23 | Dashboard Studio per role: widget library, add / remove / reorder / resize / configure, saved layouts | P1 | C | [ ] |
| X.24 | Fix broken interactions found in review: non-working toggles (athlete), squad drag / sort, summary shifting | P0 | C | [ ] |

### 10B. People 360

| # | Task | P | Owner | Status |
|---|---|---|---|---|
| X.25 | People 360 shell shared by athlete / guardian / staff / coach (cover, avatar, name, status, •••, ID · role · org, tabs, footer) | P0 | C | [ ] |
| X.26 | Athlete 360: wider, photo + cover, Global ID, team, age / category, guardians, documents, consents, enrollment, transfers (normal-width drawer), goals, billing with KPIs, attendance, performance, player card with photo, ••• with icons | P0 | C | [ ] |
| X.27 | Guardians: relationship badges (Mother / Father / Primary / Emergency), stacked edit, wider grouped edit form, "All invoices" → Finance filtered by payer, better "Link a guardian", Cancel returns to the guardian drawer | P1 | C | [ ] |
| X.28 | Documents: view (PDF), edit, replace (status becomes valid again), archive, delete where authorised, expiry, drop zone, metadata with info (type combobox, name, number, issued, expiry) | P0 | C | [ ] |
| X.29 | Staff 360: documents, certificates, experience, CV, passport, visa, expiries, own expenses, payroll, salary, insurance, flights, annual benefits, compensation, timeline | P1 | C | [ ] |
| X.30 | Coach 360: teams, matches, schedule, sessions, KPIs, performance, achievements, milestones, attendance, player outcomes, career timeline, certifications | P1 | C | [ ] |
| X.31 | Team selectors with team avatar / logo, sport, age group (one TeamPicker) | P2 | C | [ ] |
| X.32 | History = HeroUI Pro Timeline everywhere | P1 | C | [ ] |
| X.33 | Collaboration capability: Activity (timeline + comments, mentions, replies, attachments, reactions, edit / delete / resolve / pin) on every relevant entity (D10) | P1 | C | [ ] |
| X.34 | Global ID day one: display id per entity type, Copy ID everywhere, in URLs / search / ⌘K / audit / import-export / QR (signed token) (D8); Global ID link end to end | P0 | C | [ ] |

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
| X.55 | Academorix Pay (Stripe Connect destination charges) + merchant wallet (derived ledger balance, payouts) (D6) | P0 | C + Y Stripe | [ ] |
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
