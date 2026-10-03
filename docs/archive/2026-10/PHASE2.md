# Phase 2 batch: ready to launch when Phase 1 finishes

**Phase 1** (running now): identity, iam, audit, tooling, console-fixes, landing, i18n, forms-analytics.

**How this batch runs:**

- **Trigger:** all 8 Phase 1 agents have reported back.
- **Close-out:** the lead collects their follow-ups into §0, commits Phase 1, and then launches Phase 2.
- **Order:** **2A** runs first, in sequence, because it touches every file. **2B** runs in parallel. **2C** needs your go-ahead.

Shared rules for every Phase 2 agent:

- **Commits:** none; the lead commits in logical chunks.
- **Shared files:** small additive edits only, re-reading the file right before each edit.
- **Dependencies:** installs are serialized with the pnpm lock (`scratchpad/pnpm.lock`).
- **No sub-agents:** each agent does its own work.
- **Before finishing:**
  - `pnpm verify` is green;
  - update STATUS.md / TASKLIST.md checkboxes;
  - add a TASKS.md entry;
  - send a final report.
- **Mobile:** Academorix runs on the **iPhone 17 Pro** simulator (`BA001E30-…`) with Metro on 8082. The Pro Max belongs to another session.

---

## 0. Collected follow-ups (filled in at the end of Phase 1)

These are already known from earlier agent reports:

- **Native modules for the rebuild (→ 2B-1):**
  - `expo-camera` (pickup QR);
  - `expo-image-picker` + upload (pickup photos, documents);
  - `expo-notifications` (real PushAdapter);
  - `expo-calendar` (add to calendar);
  - `react-native-view-shot` (player card image share);
  - `@stripe/stripe-react-native` (cards, Apple/Google Pay);
  - `@shopify/react-native-skia` (Studio boards);
  - `expo-local-authentication` (Face ID);
  - `expo-web-browser` (Footbar OAuth);
  - a native date/time picker.
- **Consent sources:** unify safety consents with M2 athlete-record consents (one source).
- **Safety fixture data:** make the DSL rota and tenant region configurable (currently hardcoded in the fixture).
- **Player card data:**
  - past-season enrollments on `AthleteDetail`, for card history;
  - stat sources for the tennis ladder rank and basketball PTS/REB/AST/FG%.
- **Registry:** promote handball, volleyball and futsal to full registry sports.
- **Studio:** scheduling session screens should open Studio via `sessionPlanId` / `lineupId`; real injury status on tokens from safety RTP.
- **Commerce:** the order issuer name, a refund-blocked reason, a refundable amount on rows, per-field settings errors, and kit sizes.
- **Footbar:** pin the EPTS row delimiter against a real recorded response.
- **Announcements:** Arabic announcement content.
- **Ace Tennis Club fixture:** needs per-tenant module data.
- **From agent-tooling:**
  - **`pnpm audit` fails:**
    - `tar`: 1 critical, 3 high, pulled in by `uniwind-pro`;
    - `adm-zip`: 2 high, pulled in by the Sanity CLI.
    - Overrides or upgrades are a security decision 🔒.
  - **expo-doctor:** two copies of `react` (19.2.3 and 19.3.0), which need deduping.
  - **Import cycles:** 14 `import/no-cycle` errors in `packages/api/src/react/*` (the domain hook files and `index.tsx` import each other).
  - **Cross-package imports:** 4 relative imports reach outside their package:
    - `apps/studio/scripts/seed.ts` imports from `apps/web`;
    - `apps/mobile/scripts/tab-icons.mjs` imports `packages/brand`.
  - **Landing cache:** the OpenNext incremental cache needs an R2 bucket 🔒.
  - **Mobile OTA:** `eas init` + `eas update:configure` 🔒 (adds projectId, updates.url and runtimeVersion to app.json).
  - **Lint and format:** 34 lint errors and 209 warnings; 304 of 935 files need formatting. All of this goes to 2A-1.
  - **Commit hooks:** the lefthook pre-commit fails until 2A-1 lands. Use `LEFTHOOK=0` for the Phase 1 commits.
- **From agent-identity:**
  - **Face ID:** install `expo-local-authentication` (in 2B-1), then build the real `BiometricGate`.
  - **Backend:** the backend identity service (Better Auth server + `POST /identity/lookup` + `POST /identity/switch-tenant` + authHandler), for 2C-1.
  - **Console session flag:** give the console session a separate signed-in flag before moving to cookie sessions (a null token currently means signed out).
  - **Account screens:** the 2FA challenge screen, social sign-in buttons, and passkey / session / 2FA settings screens on console and mobile.
- **From agent-i18n:**
  - ✅ **Arabic review:** `locales/ar.json` accepted by the owner on 2026-09-28. A native-speaker pass is optional before launch.
  - **Language restart:** add `expo-updates` in 2B-1, so switching language restarts the app itself instead of telling the user to close and reopen it.
  - **Device check:** check Arabic plural and relative-time formatting on Hermes.
  - **Verify gate:** add `pnpm --filter @academorix/i18n check` to `verify` once the shell files settle.
  - **Remaining screens:** translate every screen beyond the shell (2B-2 / 2B-3).
  - **Scope switcher:** move tenancy's "All …" label to the `scope.all` key.
  - **Settings:** a Hijri toggle.
- **From agent-landing:**
  - **Sanity import:** 🔒 the human imports the new docs, English first:
    - `npx sanity dataset import seed/landing.ndjson production --missing`, which adds the features and demo pages;
    - then `seed/landing-ar.ndjson --missing`.
  - [x] **Sanity v6 upgrade** (done 2026-09-28, agent-sanity-v6): one change before `sanity deploy`. Three things moved with it:
    - `engines` → Node 22.12;
    - TypeGen renames `_QUERYResult` → `_QUERY_RESULT`;
    - document-internationalization 6 needs `sanity-plugin-internationalized-array`.
  - **Emails:** a `lead-received` email template (currently `announcement` is used). A live Resend test needs `ResendApiKey` 🔒.
  - **Rate limiting:** a shared rate-limit store before launch (the current one is in-memory per isolate).
  - **Arabic gaps:** Arabic OG images, Arabic body copy and Arabic form labels.
- **From agent-iam:**
  - Grant endpoints to replace the in-memory access store.
  - Audit events when grants change.
  - Pass the active scope to console access control.
  - Retire the domain `COMMERCE_PERMISSIONS`.
  - Fixture checks that are still inline and should move to the backend iam: DSL rota, medical on-duty window, studio ownership, wearables `canSee`, payer-only billing, coach-only attendance, notification audiences.
- **From agent-audit:**
  - Add `audit.reveal_pii` + `audit.reveal_special` (restricted; DSL only) to the iam catalog, and remove the demo reveal grant from owner.
  - Audit scheduling, studio, wearables and grant writes.
  - Move the family "who viewed" view to `guardianAccessLog()` (currently written twice).
- **From agent-forms-analytics:**
  - PostHog RN SDK (needs expo-application / device / file-system / localization) + a native consent sheet (2B-1).
  - Port the remaining create flows and the landing forms to `defineForm`.
  - Env values + PostHog/GA4 projects + Search Console 🔒.
- **From agent-console-ux:**
  - **Maps provider:** choose a production map tile provider 🔒 (MapTiler / Mapbox / Stadia; CARTO free is dev only).
  - **Nav params:** make pages read the nav deep-link parameters (`?tab=card`, `?status=clearance`, `?view=board`).
- **From agent-front-desk:**
  - **Request APIs:** playing-up, discount and leave requests need real APIs in their modules (currently held in the front-desk fixture).
  - ~~**Document decline:** M2 needs a document reject action.~~ ✅ `rejectDocument` (agent-care, 2026-09-29); the approvals inbox's Decline now calls it.
  - **Kit:** wristband / card support and a live check-in wall monitor.
  - **QA:** simulator QA of the mobile front-desk screen.
- **From agent-finance-ops:**
  - Real receipt upload (files service).
  - WPS employer id / routing code as tenant settings.
  - Pay profiles for non-coaching staff via M8 staff records.
  - Cash refunds at the desk (a card refund currently credits cash).
  - Branch budgets; a P&L per currency (KSA entity).
- **From agent-enrollment-crm:**
  - A public registration page on the landing.
  - A staff stepped "Registration" create flow (the stub is still there).
  - Notifications / emails for offers and registration decisions.
  - Trials to move to M3 Teams → Trials.
  - Offer payment via a commerce order.
  - A backend scheduled job for offer expiry + auto-offers.
- **From agent-facilities-globalid:**
  - Global ID needs a platform person-registry service with its own database, plus the data-residency decision 🔒.
  - A refund flow for paid hires; external hirer accounts; recurring hires; `expo-clipboard` for copying IDs.
- **From agent-development:**
  - Notifications for awards / results / fixture changes; tenant-editable norms; a pathway editor UI.
  - Tennis ladders and tournament group stages.
  - Mobile coach PB review / test entry; certificate image export (view-shot).
  - A `/schedule?event=` deep link.
  - Visual check of the fixture / session / certificate drawers when opened from a URL.
- **Repo-wide:** the `import/no-cycle` pattern in every `packages/api/src/react/*.tsx` (hooks import `useApi` from `./index`). Fix it in 2A-1 by moving `useApi` to its own module.
- **From agent-qa:**
  - **Maestro:** `subflows/launch.yaml` clears the app state, which also wipes the debug build's saved Metro address (`RCT_jsLocation`), so it falls back to 8081 and loads the wrong bundle. Before running flows, do `xcrun simctl spawn <Pro UDID> defaults write app.academorix.mobile RCT_jsLocation localhost:8082` in `pnpm e2e:mobile`, or don't clear state; then re-run the 3 flows.
  - **Bugs:**
    - Access grants aren't audited or enforced server-side (a pinned expected-failure test).
    - The audit "Record" column shows raw ids.
    - Refund row actions are named by raw timestamp.
    - Nested-button pattern in `athletes-view`, `page-shell`, `inline-edit` and `report-view`.
    - The landing "Sign in" link falls back to localhost when the env var isn't set.
    - Landing form errors should use `role=alert`.
  - **Accessibility (axe):**
    - Settings tooltip triggers have no name.
    - Schedule Week tab has an invalid ARIA value (critical).
    - Low contrast on today's date header; the time grid can't be scrolled by keyboard.
    - Overview KPI `dl` structure.
    - `/demo` has 3 contrast failures.
- **Backend integration gaps (from be-people / be-money / be-client):**
  - ✅ iam subscribes to `people.guardian-linked` to grant / revoke the guardian role (agent-wiring, 2026-09-29).
  - ✅ Commerce reports the first invoice / pay link back to people (`invoice-issued-for-registration`).
  - ✅ Structure publishes team / season / age-rule / window events (tenancy owns them: `structure.ts`); people, scheduling, development, competition, reports, safety subscribe.
  - ✅ Scheduling publishes trial sessions (`trial-session-changed`).
  - ✅ Rate-limit the public registration endpoints (cache counter per IP hash + tenant: 60 option reads / 10 submits per hour).
  - ✅ Tests for the commerce ↔ facilities booking handlers (`commerce/wiring.test.ts`).
  - ✅ Identity `GET /identity/me`; `PATCH /account` (renameAccount), `GET` / `PATCH /settings/:key` (tenancy). The http client's `me()` still uses the fixture shadow — mapping it is be-client's.
  - Align the remaining read shapes so be-client can map them over HTTP (wrapped lists, path ids, split `athlete()`).
  - Magic link / 2FA in http mode on the console.
- **Landing:** Tailwind scanned build output (`.next-e2e`) and emitted invalid CSS. Fixed with `@source not` for `.next`, `.next-e2e` and `.open-next` in `globals.css` (2026-09-29).
- **Cross-service subscriptions still to wire (integration wiring pass):**
  - ✅ notifications ← `wearable-connection-changed`;
  - ✅ ledger ← `wearable-cost-incurred` (finance: Footbar vendor + payable → commerce ledger);
  - ✅ commerce accepts the synthetic walk-in payer per academy (front-desk day passes);
  - ✅ iam ← `people.guardian-linked`;
  - ✅ calendar-sync ← `tenancy.staff-changed` (staff links);
  - ✅ front-desk ← the safety pickup/verify endpoint + medical-alert flag (blocked + released pickup tested);
  - map the new endpoints (wearables, calendar-sync, front-desk, finance, notifications) in the `@academorix/api` http adapter.
- **From be-growth (for the integration wiring pass):**
  - **people:**
    - ✅ mirror `card-updated` onto enrollment attributes;
    - ✅ send gender / photo consent / the athlete's own login to development (`athlete-updated`);
    - ✅ add a `lead-changed` topic.
  - **scheduling:**
    - ✅ subscribe to `fixture-changed` → create the match event → call `competition.linkFixtureEvent`;
    - ✅ add per-athlete marks to `attendance-submitted`;
    - ✅ add venue and home/away to `session-changed`.
  - ✅ **notifications:** consume `report-digest-requested` and `award-issued`.
  - ✅ **structure:** team events, replacing the `syncTeam` calls into development / competition / reports / people.
  - ✅ **safety:** learn athletes from scheduling rosters too (`roster-changed`).
- _(Phase 1 agents append their follow-ups here.)_

---

## 2A. Sequential prep (one agent, in order)

### 2A-1 · Format and lint pass: `agent-format`

- Run `pnpm format` across the repo, then `oxlint --fix` for the safe rules.
- Hand-fix the remaining lint errors, no behaviour changes, and make `pnpm verify` (full: format + lint + typecheck + test + build) green.
- The lead commits this as `style: format and lint pass`, **before** 2B starts, so every 2B diff stays readable.

---

## 2B. Parallel batch

### 2B-1 · Native rebuild: `agent-native`

- Install every module in §0 in one go, then rebuild the dev client for the iPhone 17 Pro: `expo run:ios --device <Pro UDID> --port 8082`, with `LANG=en_US.UTF-8`.
- Replace each stub with a real adapter:
  - QR scan on pickup verify;
  - photo capture/upload (local object URL until storage exists);
  - `PushAdapter` over expo-notifications (dev only, no APNs keys);
  - add to calendar;
  - player card share as image;
  - the Stripe card sheet (test mode only; publishable key by env NAME; no secret);
  - Skia board renderer, keeping the SVG fallback;
  - Face ID `BiometricGate`;
  - the Footbar OAuth browser session;
  - native date/time pickers in the forms adapter.
- Update the permission primers and `app.json` usage strings (camera, photos, calendar, Face ID, notifications).
- QA each flow on the simulator.
- **Status (agent-native, 2026-09-28): ✅ built and installed on the iPhone 17 Pro; adapters live.** Details and follow-ups in TASKS.md → "Native rebuild (agent-native)". Open items: Stripe PaymentSheet needs a SetupIntent endpoint (the test-mode native card field ships now), Android image share needs `expo-sharing`, no storage upload yet (local `file://` + pending index), PostHog/Stripe keys are unset (human), the duplicate `react` is not safely dedupable (web apps pin 19.3.0, RN 0.86 needs 19.2.3).

### 2B-2 · Mobile i18n + RTL + accessibility: `agent-mobile-intl`

- Adopt `@academorix/i18n` in every mobile screen, with Arabic strings and RTL layout QA on the simulator (flip, icons, charts, number alignment).
- VoiceOver labels and dynamic type on every screen.
- Light-mode QA for every persona.

### 2B-3 · Console i18n + accessibility: `agent-console-intl`

- Adopt `@academorix/i18n` on every console page, with Arabic strings and RTL QA (DataGrid, drawers, Agenda, Coach Studio board mirrored or not, by design decision).
- A WCAG 2.2 AA pass (focus order, labels, contrast in light and dark).

### 2B-4 · Offline attendance and RSVP: `agent-offline`

- A mutation queue on mobile, persisted (SQLite or MMKV if already present; otherwise AsyncStorage) and replayed with idempotency keys.
- Conflict records surface in a coach "needs review" inbox, plus offline banners.
- No sync engine (not-built list).
- Tests for replay and conflicts.

### 2B-5 · Modules: performance and reports: `agent-reports` ✅ on fixtures (2026-09-28; sending waits on Resend)

- **Attendance analytics:** by team, coach and athlete, with streaks and drop-out risk.
- **Reports:** revenue, arrears ageing, retention/churn, coach utilisation, capacity.
- **Built with:** the HeroUI Pro charts (`area`, `bar`, `radar`, `kpi`).
- **Formats:** export to CSV/PDF, and scheduled email reports (templates in `@academorix/emails`).
- **Mobile:** the owner snapshot on mobile.

### 2B-6 · Modules: squads and sessions: `agent-squads`

- Rosters, trials pipeline (HeroUI Pro `kanban`), training sessions, matches (fixtures, results, lineup from Studio), private sessions (booking + pricing via commerce), make-up sessions + credits.
- Stepped create flows with the scope picker, on mobile and console.

### 2B-7 · Modules: messaging, documents, medical (M11): `agent-care`

- **Messaging:** coach ↔ guardian threads under the safeguarding rules. There is no 1:1 with a minor, a guardian is always copied, retention applies, and staff can't delete. It covers announcements, read receipts and attachments.
- **Documents:** upload, expiry, verification queue and e-signature for waivers.
- **Medical (M11):** its own module boundary, with clearance feeding eligibility and Studio injury status. Access is logged, reusing the safety medical card policy.
- ✅ Done on fixtures (2026-09-29) — see TASKS.md "Messaging, documents & e-signature, medical (agent-care)".

### 2B-8 · AI coming-soon surfaces: `agent-ai-preview`

- Mobile "Coming soon" cards: the parent weekly summary and the athlete assistant.
- The console AI pages are polished and linked from their contexts: coach session, athlete profile, owner dashboard.
- Waitlist capture through the forms package.
- No model calls.

### 2B-9 · Landing and Studio: `agent-landing-2`

- Rename `apps/web` → `apps/landing`, updating the workspace, turbo, CI, launch config and docs.
- The academy public-site content model in Sanity, plus the console "Website" section via a Refine `sanityDataProvider`. Reads go to the CDN; writes go through a backend stub, and the write token never reaches the browser.
- Studio roles for the marketing team.
- [x] The Sanity **v6 upgrade** — done 2026-09-28 (agent-sanity-v6).

### 2B-10 · QA automation: `agent-qa`

- Playwright E2E for console and landing:
  - console: sign-in, register athlete, transfer, schedule drag, refund approval, send announcement, settings save;
  - landing: nav, pricing estimator, forms, `/ar`.
- Maestro mobile smoke per persona.
- Wire everything into CI `verify` (as a separate job).
- ✅ Playwright done on fixtures (2026-09-29): `tests/e2e`, 82 tests green, CI job `e2e`, `pnpm e2e`. Maestro flows written (`apps/mobile/.maestro`), run blocked until the dev client is rebuilt with the new native modules. See TASKS.md "QA automation (agent-qa)".

### 2B-11 · Desktop: `agent-desktop`

- A Tauri v2 shell around the console build, with deep links, window state and an auto-update config. Code signing waits on you (certificates).
- A CI build job, without release.

---

## 2C. Backend foundation (needs your go-ahead)

The go-ahead confirms Encore.ts as the backend, and the region / residency choice.

### 2B-12 · Console page layouts, maps, floating drawers: `agent-console-ux`

- [x] `PageShell` (document ≤720 · list wide + sticky toolbar · canvas full-bleed + Focus) in `apps/console/src/components/dashboard/layout/`; table pages via `ResourcePageHeader` → list; Season detail → document; Schedule + Coach Studio board → canvas.
- [x] Schedule: Day / Week / Month / Resources / List / **Map** (HeroUI Pro Map), docked session drawer (grid stays visible), filters in a slim rail, `?view=` deep link; conflict preview unchanged.
- [x] List ↔ map on Structure (branches); `Branch.location` + `SchedulingResource.location` (optional `GeoPoint`) with fixture coordinates.
- [x] Floating right drawers (8px inset + `--radius`×2) for RouteDrawer / OverlaySheet / StackedDrawer / RouteFocusSheet; bottom sheets unchanged.
- [x] `nav.ts` status sync + dev-only duplicate-id check.
- [ ] Trials kanban → canvas and a Facilities page with list ↔ map, once those pages exist (enrollment-crm / facilities-globalid).

### 2B-13 · Console audit: pickers, segments, notifications, families, responsive: `agent-console-audit` ✅ (2026-09-29)

- [x] Header bell → floating notifications drawer (bottom sheet on phones): Unread / All segment, mark all read, inline actions, infinite scroll, Delivery log + Settings.
- [x] Every dropdown → HeroUI ComboBox (`EntityCombobox`, `ScopeCombobox` + header switcher, `EnumCombobox`), forms web adapter included; `check:pickers` in lint. Inventory + rule in TASKS.md "Console conventions".
- [x] `ViewSegment` (view of the same content) vs `PageTabs` (different panels, URL-synced); every Tabs / toggle group migrated.
- [x] `/families` built (households, drawer, link a guardian, filters, per-household private messages).
- [x] Page-audit crawler (`E2E_AUDIT=1`), all blank pages fixed, no-access states for front desk confirmed; phone header; responsive pass at 375 / 390 / 768 / 1024 / 1440; 375 + 1440 screenshot specs.
- [ ] Planned scaffolds: regions, rosters, trials, private sessions, registers, memberships list. API: `adminHouseholds`.

### 2C-1 · Platform services: `agent-backend-platform` ✅ foundation built (2026-09-28, agent-backend-foundation)

> Done: `services/` (Encore.ts + MikroORM 6 + Postgres) with tenancy, identity, iam, audit; `@academorix/db`;
> isolation + migrations tests per service; EXPLAIN test; `seed:dev`. Details and the service template:
> `services/README.md`; log: TASKS.md "Backend foundation". Still open: deploy, `BetterAuthSecret` 🔒,
> email delivery for magic links, audit IP/UA hashing (pepper secret), social providers 🔒.

- One Encore app with these services:
  - `identity`: the Better Auth server, a single `authHandler` → `AuthData`, and JWKS for mobile;
  - `iam`: a grants store, `check()` using `@academorix/iam`, and a cache;
  - `audit`: append-only, hash chain, fed by events;
  - `tenancy`: the scope tree with an ltree path and GiST index.
- Postgres with `tenant_id` + **RLS ENABLE + FORCE** on every tenant table, and `withTenant` / `withScope`.
- An isolation test per service.
- Secrets are declared by NAME only; you set the values.

### 2C-2 · Academy service: `agent-backend-academy`

- The product modules port from the fixture adapter to real endpoints (athletes, structure, seasons, scheduling, safety, notifications, commerce ledger, studio, wearables). The domain package stays the rules source.
- Idempotency on every write; cursor pagination; prefixed public ids.

### 2C-3 · HTTP client + app swap: `agent-client`

- An `AcademorixClient` HTTP adapter (generated from Encore, or hand-typed against the contract), with auth headers and a validated `X-Scope-Path` hint.
- Console Refine providers and mobile swap to it behind a flag; the fixture stays available for demos and tests.
- **Status (2026-09-29, agent-be-client):** built — `packages/api/src/generated/` (+ `gen:client:check` in CI), `@academorix/api/http` with an explicit method map and per-service switch (fixture fallback signed in as the same person), console on Better Auth's cookie (`signedIn` state fixes "null token = signed out"), mobile on bearer → JWT with refresh. Flags `VITE_API_MODE` / `EXPO_PUBLIC_API_MODE` (default fixture). 14 of 406 methods http by default, 81 more mapped and waiting for their service's reads. Smoke test (`smoke:http`) written; not yet run. Detail + coverage table: TASKS.md.

### 2C-4 · Integrations: `agent-integrations`

- The Footbar OAuth callback, encrypted token store, single-flight refresh and webhook endpoint with a queue.
- Resend delivery and push via Expo push.
- Stripe Connect webhooks, verified.
- Calendar sync (Google / Microsoft).

---

## Needs you before or during Phase 2

- [ ] **Git remote** (GitHub or GitLab), so CI can run.
- [ ] **Apple Developer and EAS accounts**, for native builds beyond the simulator.
- [ ] **Stripe test account**: the test publishable key name set in the vault, for 2B-1.
- [ ] **Decisions:**
  - ~~Sanity v6 upgrade~~ — done 2026-09-28;
  - RTL mirroring of the Coach Studio board;
  - Arabic vs Western digits.
- [ ] **Go-ahead for 2C (backend):**
  - confirm Encore and the hosting region;
  - the Postgres provider;
  - Better Auth social providers (Google, Apple, Microsoft).
