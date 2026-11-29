> Archived 2026-11-17. Status of the 2026-10-18 phase-2 test run; superseded by CI results and `docs/runbooks/TESTING.md`.

# Phase 2 — fix + test, status (2026-10-18)

Phase 1 ("implement only") landed ~250 PRs that were typechecked and linted but never tested.
Phase 2 ran every suite locally (this Mac, one heavy job at a time) and fixed root causes.
Nothing was deployed.

## What ran, before → after

| Suite | Before | After |
| --- | --- | --- |
| `encore test`, per service (41 groups) | every suite that reached identity failed to import (better-auth / OpenTelemetry); after that fix: 18 of 41 groups red, 114 tests failing (commerce 62) | 41 of 41 green |
| `encore test`, all at once (CI shape) | — | f082c70a+fixes: 2217 passed. After train 2d (3cbf0010): 9 failed / 2313 passed → with #603: 2328 passed, 1 load-flaky (EC2 box) |
| `SEED_COVERAGE=1 encore test lib/seed/coverage.test.ts` | 3 / 3 failing (4 seed areas red, 202 / 266 tables with rows) | still 3 / 3 failing (1 area red, 227 / 266) — see Remaining |
| `pnpm format:check` | 94 files unformatted | clean |
| lint (27 packages) | green | green |
| typecheck (31 tasks) | green | green |
| unit tests, non-backend (24 tasks) | 8 packages failing | 24 / 24 green |
| build | console over its bundle budget; web build fails in a worktree only (see Remaining) | console still over budget (1541.8 → 1517.7 KiB initial) |
| API e2e (`tools/scripts/api-e2e.sh`) | `encore run` could not start (twice: #503, #616) | 2535 / 23 failed (Mac, before #504); on main after train 2d + #616 (EC2): 2613 passed, 21 failed, 53 did not run |
| Console e2e (Playwright, console + console-mobile) | sign-in setup failed, 279 did not run | 122 passed / 140 failed / 10 flaky; after #511: 126 / 138 / 9. Remaining root cause: walkthrough tours autoplay over every page; harness fix (tours.autoplay off per persona) in the last PR, not yet re-run — the EC2 boxes have no HeroUI Pro licence token, so the console can't build there |
| `act` (EC2 box) | — | ci.yml `mobile` ✅; backend.yml `test` ❌ (the Encore daemon inside the act container: "error reading from server: EOF" — environment, the same suite is green natively); api-e2e.yml ❌ (API inventory stale; regenerated in #616). ci.yml `gate` needs NPM_FIGENTRA_TOKEN, desktop / mobile e2e need macOS + licence tokens, release deploys: not run. 1 of 3 runnable jobs green |

## PRs merged (all `--admin`, off main)

- #497 vitest: drop the `module` resolve condition (Node loaded OpenTelemetry's bundler build)
- #498 oxfmt the 94 files train 2c left unformatted
- #499 workspace unit tests green (domain slug order, i18n allow-list + copy, backend-kit dist, console / mobile / web / studio tests and fixes)
- #500 services: encore test green per service (jsonb `?` placeholder, ltree rebase on scope moves, reconciliation array, webhook replay, pay links, check-in replay, referrals prefix, sandbox slug, audit catalogue, secret sentinel, entity/migration drift; corrected tests)
- #501 Yjs (Live Board doc session) loaded on demand, out of every app's first load
- #502 seed: demo families accept their invites (guardian links were all `pending_claim`)
- #503 `encore run` crashed: `@react-pdf/renderer` not resolvable from services (would break any Encore build)
- #504 API e2e findings: athlete event map cross-tenant 200 → 404; push token validated on delete; stale invite scenario
- #511 onboarding: Finish later was dropped while a flush ran, so the journey reopened on every page
- #603 train 2d regressions: dunning dates, audit action, fx / billing / support tests
- #616 `encore run` died on `@academorix/forms/stored` (tsconfig path)
- #617 this status doc + e2e harness (tours off per persona, `CI_LOCAL_E2E_ARGS`)

## Staging migration check (read-only, Encore Cloud MCP, app academorix-xt52, env staging)

`tenancy.schema_migrations` = **version 11, dirty false**. Neither `15_*` was ever applied
there, so the double-15 question doesn't arise on staging: the next deploy runs 12 → 19 in
order (12 tenant_closing, 13 account_members, 14 entity_bank_verification,
15 subscription_price_book, 16 custom_domain_purpose, 17 tenant_data_region, 18 tenant_sandbox,
19 custom_domain_lifecycle). 19 is safe: every statement is `IF NOT EXISTS` / `DROP … IF EXISTS`,
it only adds columns and the `custom_domain_index` table, and its backfill uses the
`app.bypass_rls` migration policy (3_signup pattern). 16 doesn't depend on 19.
Other services' renumbered migrations were not checked on staging.

## Remaining (max two attempts each, then stopped)

1. **Console bundle budget** (`ci/scripts/console-bundle-budget.mjs`, part of `pnpm build`):
   initial 1517.7 KiB gzip vs 1341 KiB; total 3586 vs 3455; largest chunk 751 vs 691.5.
   Tried: `sideEffects: false` on api / collaboration (no change); lazy Yjs (−24 KiB, #501).
   The entry still carries `@academorix/api` (~1.7 MB source), Sentry (static import in
   `main.tsx`), zod, rrule, dnd-kit, react-resizable-panels. Needs a deliberate split
   (lazy Sentry init, route-level hooks) or an owner-reviewed budget raise — the script says a
   number is raised only in a reviewed change that says why.
2. **Seed coverage** (CI runs it after `encore test`):
   - area.records: the document-file upload PUTs to the API's own `/file-uploads/:token`; under
     `encore test` there is no HTTP listener at `apiBaseUrl`, so it answers 404. Needs the
     seed to store test bytes another way, or the files service to expose an internal upload.
   - 39 tenant-owned tables phase 1 added have no demo rows: attendance (access_credentials, checkin_logs, gates), commerce (booking_fundings, credit_rules, debit_notes, entitlement_entries/grants/txns, payg_rates, policy_versions, price_versions, reconciliation_runs, zatca_credentials, zatca_submissions), development (coach_notes, dev_settings), finance (staff_achievements, staff_benefits, staff_documents, staff_experience), frontdesk (cashier_sessions, till_movements), identity.api_keys, medical (clearance_reminders, injury_entries), notifications (background_jobs, email_suppressions, notification_template_overrides, provider_credentials, short_link_scans, short_links, whatsapp_contacts), scheduling.session_bookings, studio (map_events, studio_formations), tenancy (custom_domains, sample_records, tenant_subscriptions)
3. **API e2e** (before the #504 fixes; not re-run since):
   - development (6): a coach gets `athlete not found` for a seeded athlete on their team —
     development's read model (`canSeeAthlete`) doesn't cover the coach's grant path; not
     diagnosed.
   - `Daniel Costa can't be assigned` (2): `/dev/seed` gives coaches no credentials (only
     `runDemoSeed`'s care world does), and the staff-clearance gate now blocks them.
   - scheduling series: the seeded coach is double-booked by a seeded match.
   - households: finance and medical read `/people/households` (they hold `athletes.view`);
     the scenario says only editors should — policy decision for the owner.
   - commerce discounts / idempotency, documents signature, enrollment leads / registrations,
     facilities hold, front-desk approvals, marketing audience preview (`reachable` missing)
     and campaign id prefix (`mca_` vs expected `cmp_`): wire / scenario drift, not
     investigated.
4. **Web build in a git worktree**: Turbopack can't follow the licensed-package symlink
   (`@heroui-pro/react` → main checkout) outside the project root. Builds fine with a real
   copy; not a CI problem (CI installs with the token).
5. **Product gap found**: cancelling an order leaves its invoice issued (the receivable stays);
   #500 only kills the pay link for it.
6. **Content**: gymnastics and athletics are in the sport registry but the landing copy still
   says "planned".
7. `ci.yml` (the figentra gate) is a reusable workflow from a private repo that needs
   `NPM_FIGENTRA_TOKEN`; not run under `act` (secrets stay out of agents). backend.yml's test
   job is the act target.

5b. `encore test`: platform/onboarding "sample data … removes in one click" polls a job status
   and saw `running` once on a loaded box (passes on the Mac and on an idle box): timing-flaky.

## Ready for a staging deploy?

Backend: yes, from `main` at or after #616 — the full `encore test` is green, `encore run` starts,
the tenancy migrations 12 → 19 apply in order on staging (see above). Not deployed (phase 2 was
told not to). Before prod: the console bundle budget decision, the console e2e re-run with the
tours fix (needs the HeroUI licence on the runner, or the Mac), the 21 API e2e failures above,
and seed coverage if CI keeps it as a gate.
