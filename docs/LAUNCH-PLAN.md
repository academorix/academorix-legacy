# Academorix — 2-day launch plan

Owner: Figentra Technologies FZ-LLC · Plan date: 2026-09-30 · Launch window: **Day 1 = Thu 1 Oct, Day 2 = Fri 2 Oct**

## 0. What "launch" means in 2 days (be honest about scope)

A **pilot launch**: the landing is public, self-serve sign-up is open, and the first academies run
their **core week** on the real backend. Everything not wired to the backend by Day 2 is **hidden
behind a "Coming soon" flag** in production — no fixture (demo) data ever ships to a real academy.

| In the pilot (real backend)                                     | Hidden until wired (flag)                 |
| --------------------------------------------------------------- | ----------------------------------------- |
| Sign-up, academy, branches, staff invites                       | Studio, competition, wearables/Footbar    |
| Athletes, families & guardians, enrollment/CRM                  | Payroll, expenses, finance ops            |
| Schedule, matches, attendance, registers                        | Front desk (visitors, day passes)         |
| Goals, assessments (existing development)                       | Reports & analytics beyond dashboard KPIs |
| Invoices + payments (Stripe **test** until Connect is approved) | Safeguarding case management (DSL)        |
| Notifications: email (Resend) + in-app; push if APNs/FCM ready  | AI (already "coming soon")                |
| Safe pickup + incidents (safety core), medical **status only**  | Messaging threads (announcements stay)    |

**Current state:** 102/454 API methods on http (22.5%), 36 "ready", 316 fixture. The pilot needs
roughly **+120 methods** wired (the "in the pilot" column). That is the Day 1 target.

## 1. The locked team (max 4 agents at once + the coordinator)

Agents are fixed to their lane and model for the whole plan. No agent is started outside this table.

| ID                      | Lane                                                                                                                                                                                                                                                                                                                           | Model                   | Owns (files)                                                                                  | Day 1     | Day 2                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------- | --------- | ----------------------- |
| **COORD**               | Coordination, commits, reviews, owner comms                                                                                                                                                                                                                                                                                    | Opus 5.5 (this session) | `LAUNCH-PLAN.md`, `BACKLOG.md`, commits                                                       | ✅        | ✅                      |
| **BE-1**                | Money: invoices, payments, memberships, wallets, orders, refunds, Stripe (test) + Connect onboarding skeleton                                                                                                                                                                                                                  | **Opus 5.5**            | `services/money/commerce`, `services/money/finance` (invoices only), their `packages/academorix/api` routes/fixtures | ✅        | ✅ (Connect + webhooks) |
| **BE-2**                | Operations: notifications (Resend email, in-app, Expo push), safety core (pickup, incidents, ratios), medical status counts, announcements, documents/files                                                                                                                                                                    | **Opus 5.5**            | `services/{notifications,safety,medical,documents,files}`, their routes                       | ✅        | ✅ (hardening)          |
| **FE-1**                | Connect & harden apps: http mode by default for staging/prod, **no fixture fallback in prod**, module flags ("Coming soon"), loading/error/empty states, settings P0 (hide fake controls: API keys, fake billing, Stripe drawer, security toggles, ID formats; Users & access on `/iam/grants`; Plan page from `tenant_plans`) | **Sonnet 5.5**          | `apps/console`, `apps/mobile` data/config layers, `packages/academorix/api` client/mode                  | ✅        | ✅                      |
| **UI-1**                | Mobile UI (one stream at a time): C repair → A charts → B timelines/table/agenda → D buttons/forms                                                                                                                                                                                                                             | **Sonnet 5.5**          | the stream's file list in `docs/MOBILE-UI-AUDIT.md`                                                | ✅ (C, A) | ❌ paused for QA        |
| **QA-1**                | Tests & release: e2e on the real backend, `smoke:http --record`, contract tests, deploy dry-runs, staging e2e, Maestro, go/no-go checklist                                                                                                                                                                                     | **Sonnet 5.5**          | `tests/`, `packages/academorix/api/scripts`, `ci/`                                                       | ❌        | ✅                      |
| **DOC-1** (short tasks) | Regenerate `BACKLOG.md`, update STATUS/TASKS, release notes, changelog                                                                                                                                                                                                                                                         | **Haiku 4.5**           | docs only                                                                                     | 1 run     | 1 run                   |
| **COPY-1** (optional)   | Arabic console translation batch for pilot screens                                                                                                                                                                                                                                                                             | **Fable 5.1**           | `packages/figentra/i18n` catalogs + pilot screen strings                                               | ❌        | ✅ if time              |

Rules for every agent: own files only (re-read shared files before editing), two-layer tenant
isolation + RLS on every new table, `encore test` + typecheck/lint green before handing back, no
commits (COORD commits), no secrets in files, never touch the iPhone 17 Pro Max / port 8081.
Concurrency cap: **4**. If an agent stalls or the network drops, COORD resumes the same agent
(same ID, same model) — never a duplicate.

## 2. Day 1 — Thu 1 Oct: wire the pilot backend

| Time (GST)  | Who                   | Work                                                                                                                                                                                                         | Exit check                                                                                            |
| ----------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| 08:00–09:00 | **Owner**             | Owner actions A1–A6 (§4) — they are the critical path                                                                                                                                                        | secrets synced, Encore Cloud linked                                                                   |
| 08:00–09:30 | UI-1 (Sonnet)         | Repair stream C (12 half-finished files: missing i18n keys, sheets, Pill/Avatar/Card/Empty) → mobile typecheck green                                                                                         | mobile typecheck/lint/test green                                                                      |
| 08:00–13:00 | BE-1 (Opus)           | Commerce + invoices + memberships + wallets + orders/refunds reads/writes on http; switch `commerce`/`finance` services on; memberships pause/resume/cancel/plan; family `family` home read (payer, balance) | `encore test` green, contract tests per method                                                        |
| 08:00–13:00 | BE-2 (Opus)           | Notifications (inbox, preferences, delivery log, announcements) + Resend email + Expo push; safety pickup/incidents/ratios/consents; medical status counts; documents + files (signed URLs)                  | `encore test` green                                                                                   |
| 08:00–13:00 | FE-1 (Sonnet)         | Module flags + "Coming soon" screens; prod build refuses fixture mode; http mode for staging; settings P0 cleanup; Users & access on `/iam/grants` + staff invites; Plan page reads `tenant_plans`           | console + mobile run on the local backend for pilot screens with **zero fixture calls** (network log) |
| 13:00–13:30 | COORD                 | Merge window: full checks, commit per lane, update plan                                                                                                                                                      | all green                                                                                             |
| 13:30–18:00 | BE-1                  | Rosters/registers/regions/private-sessions endpoints (the 22 console-page endpoints) for pilot modules; Stripe PaymentIntent + SetupIntent (test) end to end                                                 | `encore test`; pay an invoice in test mode                                                            |
| 13:30–18:00 | BE-2                  | Notification fan-out for pilot events (RSVP, session changes, invoice issued, pickup), quiet hours; retention jobs for pilot data; audit coverage of writes                                                  | `encore test`                                                                                         |
| 13:30–18:00 | FE-1                  | Loading/error/empty/retry states on pilot screens; remove N+1 calls; mobile `me()`/family home/coach teams on http                                                                                           | manual click-through list passes                                                                      |
| 13:30–18:00 | UI-1                  | Stream A (charts/KPIs)                                                                                                                                                                                       | mobile checks green                                                                                   |
| 18:00–19:00 | COORD + DOC-1 (Haiku) | Commit, regenerate `BACKLOG.md`, Day 1 report to owner                                                                                                                                                       | report sent                                                                                           |

**Day 1 gate (go to Day 2 only if all true):** pilot methods on http ≥ 95% · `encore test` green ·
contract tests green · console + mobile pilot screens make no fixture calls · owner actions A1–A5 done.

## 3. Day 2 — Fri 2 Oct: staging, test, launch

| Time (GST)  | Who               | Work                                                                                                                                                                                               | Exit check                          |
| ----------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 08:00–10:00 | QA-1 (Sonnet)     | Deploy **staging**: Encore Cloud staging (AWS me-central-1), console + landing Cloudflare previews, EAS preview build (Android internal / iOS if Apple account)                                    | staging URLs up, health checks      |
| 08:00–12:00 | BE-1              | Stripe Connect onboarding (account link, status, payouts page) + Connect webhooks; payment failure capture                                                                                         | test-mode Connect account onboarded |
| 08:00–12:00 | BE-2              | Hardening: rate limits on public endpoints (Workers binding for landing forms), virus-scan hook decision, backups/PITR config, alerts                                                              | checklist                           |
| 08:00–12:00 | FE-1              | Fix staging issues; console + mobile against staging                                                                                                                                               | —                                   |
| 10:00–14:00 | QA-1              | **E2E on staging**: sign-up → academy → invite coach → add athletes → schedule → RSVP → attendance → invoice → pay (test) → pickup → notification; Arabic pass; phone widths; Maestro mobile smoke | all journeys green, bugs filed      |
| 14:00–16:00 | all               | Bug-fix window (P0/P1 only)                                                                                                                                                                        | zero open P0                        |
| 16:00–16:30 | COORD + **Owner** | **Go/No-go** (§5)                                                                                                                                                                                  | decision                            |
| 16:30–18:00 | QA-1 + COORD      | **Production deploy**: Encore prod, Cloudflare prod (`academorix.com`, `console.academorix.com`, `api.academorix.com`), Sanity webhook, Better Stack monitors, smoke on prod                           | prod smoke green                    |
| 18:00–      | COORD + DOC-1     | Launch notes, BACKLOG update, first-week watch list                                                                                                                                                | —                                   |
| optional    | COPY-1 (Fable)    | Arabic console strings for pilot screens                                                                                                                                                           | i18n check green                    |

## 4. Owner actions (critical path — none of these can be done by agents)

| #   | Action                                                                                                                                                                       | Needed by   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| A1  | Infisical: fill the "must have now" keys (names: `secret("…")` declarations in `services/`, listed in PENDING-TASKS.md item 67; `SECRETS-NEEDED.txt` was removed) (+ `BetterAuthSecret`, `ResendApiKey`, Stripe **test** keys) and the 2 GitHub variables                     | Day 1 09:00 |
| A2  | Encore Cloud: create/link the app (`cd services && encore app link`), choose **AWS me-central-1**, then run the sync script                                                  | Day 1 09:00 |
| A3  | Cloudflare: `academorix.com` zone on the account; API token (#18)                                                                                                            | Day 1 12:00 |
| A4  | Resend: verify the sending domain (SPF/DKIM); decide sender (`@academorix.com` recommended)                                                                                  | Day 1 12:00 |
| A5  | Stripe: account + **Connect** application; confirm UAE (and KSA) support; test keys                                                                                          | Day 1 12:00 |
| A6  | Apple Developer Program (paid, org enrolment can take days) + Google Play Console — **iOS TestFlight is blocked without it**; Android internal testing is the Day 2 fallback | start Day 1 |
| A7  | Better Stack status page + DNS for `status.academorix.com`                                                                                                                   | Day 2 12:00 |
| A8  | Legal: lawyer review, or accept launching the pilot on the "Pending legal review" drafts with a signed pilot agreement per academy                                           | Day 2 16:00 |
| A9  | Revoke the 2 old Sanity tokens; run the pending Sanity import (landing polish + legal)                                                                                       | Day 1       |
| A10 | AI: none needed for launch (AI stays "coming soon")                                                                                                                          | —           |

## 5. Go / No-go checklist (Day 2, 16:00)

- [ ] Every pilot journey in §3 green on staging, in English and Arabic, desktop and phone
- [ ] `encore test`, contract tests, console + landing e2e green on the release commit
- [ ] No fixture mode in production builds (verified on the built console bundle)
- [ ] Tenant isolation tests green for every new table; RLS FORCE verified in staging DB
- [ ] Payments: test mode works end to end; **live payments only if Connect is approved** (else invoices are pay-by-transfer/cash for the pilot)
- [ ] Email delivery verified (sign-up verification, invoice, RSVP reminder)
- [ ] Backups/PITR on; restore tested once on staging
- [ ] Monitoring + alerts on (Encore tracing, Better Stack uptime for landing, console, API)
- [ ] Rollback plan ready: previous Encore deploy + previous Cloudflare version, one command each
- [ ] Legal decision A8 recorded
- [ ] Owner sign-off

## 6. Testing plan

| Layer                     | Tool                                                       | Owner        | When                                        |
| ------------------------- | ---------------------------------------------------------- | ------------ | ------------------------------------------- |
| Unit + domain             | vitest                                                     | each agent   | every change                                |
| Backend + isolation       | `encore test`                                              | BE-1, BE-2   | every change; full run at each merge window |
| Contract (fixture ↔ http) | `contract.test.ts` + `smoke:http --record`                 | QA-1         | Day 1 evening, Day 2 morning                |
| Console / landing e2e     | Playwright (`E2E_ONLY=console`, landing)                   | QA-1         | merge windows + staging                     |
| Mobile                    | Maestro smoke (3 flows) + manual device pass               | QA-1         | Day 2                                       |
| Staging journeys          | Playwright against staging URLs                            | QA-1         | Day 2 10:00–14:00                           |
| Security                  | rate limits, auth boundaries, secrets doctor, `pnpm audit` | BE-2 + COORD | Day 2                                       |
| Accessibility / RTL       | axe + RTL spec                                             | QA-1         | Day 2                                       |

## 7. Risks (and the fallback)

| Risk                        | Fallback                                                                  |
| --------------------------- | ------------------------------------------------------------------------- |
| Owner actions late (A1–A5)  | Day 2 slips; nothing can deploy without secrets + Encore Cloud            |
| Apple account not ready     | Android internal testing + console on iPad/phone browser for the pilot    |
| Stripe Connect not approved | Invoices without online payment for the pilot (transfer/cash marked paid) |
| Wiring slips past 95%       | Hide the unfinished module behind its flag; never ship fixtures           |
| Network drops kill agents   | Resume the same agent ID; merge windows keep work committed               |
| Legal review not done       | Pilot agreement + draft notice (owner decision A8)                        |

## 8. After launch (week 1)

Monitor errors and slow endpoints daily · wire the hidden modules in priority order (competition,
messaging, reports, studio, front desk, finance ops) · Arabic console translation · mobile UI
streams B and D · settings rebuild · Apple TestFlight once the account is approved.

### Organizations and academies, Stripe-style (owner-approved 2026-09-30, post-launch, ~1.5–2 days)

The data model already has the shape: `accounts` (`acc_…`) = organization, `tenants` (`ten_…`) = academy,
`business_entities` already shared across an account. What to build:

1. **Backend (tenancy + iam):** `account_members` (owner/admin/viewer; org admin reaches all or chosen
   academies, layered on per-academy grants). Endpoints: `GET /me/organizations` (switcher),
   `POST /organizations/:id/academies` (create inside the org — shares entities, members, reporting),
   `POST /academies` (separate org + academy, same as sign-up), `POST /organizations`, move an academy into an org.
2. **Organization home:** roll-up of athletes, revenue, overdue invoices, open safeguarding flags from an
   event-fed read model. RLS stays per academy — no cross-tenant policy.
3. **Billing decision (owner):** plan per academy (today's `tenant_plans`) or per organization with
   per-academy limits — recommendation: per organization.
4. **Console:** Stripe-style switcher (organization → academies → Create), the two-option "Create a new
   academy" dialog, organization home and org members. Mobile unchanged.

Order: switcher + two-option dialog first (accounts already exist), then org members, then the roll-up.

### Apple Wallet and Google Wallet passes (owner-approved 2026-10-03, post-launch)

One product-agnostic passes service (issue, sign, update, revoke, scan); each pass type below builds on it.

| # | Pass | For | Builds on |
| --- | --- | --- | --- |
| 1 | Membership card — check-in QR, status updates on renew/lapse | athletes / guardians | front-desk check-in, memberships |
| 2 | Day passes and event tickets — single-use scan, lock-screen near venue/time | walk-ins, families | day passes, events |
| 3 | Next-session card — updates live on reschedule/cancel | families, coaches | scheduling, notifications |
| 4 | Pickup pass — time-limited, revocable, coach scans at release (extra safety review) | authorised pickup people | safety pickup codes |
| 5 | Wallet credit / gift card — live balance | families | commerce wallet |
| 6 | Trial invitation → converts to membership card | prospects | trials board |
| 7 | Player card and awards (collectible) | athletes | player cards, awards |
| 8 | Staff pass | coaches, staff | staff records |

- **Order:** 1–2 first, then 3–4, then 5–8.
- **Apple:** Pass Type ID + signing certificate (Encore `secret()`, value set by a human) and the pass web service for push updates.
- **Google:** Wallet issuer account + Google Cloud service account; "Add to Google Wallet" save links.
- **Privacy:** no special-category data (medical, child photo, safeguarding); first name + initial only on the face; the QR is a random token checked server-side, so a revoked pass's screenshot fails; every scan logged.
- **Owner can start now:** create the Apple Pass Type ID and apply for the Google Wallet issuer account (approval takes time).
- Card payments with Apple Pay / Google Pay are separate: enable them in Stripe and the PaymentSheet.

## 9. Owner decisions (2026-09-30)

- Plan and locked team approved; Day 1 wave starts on 2026-09-30 evening (ahead of schedule).
- If Stripe Connect is not approved by Day 2: the pilot runs **pay by transfer/cash** (academies mark invoices paid); online card payments switch on when Connect is approved.
- Legal: launch the pilot on the **"Pending legal review" drafts plus a signed pilot agreement** per academy; UAE lawyer review runs in parallel.
- Day 1 afternoon change (COORD, 2026-09-30): BE-2 (Opus) finished its operations scope early (64 methods on http) and is reassigned to the pilot endpoint gaps FE-1 found in a strict staging build — structure/seasons/teams/regions/sports/facilities, rosters and registers, matches, staff list + invites, overview/analytics reads, family home and coach teams. Its planned afternoon items (fan-out polish, retention, audit coverage) move to Day 2 morning.
- Email sender (owner, 2026-09-30): `notifications@academorix.com`. Resend must verify `academorix.com` (SPF/DKIM) — owner action A4.
- Stripe Connect enabled on the Figentra Technologies platform account (owner, 2026-09-30, AED). Remaining: platform branding + Express onboarding settings, test-mode keys into Infisical, webhook endpoints once the staging API URL exists (`/webhooks/stripe`, `/webhooks/stripe/connect`), then BE-1 Day 2: destination charges with `application_fee_amount`.
- Pricing (owner, 2026-10-03), replacing the 2026-09-29 pricing: **no Free plan**. Every sign-up gets a **15-day trial with Pro features, no card**; reminders on day 10 and day 14 (notifications, email + in-app); after day 15 the academy is **read-only** (all data kept, reads work, writes refused with "Choose a plan to keep working") until a plan is chosen — nothing is deleted. Monthly: **Starter AED 249, Pro AED 449 (most popular), Business AED 799, Enterprise from AED 2,500 (contact sales)**; yearly = 10 months for 12; plan limits unchanged. Every "Start free" CTA becomes "Start 15-day free trial" (header: "Start free trial"); "Book a demo" stays secondary. Existing Free academies were moved to a fresh 15-day Pro trial by tenancy migration 6.
