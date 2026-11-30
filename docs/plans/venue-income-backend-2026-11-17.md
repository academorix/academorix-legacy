# Venue income, the backend (wave 6; lane venue-build, 17 Nov 2026)

Source: `.claude/worktrees/WAVE-6-VENUE-INCOME-BRIEF.md` (the owner: "wave 6 OK, all twelve recommended answers are decisions";
its section 4 holds the fixed rules, section 5 the decisions that hold the wave together). This file is the backend plan; it
changes nothing a client sees while the flag is off.

**Flag:** `facilities.hireIncome`, off everywhere (`packages/academorix/api/src/flags.ts`). Off: every endpoint below answers
`not_found` and nothing is stored. Removal: when the owner launches Hire.

## Slices (each its own check request; money and consent are HIGH RISK)

| # | Slice | State |
|---|---|---|
| 1 | The pure rules: endings, who may hire, the booking window, extras, a quote's lines / totals / status flow (`packages/academorix/domain/src/facilities/hire-quotes.ts`, 18 tests on the brief's own figures) | built |
| 2 | Terms per space and the extras catalogue: tables, endpoints for managers (`facilities.manage`), audit, tests | next |
| 3 | Quotes: create a draft from a hire request (pricing + extras), number QT-year-NNNN per academy and year, status moves, "replaced" keeps the old link, accept freezes the price on the booking | after 2 |
| 4 | Hire requests from the academy site (public, an adult hirer, accepts the rules with a typed name; under-18 taking part = request for approval, nothing charged), accept online, pay to confirm through Pay | after 3; money: HIGH RISK |
| 5 | Sponsors: record, packages, refused kinds, artwork on a secure link, approval, boards, counts-only report (marketing / facilities, to be placed with the lead) | later |
| 6 | Resident academies: agreement between two academies, timetable and counts only across, rent through Pay | later; consent + cross-academy data: HIGH RISK |

## Data (slice 2 and 3; migration 4, new tables only, RLS ENABLE + FORCE like migration 3)

- `hire_terms` (resource id PK, tenant, scope, ending, min_minutes, lead_min_hours, lead_max_days, version, updated_*): one row
  per space for hire; no row = the space is not for hire.
- `hire_extras` (id, tenant, name, kind, price_minor, unit, space_ids json, backed_by json, active, version): price in the
  academy's currency; an extra backed by stock reserves on the one ledger (slice 3+).
- `hire_quotes` (id, number, kind, status, lines json, vat_mode, vat_rate_bps, deposit_minor, pay_to_confirm_bps, totals
  json, valid_until, price_version, hirer name / organisation / email, replaced_by, created_by, ...) and
  `hire_quote_counters` (tenant, year, last number): one number series per academy and year.

## Rules that bind this wave (from the brief, section 4)

- Money is integer minor units; the academy's prices to hirers are VAT included, invoices to sponsors and residents show VAT as
  a line; Academorix's own prices exclude VAT (VAT is added where the law requires it). A deposit is outside the VAT base. A quote is one document.
- Under 18 never hires; anyone under 18 taking part sends the request to the academy for approval and nothing is charged.
- The public sees only "Free to hire" or "Not available", never who or why. A hirer never learns where and when children's
  groups train. Across academies only the rented spaces' timetable and counts cross.
- No tracking, targeting or audiences for sponsors (counts only); refused sponsor kinds cannot be added; the academy approves
  every sponsor and artwork. People are never drawn; a referee is a line and a price.
- A hirer's name and email are personal data (an adult's contact details): listed in the facilities PII table, shown to
  `facilities.manage` staff only, never in analytics, notifications or audit values (the audit records ids and counts).
