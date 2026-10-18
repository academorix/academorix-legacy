# Owner decisions (2026-10-18)

Answers to the section 8 questions of `/REMAINING-TASKS.md` and to the open spec 054 / 058 questions.
The open follow-ups are rows in `/REMAINING-TASKS.md`.

**General principle (owner):** every policy value is an academy setting. A decision below only fixes the **default**; the academy (or the platform, where noted) can change it.

## Decisions

| # | Decision | Answer | Rows unblocked / affected |
|---|---|---|---|
| D-3 | Who owns seasons | `services/academy/structure` (ADR-0010). `tenancy` keeps a read-only `SQLDatabase.named()` read. | 2.40, 2.54 |
| D-10 | Tenant suspension | Both manual (operator, ops console) and automatic. 14 days unpaid after Stripe retries: **read-only** (staff view / export only, families unaffected). 30 days: **suspended** (data kept). The owner is notified at each stage. Operator override. Payment restores access instantly. Thresholds are platform settings. | 2.41, 20.17, 2.71 |
| D-1 | Business types | Drive features and default roles. | 2.49 |
| D-9 | Private sessions | Defaults: 24 h free cancellation; late cancel or no-show = full fee. Both are academy settings (`privateSessions.cancelHoursBefore`, `privateSessions.noShowFee`). | 2.51, 4.36 |
| D-7 | Lockout | Step-up (second factor or magic link) after 5 failures in 15 minutes. An academy policy may tighten it. | 7.13 |
| D-2 | FX rate source | Card payments: Stripe's balance-transaction rate. Cash, transfer, manual and open invoices: ECB daily reference rate (cached daily). Store rate, source and `fetched_at`; frozen at transaction time. Reporting currency is an academy setting. Reports show original and converted amounts. | 2.48, 2.73 |
| D-5 | Form builder owner | A new small `services/platform/forms`, reusable by other products. People and enrolment are submission targets. | 12.37 |
| D-6 | Help content | Sanity, served at `academorix.com/help`. | 12.38 |
| D-4 | Self and peer assessment | Build now with coach reconciliation. Per-team setting. Peer assessment off by default under 13. Peers never see each other's ratings. Guardians see the child's self assessment and the coach's final. | 2.57 |
| D-8 | NFC | Android (`expo-nfc`) and iOS (Core NFC) now, plus fixed gate readers (academy API key) and a QR fallback. | 2.42, 4.41 |
| 8.13 | Billing model | One subscription per organization. The plan sets limits (academies, branches, active athletes, staff seats) and features (single plan catalogue). Extra branches or academies are add-on seats, billed automatically and shown before checkout. One invoice per organization with a line per academy / branch. Optional separate billing entity per academy (own VAT / CR, own invoice). Usage credits (AI, SMS, WhatsApp) are pooled per organization with per-academy caps. | 2.72 |
| 8.7 | Intercom region | EU. | 8.7 |
| 054 OD-1 | One app or two | One app with a staff persona. | 15.10 |
| 054 OD-2 | First open with several personas | Ask once per device, then remember per academy. | 15.10 |
| 054 OD-3 | Modules off in staging / production | Complete and turn on all of them now: `frontDesk`, `expenses`, `medicalRecords`, `messages`. `messages` is a full chat system end to end: 1:1, group and team threads; typing indicators; read receipts; delivery states; online presence; replies / threads; reactions; mentions; edit / delete; attachments; voice notes; image and link previews; search; pin / mute / archive; push with preview; offline send queue. The safeguarding rules stay: guardian copied on staff-to-under-18 threads, staff cannot delete, 7 y / 2 y retention, DSL oversight. | 2.70, 4.37 |
| 054 OD-4 | "Open in console" | One-time handoff token (60 s, single-use, bound to user and academy, deep-links to the record), plain Safari fallback. | 4.39 |
| 054 OD-5 | Offline pickup | Release is blocked; the academy's written fallback is shown (the text is an academy setting). | 15.10 |
| 054 OD-6 | Desk payments, day 1 | Cash (till, change, receipt, end-of-shift Z-report); external card terminal reference (reconciled); pay link / QR (hosted invoice link); card on file with confirmation. Tap to Pay is phase 2; the owner requests the Apple entitlement. | 4.38, 18.16 |
| 054 OD-7 | Shared-desk mode | All configurable: per-device toggle in a registered device list; idle relock minutes (default 2); unlock by Face ID / passcode / staff PIN; privacy cover hiding names and photos when idle; end-of-shift auto sign-out time; allow-list of desk actions; optional Guided Access / kiosk. | 4.40 |
| 8.8 | Operator identity | Named roster + passkey + 2FA, every action audited. Google Workspace SSO later. | 20.17 |
| 8.14 | Russian | Ship `ru` at launch with Cyrillic fonts, labelled beta until native review. | 11.22, 18.17 |
| 8.20 | Spec 050 | iPad: all orientations + split view. Account deletion: deactivate now, hard-delete after 30 days (cancellable); legally required records kept de-identified. Coach Notes tab: build. | 2.57 |
| 8.11 | Public branding by slug | Yes: name, logo and colours only. | 042 Q3 |
| 3D.1 | Desktop OS | macOS universal (notarized) + Windows x64 / arm64 (signed). Linux later. | 3D.1 |
| 3.8 | Bundle budget | Lock the current size (~1080 KiB initial) in CI; ratchet down 5 % per release. | 3.8 |
| 12.5 | Injuries | Link incidents to injuries. The injury keeps clinical data in `medical`; the incident keeps the event in `safety`. | 12.5 |
| 5.12 | SOC 2 | A Trust and security page listing only what is true (EU hosting, encryption, per-academy database isolation, 2FA / passkeys, audit logs, backups + PITR, DPA + sub-processors on request, security contact), plus "SOC 2 Type I: planned" (no date) and "security questionnaire on request". | 5.12, 5.15 |
| 5.11 | AI on the landing | Show as Beta, with credits per plan and an EU-inference note. | 5.11 |
| 8.12 | Stricter-only settings | Yes, tighten-only for security, safeguarding and retention keys. | 049 Q4 |
| 5.10 | Gulf prices | Convert the AED prices at today's rate and round to clean local price points for BHD / KWD / QAR / OMR. Editable in Studio. | 5.10, 5.16 |
| 8.5, 8.6 | Onboarding | Accept the built defaults: owner / admin get the setup checklist; others get profile + 2FA + first task. Sample data: 1 branch, 2 teams, 12 fake athletes, removable in one click. | 045 Q1, Q4, Q5 |
| 058 E.1 | Session entitlements confirmations | Accept all five recommended defaults in `docs/specs/058-session-entitlements-billing/brief.md` section 12. Revenue recognition default: on consumption (academy setting). Recorded in `docs/specs/058-session-entitlements-billing/decisions.md`. | 15.16 |
| 8.2 | Settings owner | Confirmed: `services/platform/settings`. | 049 Q1 |
| 10.7 | Old specs | Move `.agents/specs/001-041` to the `figentra/os` repo (not in this PR). | 10.8 |

## Addendum (2026-10-18): regional pricing guards

| # | Decision | Answer | Built |
|---|---|---|---|
| 20.17 | Academorix subscription: a VPN gains nothing | The price book is bound to the pinned `billing_country` (onboarding country), never IP or `CF-IPCountry` (landing display only). If the card issuing country, the Checkout billing address country or the VAT / TRN country maps to a MORE expensive book, the subscription is moved automatically to that book's Price for the same plan and interval (`create_prorations`), flagged `review_flag = 'country_mismatch'` with a note, audited and logged for ops. A cheaper book never applies. After the first payment the billing country changes only by an audited operator action. Stripe Radar reads `price_book` / `billing_country` metadata (rule in `docs/runbooks/integrations-and-secrets.md`). | `resolveChargeBook` in `@academorix/domain`; `services/platform/tenancy/country-guard.ts`; ops resolve action `POST /support/operator/tenants/:id/billing-review` (clear, re-quote, set country) |
| 20.18 | Academy → family pricing | Prices come from the branch / region and its currency, never the buyer's location (pinned by a test). Per-academy **resident pricing** is a setting (off by default): a percent or fixed discount per membership plan, for athletes whose residency is VERIFIED by a staff-verified, in-date identity document of an accepted type. Self-declared country never qualifies. Only the document id and status are used, never the number. Checked on every invoice: expired or revoked proof ends the discount at the next invoice, no clawback. Invoice line reads "Resident price — verified". | keys `pricing.residents.enabled`, `pricing.residents.discounts`, `pricing.residents.proof`; `services/money/commerce/resident-pricing.ts`; `people.residencyProof` |
