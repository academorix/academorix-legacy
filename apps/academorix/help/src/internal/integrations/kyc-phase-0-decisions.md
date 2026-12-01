# KYC / KYB — Phase 0 decision sheet (row 17.1)

Status: **drafted by Claude 2026-10-17, awaiting the owner's decision.** Tick or change each
"Proposal" line, add the date and your name in the last section, and tell Claude "17.1 decided".
Background: `apps/academorix/help/src/internal/integrations/identity-verification-kyc-kyb.md` (sections 3, 10 Phase 0, 12, 13);
vendor questions: `apps/academorix/help/src/internal/integrations/kyc-kyb-vendor-diligence.md`; architecture: ADR 0012.

The code already ships these proposals as its defaults (`services/platform/identity/verification/src/modules/verification/functions/domain.function.ts`,
policy version `2026-10-v1`), so nothing is live that the owner has not seen here. Each decision
below names the constant it changes; any change bumps `POLICY_VERSION` so older cases stay
explainable.

## D1. Launch countries

| | |
|---|---|
| Proposal | **UAE** at launch. **KSA** only once hosting moves to `me-central-1` (owner decision 5, 2026-10-11) and the vendor passes live KSA tests. Bahrain: not in scope until a customer asks. |
| Why | The pilot academies are in the UAE; UAE PASS (section 16) already covers UAE residents at sign-in, so document KYC is the fallback for people without UAE PASS. |
| Code | `LAUNCH_COUNTRIES` (today `null` = any country) becomes `["AE"]`, later `["AE", "SA"]`. |
| Your call | ☐ UAE only ☐ UAE + KSA ☐ other: ____ |

## D2. ID types accepted

| Country | Proposal |
|---|---|
| UAE | Emirates ID (citizens and residents); passport for non-residents (visiting coaches) |
| KSA (when in scope) | National ID (citizens); Iqama (residents); passport |
| Everyone | Passport as the universal fallback; a manual-review route when no document reads (plan §8) |

Driving licences are **not** accepted (not proof of identity for this purpose in our markets).
The vendor confirms each document in diligence row D3/D4 before go-live. ☐ Agree ☐ Change: ____

## D3. Who needs document KYC (document + selfie)

| Role | Proposal | Code |
|---|---|---|
| Coaches, staff, medical staff, DSL — anyone working with children | **Required** at staff onboarding (`staff_onboarding`) | `STAFF_ROLES = coach, staff, medical, dsl` |
| Tenant owners and admins | **Required** (`tenant_admin`) | `ADMIN_ROLES = owner, admin` |
| Guardians | **Not by default.** Only a policy-driven step-up (`guardian_step_up`), e.g. a custody dispute or a pickup-person change flagged by staff | purpose `guardian_step_up` |
| Athletes under 18 | **Never** a document or selfie; identity runs through the guardian | `subjectIsMinor` → `minor_subject` |
| Adult athletes | Not required | falls to `not_required` |

A verified identity never grants a permission and never marks a guardian relationship as
verified (plan §11 items 5 and 15). ☐ Agree ☐ Change: ____

## D4. When KYB (business verification) is required

| | |
|---|---|
| Proposal | **Before Academorix Pay is activated** (before the Stripe Connect payout account goes live), **not at trial or sign-up**. |
| Why | Stripe already runs its own KYB on the connected account; ours adds the trade-licence data for Settings → Business entity and ZATCA/VAT. Gating at trial adds cost ($2.00+ per KYB) to academies that may never convert. |
| Fallback | Free-zone and sole-establishment licences with no registry hit go to manual review with an uploaded licence (plan §13). |
| Code | Lands with 17.6 (Pay activation checks the academy's KYB case). |
| Your call | ☐ Before Pay ☐ At sign-up ☐ Other: ____ |

## D5. AML / sanctions screening

| | |
|---|---|
| Proposal | **Off by default** for both company and person screening. Academorix never holds academy money (direct charges, owner decision), so it is not the party with the AML obligation; Stripe screens the connected account. |
| Turn on only if | counsel, a contract, or a regulator says so in writing; then a written policy names the subjects, the match threshold and the human review of possible matches (plan §11 item 17). |
| Code | No AML module is called; there is no switch to flip. |
| Your call | ☐ Off ☐ On for: ____ |

## D6. Volumes for the quote (feeds diligence row D14)

Proposal for the pilot: about 20 staff KYC and 5 KYB a month, inside Didit's free 500 KYC; at 100
academies about 1,000 KYC + 100 KYB a month. KYC is one-time per person, repeated only when the
document expires or a step-up asks. ☐ Agree ☐ Change: ____

## Sign-off

| Decided by | Date | Changes from the proposal |
|---|---|---|
| | | |

After sign-off Claude sets `LAUNCH_COUNTRIES` and any role changes in `domain.ts`, bumps
`POLICY_VERSION`, updates `domain.test.ts`, and moves on to 17.6.
