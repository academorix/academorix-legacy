> Archived 2026-11-17. Snapshot of Linear team ACA on 2026-10-19; replaced by `REMAINING-TASKS.md` and Linear.

# Worklist — Linear team ACA, project "Later" (2026-10-19)

- **Date:** 2026-10-19
- **Sources:** Linear MCP (team ACA, project "Later", states In Review / In Progress / Todo / Backlog — Done and Canceled excluded) + `REMAINING-TASKS.md` @ `origin/main` (9ce721e2) for row text, owner markers, size hints and dependency wording + `gh pr list --repo figentra/academorix --state open` for branch → PR mapping.
- **Scope rule:** every open issue in the project is a row here; no other project touched.

## Counts per state

| State | Open issues |
|---|---|
| In Review | 8 |
| In Progress | 9 |
| Todo | 1 |
| Backlog | 21 |
| **Total open** | **39** |

(Last sync expected ~41 with 10 In Review; actual today is 39 with 8 In Review — two issues left those states since. Done in the project: 49.)

Ordering: In Review → In Progress → Todo → Backlog; within each group, dependencies before their dependents. Cross-group dependencies are named in the Deps column.

Legend — owner-only: **yes** = only the owner (or a third party) can move it; **partly** = an owner step is embedded but Claude can do the rest; **no** = Claude/CI agent only. Size: S < ~300 changed lines · M < ~2,000 · L = larger → needs slicing.

## Worklist

| # | Issue | Title | State | Linked PR / branch | Owner-only | Size | Deps |
|---|---|---|---|---|---|---|---|
| 1 | ACA-425 | 2.67 Tenant-defined formations (§11.2) — `studio_formations`, save-as-formation, lineup version pinning | In Review | PR #569 (`bl/2-67`, draft) | no | M | — |
| 2 | ACA-427 | 2.69 Search interface on `pg_trgm` (§10.13) — one search contract per service, ⌘K fan-out | In Review | PR #559 (`bl/2-69`, draft) | no | M | — |
| 3 | ACA-144 | 11.17 Web app PWA: manifest, icons, per-academy theme colour, install prompt, web push | In Review | PR #590 (`bl/11-17`, draft) | no | M | — |
| 4 | ACA-157 | 12.12 Studio AI: tool definitions on `platform/ai` + proposal → preview → apply/reject UI | In Review | PR #594 (`bl/12-12`, draft) | no | M | — |
| 5 | ACA-158 | 12.13 OCR / document processing service (passport, ID, visa, certificates, invoices, receipts) | In Review | PR #596 (`bl/12-13`, draft) | no | M (est) | — |
| 6 | ACA-159 | 12.14 Journey engine (definitions, conditions, step types, progress, analytics) on onboarding runs | In Review | PR #599 (`bl/12-14`, draft) | no | M (est) | — |
| 7 | ACA-162 | 12.17 Discounts applicable to registrations and payment plans, not only order kinds | In Review | PR #602 (`bl/12-17`, draft) | no | M | — |
| 8 | ACA-165 | 12.20 Status semantics: eligibility and attention as separate dimensions | In Review | PR #600 (`bl/12-20`, draft) | no | S | — |
| 9 | ACA-422 | 2.64 Image derivatives in `services/platform/files` (bounded WebP variants after clean verdict) | In Progress | PRs #637 + #557 (`bl/2-64*`, drafts) | no | M | — |
| 10 | ACA-315 | 12.24 Shot & event maps (2.5D replay, tagging, zone stats; post-launch) | In Progress | PR #611 (`bl/12-24`, draft) | no | L — needs slicing (slices ongoing) | — |
| 11 | ACA-316 | 12.25 Stylised player avatars (consent-gated; post-launch) | In Progress | PR #607 (`bl/12-25`, draft) | partly — owner: DPIA sign-off + photo-consent policy (7.8); Claude builds the fake-provider pipeline | L — needs slicing | 7.8 (guardian photo consent) |
| 12 | ACA-233 | 15.34 Player-card follow-ups (server `can.assess`, past-season enrollments, drawer panel, Footbar pre-fill, card-as-image) | In Progress | none found | no | M | — |
| 13 | ACA-240 | 15.41 Spec 055 academy community (feed, stories, live streaming) — idea only; write the spec before any build | In Progress | none found | no | M (spec only; the build itself is L) | — |
| 14 | ACA-390 | 15.52 Spec 057 wave 5 — MVP recommendations (V.41–V.47: smart RSVP, digests, workload insights, nudges, arrivals board, branding check, quick wins) | In Progress | none found | no | L — needs slicing | 15.19, 15.20, 15.21, 15.51 (earlier 057 waves) |
| 15 | ACA-391 | 15.53 Spec 058 Phase 2 (v1.2): E.34–E.41 (family invoice, promotions, make-up credits, freeze, up/downgrade, waitlists, dunning ↔ units, reporting) | In Progress | none found | no | L — needs slicing | 15.16, 15.17, 15.18 (Phase 1) |
| 16 | ACA-392 | 15.54 Spec 058 Phase 3 (later): E.42 AI billing assistant, E.43 demand forecasting, E.44 plan recommendations | In Progress | none found | no | L — needs slicing | 15.53 (ACA-391) |
| 17 | ACA-386 | 14.24 Structure Wave D (hybrid exports): pilot `backend-kit` with tsdown + `academorix-source` condition | In Progress | none found | no | M (est) | 14.23 Wave C (ACA-385) |
| 18 | ACA-385 | 14.23 Structure Wave C (after encore-compose ships): pilot one small service as `packages/academorix/<name>`, then one group per PR | Todo | none found | no | L — needs slicing | 14.22 (encore-compose hand-off), 14.10 |
| 19 | ACA-103 | 6.9 `LHCI_GITHUB_APP_TOKEN` missing in Infisical `/ci` (Lighthouse works without it) | Backlog | none found | yes — secret value set by a human in Infisical | S | — |
| 20 | ACA-308 | 8.19 Academorix Pay checks before go-live (BL 2.28, ADR 0006): Stripe UAE rates, KSA/Bahrain Connect support, mada / Benefit | Backlog | none found | yes — Stripe dashboard / account checks | S | — |
| 21 | ACA-121 | 9.8 Printer proof of CMYK/Pantone (Volt out of gamut → test PANTONE 802 C) | Backlog | none found | yes — physical proof from a 3rd-party printer | S | — |
| 22 | ACA-477 | 10.8 Move `.agents/specs/001–041` to the `figentra/os` repo (PRs in both repos; remove here after the move lands) | Backlog | none found | no | S | related ACA-130 |
| 23 | ACA-277 | 18.14 GitHub repo hygiene: tick *delete branch on merge* | Backlog | none found | yes — GitHub repo settings toggle | S | — |
| 24 | ACA-480 | 18.17 Native Russian review of the `ru` strings to lift the beta label (11.22) | Backlog | none found | yes — native-speaker review (owner / 3rd party) | S | follows landed 11.22 |
| 25 | ACA-80 | 4.17 Delete the unused Play drafts `com.academorix.app` and `com.academorix.coach` | Backlog | none found | yes — Play Console dashboard | S | — |
| 26 | ACA-82 | 4.19 Native rebuilds: dev-client rebuild for `modules/subject-lift`; `expo prebuild` + `run:ios` for icon/splash | Backlog | none found | partly — runs on the owner's machine (pod install / expo run) | S | — |
| 27 | ACA-27 | 2.18 Footbar live (tier, client id, fixtures from the first real response) | Backlog | none found | partly — owner obtains Footbar tier + client id; Claude wires fixtures | M (est) | — |
| 28 | ACA-274 | 18.11 ZATCA onboarding (KSA e-invoicing Phase 2; for 2.19) — per Saudi VAT-registered issuer, OTP → CSR → CSID | Backlog | none found | yes — ZATCA fatoora portal, ERAD credentials + OTP | S | needed by 2.19 (ACA-28) |
| 29 | ACA-28 | 2.19 ZATCA Phase 2 + UAE e-invoicing (needs Saudi VAT number) | Backlog | none found | partly — owner supplies the Saudi VAT number | L — needs slicing | 18.11 (ACA-274) |
| 30 | ACA-179 | 13.15 Figentra CI generates the pipelines (post-launch, with `docs/plans/structure-v2.md` and the encore-compose plan) | Backlog | none found | no (CI agent) | M (est) | 14.22 (encore-compose), 14.23 (ACA-385); post-launch |
| 31 | ACA-168 | 12.23 Package structure for domains/UI primitives (`packages/domains/*`, tables/drawers/dashboards) | Backlog | none found | no | L — needs slicing | ADR 0010 Wave C = 14.23 (ACA-385) |
| 32 | ACA-183 | 14.4 Move the remaining domains to generated hooks, one brief per domain (~56 files) | Backlog | none found | no | L — needs slicing | 14.1, 14.2, 14.3 |
| 33 | ACA-184 | 14.5 Generated Refine data provider from the resource map; delete the hand-written one | Backlog | none found | no | M | 14.1 |
| 34 | ACA-185 | 14.6 Generate the `AcademorixClient` interface + fixture adapter skeleton; delete the duplicates | Backlog | none found | no | M | 14.1 |
| 35 | ACA-190 | 14.11 Publish tier 1 as `@figentra/encore-*` (tenancy + RLS + isolation kit, outbox, idempotency, audit, prefixed ids + pagination) | Backlog | none found | no | M (est) | 14.10 |
| 36 | ACA-191 | 14.12 Tier 2: authz `check()`, MikroORM adapter, webhook intake, realtime presence fan-out, vault sync, per-tenant settings, API → MCP tools, privacy ops | Backlog | none found | no | L — needs slicing | 14.11 (ACA-190) |
| 37 | ACA-192 | 14.13 Publish the generator as `@figentra/encore-query` (TanStack hooks + Refine adapter) | Backlog | none found | no | M | 14.1–14.2, 14.10 |
| 38 | ACA-193 | 14.14 Tier 3 with Encore: durable workflows/sagas, extension hooks, multi-package app assembly, per-tenant data residency | Backlog | none found | partly — needs Encore upstream agreement (owner row 14.9) | L — needs slicing | 14.9 (owner), 14.11 (ACA-190), 14.12 (ACA-191) |
| 39 | ACA-228 | 15.29 Extend the catalog-coverage guard to permissions + flags | Backlog | none found | no | S (est) | — |

## Notes

- **PR mapping:** `bl/<row-id>` branches matched via `gh pr list`; the eight In Review issues all have open draft PRs, as do 2.64, 12.24 and 12.25 in In Progress. No open PR was found for the other rows.
- **Dependencies** come from the row text ("needs X", "after Y") and Linear relations (only ACA-477 carries one — `relatedTo` ACA-130, non-blocking). Cross-project rows cited (e.g. 14.1, 14.9, 14.10, 14.22, 7.8) live outside project "Later".
- **Skipped / undetermined:** sizes marked "(est)" where the row text gave no reliable line-count signal; ACA-240 is sized for the spec-writing step only.
