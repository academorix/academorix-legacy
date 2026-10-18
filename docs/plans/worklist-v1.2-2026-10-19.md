# v1.2 Worklist — 2026-10-19

**Method:** Linear team ACA project v1.2 (P-ACA-43) cross-referenced with `REMAINING-TASKS.md` on origin/main and open/merged GitHub PRs. Open issues only (In Review, In Progress, Todo, Backlog; excluding Done/Cancelled/Duplicate). Sizes from PR additions+deletions where a PR exists, otherwise estimated from row scope.

**Note:** Yesterday's sync counted 84 open in v1.2 (Backlog 24, In Progress 34, In Review 26). Today's Linear query returns **50 open issues** (Backlog 26, In Progress 9, In Review 15, Todo 0). The delta is likely issues moved to Done since the sync.

---

## In Review (15)

| ACA id | Row | Title | PR/branch | Owner-only | Size | Depends on |
|--------|-----|-------|-----------|------------|------|------------|
| ACA-73 | 4.10 | Offline attendance/RSVP queue (SQLite, idempotency, conflict inbox) | #566 `bl/4-10` (+213/-3) | no | S (216) | — |
| ACA-132 | 11.4 | JSON-LD: Organization, WebSite (+SearchAction), SportsOrganization/LocalBusiness per academy, SportsEvent | #585 `bl/11-4` (+175/-56) | no | S (231) | — |
| ACA-135 | 11.7 | Short links + QR service: signed, expiring, revocable codes; UTM convention; scan analytics | #591 `bl/11-7` (+855/-0) | no | M (855) | — |
| ACA-143 | 11.16 | Store listings: localized ASO metadata, screenshots en/ar, deep-link previews | #583 `bl/11-16` (+78/-1) | **yes** — App Store / Play Console dashboards | S (79) | — |
| ACA-153 | 12.8 | Integrations app directory (cards, install, configure, permissions) and capability unlock | #589 `bl/12-8` (+91/-2) | no | S (93) | — |
| ACA-225 | 15.26 | Realtime: record-changed publishers for tenancy, people/athletes, scheduling, attendance | — | no | M (est.) | — |
| ACA-311 | 3D.17 | Shortcut system: global useShortcuts() bound from command-center registry; ContextMenu platform primitive | #572 `bl/3D-17` (+318/-217) | no | M (535) | — |
| ACA-312 | 3.17 | Console UI/UX polish to the best standard | #567 `bl/3-17` (+124/-50) | no | S (174) | — |
| ACA-313 | 4.23 | Native navigation chrome (Linear-style, Expo Router 57): Stack.Toolbar, NativeTabs.BottomAccessory, glass surfaces | #576 `bl/4-23` (+48/-18) | no | S (66) | — |
| ACA-314 | 4.24 | Mobile UI/UX polish to the best native standard | #575 `bl/4-24` (+227/-53) | no | S (280) | — |
| ACA-368 | 4.33 | Spec 050 push, links, privacy, performance: notification-tap routing, privacy cover, FlashList | #579 `bl/4-33` (+223/-3) | **yes** — device checks (APNs + FCM physical) | S (226) | 4.10 |
| ACA-369 | 4.34 | HeroUI Pro Native adoption: charts, timelines, layout, buttons + forms | #581 `bl/4-34` (+69/-32) | no | S (101) | — |
| ACA-373 | 11.21 | Share-surface gaps: AASA claims /join/*, apps/web /join/[token] route | #592 `bl/11-21` (+196/-34) | no | S (230) | — |
| ACA-428 | 4.36 | Mobile private sessions for families and adult athletes | #582 `bl/4-36` (+115/-21) | no | S (136) | — |
| ACA-49 | 3.13 | Tauri desktop app — expanded into §3D | — | **yes** — certs, signing, store decisions | M (est.) | 3D.1, 3D.11 |

---

## In Progress (9)

| ACA id | Row | Title | PR/branch | Owner-only | Size | Depends on |
|--------|-----|-------|-----------|------------|------|------------|
| ACA-63 | 3D.11 | Signing: Apple Developer ID certificate + notarization, Windows code-signing, Linux GPG; updater signing key pair | — | **yes** — Apple certs, key passwords in Infisical | M (est.) | 3D.1 |
| ACA-222 | 15.23 | Tenant CMS pages (policies, terms) and finish custom-domain serving: host → tenant lookup + TLS via Cloudflare for SaaS | — | **yes** — Cloudflare for SaaS config | M (est.) | 15.22, 20.39 |
| ACA-361 | 4.26 | Spec 050 tablet layout: centred auth frame, iPad sidebarAdaptable NativeTabs, master/detail | — | **yes** — physical iPad device check | M (est.) | — |
| ACA-364 | 4.29 | Spec 050 visual + accessibility: compare-screenshots.mjs, baselines, Accessibility Inspector audit | — | no | M (est.) | 4.28 |
| ACA-371 | 7.10 | Tenant erasure, remaining slices: fresh-2FA step-up, console UI, per-service handlers | #638 `bl/7-10-tenant-erasure` (+4345/-2) | no | L (4347) | — |
| ACA-375 | 12.27 | Dashboard Studio: widget registry, grid, customiser, layout persistence | #614 `bl/12-27` (+204/-10) | no | S (214) | — |
| ACA-376 | 12.28 | People 360 + import: one frame for athlete/guardian/staff/coach, CSV import as bulk invites | #609 `bl/12-28` (+732/-108) | no | M (840) | — |
| ACA-377 | 12.29 | Development + Competition IA: Assessments and Progress & skill cards as distinct areas | #613 `bl/12-29` (+594/-1) | no | S (595) | — |
| ACA-406 | 2.48 | Multi-currency reporting: fx_rate_to_reporting + reporting_amount_minor on invoices/payments/refunds | #639 `bl/2-48-multi-currency` (+443/-2) | no | S (445) | 2.73 |

---

## Todo + Backlog (26)

| ACA id | Row | Title | PR/branch | Owner-only | Size | Depends on |
|--------|-----|-------|-----------|------------|------|------------|
| ACA-26 | 2.17 | Calendar OAuth live (Google/Microsoft ids + secrets + scope verification); commit migration 3 | — | **yes** — Google/Microsoft OAuth app secrets | M (est.) | — |
| ACA-48 | 3.12 | Set VITE_POSTHOG_KEY | — | **yes** — PostHog dashboard key | S | — |
| ACA-50 | 3.14 | Workspace hosts: decide .app vs .com; wildcard DNS | — | **yes** — DNS / domain decision | S | 15.22–15.23 |
| ACA-51 | 3.15 | Dynamic branding: verify end to end on staging | — | no | S | — |
| ACA-70 | 4.7 | App Store Connect API key (needs Admin / Account Holder) | — | **yes** — App Store Connect dashboard | S | — |
| ACA-72 | 4.9 | Apple team transfer to Figentra | — | **yes** — Apple Developer account transfer | S | — |
| ACA-83 | 4.20 | Demo portraits for the seed: Gemini/Bedrock generators blocked on billing | — | **yes** — billing / stock photo download | M (est.) | — |
| ACA-97 | 6.2 | GitHub environments production/mobile-production with reviewers; Turbo remote cache | — | **yes** — GitHub org settings | S | — |
| ACA-106 | 7.2 | Threat model + external pen test | — | **yes** — third-party pen test | M (est.) | — |
| ACA-109 | 7.5 | Marketing consent texts, Arabic STOP keywords, promo opt-in, TDRA sender ID, Meta templates | — | **yes** — legal counsel + TDRA/Meta | M (est.) | — |
| ACA-124 | 9.11 | Real testimonials/logos (case studies are illustrative) | — | **yes** — owner provides real testimonials | S | — |
| ACA-128 | 10.4 | Specs 042–049: worktree tasks.md files never reached the repo | — | no | S | — |
| ACA-176 | 13.11 | Email: keep React Email rendering internal; send rendered HTML + text via Resend | — | no | M (est.) | 13.4 |
| ACA-180 | 14.1 | Hooks generator reads the endpoint registry (14.17): TanStack hooks, query keys | — | no | M (est.) | 14.17 |
| ACA-181 | 14.2 | Hooks/Refine generation as a stage of figentra encore compose | — | no | M (est.) | 14.1 |
| ACA-188 | 14.9 | Encore partnership scoping: extension API, durable workflows, multi-package app assembly | — | **yes** — Encore partnership conversation | S | — |
| ACA-197 | 14.18 | Consolidate ~15 hand-rolled service outboxes into the workflow engine's outbox | — | no | L (est.) | 14.9 |
| ACA-241 | 15.42 | Staff head-coach-only console role: consoleRoleOf returns coach only for the coach grant | — | no | S | — |
| ACA-255 | 16.7 | Academy KYB (trade licence): research and pick the source | — | **yes** — UAE PASS corporate / registry access | M (est.) | 16.1 |
| ACA-272 | 18.9 | Bedrock model access for the AI engine | — | **yes** — AWS account + Bedrock model access request | S | 18.5 |
| ACA-273 | 18.10 | WhatsApp Cloud API account: Business verification, app, phone number, system user token | — | **yes** — Meta Business verification + dashboards | M (est.) | — |
| ACA-448 | 2.13 | (remaining slices) Staff transfers: approvals inbox, grants re-point, clash check, timeline, console tab | — | no | M (est.) | 2.13 |
| ACA-479 | 18.16 | Request the Apple Tap to Pay on iPhone entitlement | — | **yes** — Apple Developer entitlement form | S | — |
| ACA-483 | 2.53 | (follow-up) Fix the broken squads.test{} file name so vitest runs the lineup tests | — | no | S | 2.53 |
| ACA-486 | 2.20 | (follow-up) Update stale docs: AI.md section 8.2 and ANALYTICS.md say no Phase 2 endpoint exists | — | no | S | 2.20 |
| ACA-490 | 4.34 | (remaining slices) HeroUI Pro Native adoption: workstreams A, B and the rest of C and D | — | no | M (est.) | 4.34 |

---

## Counts

| State | Count |
|-------|-------|
| In Review | 15 |
| In Progress | 9 |
| Todo | 0 |
| Backlog | 26 |
| **Total open** | **50** |

---

## Flagged

### Open issue but apparently landed PR

- **ACA-143** (11.16 Store listings): row says "Slice landed (#319)…" — open PR #583 (`bl/11-16`, 79 lines) is the remaining slice. Not fully landed.
- **ACA-49** (3.13 Tauri desktop app): row says "expanded into §3D below" — the row itself is a pointer; the actual work is 3D.1 (Done) and 3D.11 (In Progress, ACA-63). Flagging for possible closure as superseded.

### L-sized issues needing slices

- **ACA-371** (7.10 Tenant erasure): PR #638 at 4,347 changed lines. Needs slicing into per-service handler PRs.
- **ACA-197** (14.18 Consolidate outboxes): estimated L (~15 service outboxes to consolidate). No PR yet; needs slicing by service.

### Sync discrepancy

Yesterday's sync counted 84 open; today's Linear query returns 50. The 34-issue delta is likely issues moved to Done since the sync (Linear shows many Done issues in v1.2). No Todo-state issues exist in the project.
