# 0012 — Identity verification (KYC + KYB): `services/platform/verification`

- Status: Proposed (owner decisions 17.1 and vendor diligence 17.2 still open)
- Date: 2026-10-16
- Deciders: the owner (request 2026-10-15); BL 17.3
- Builds on: `apps/academorix/docs/src/internal/integrations/identity-verification-kyc-kyb.md`, ADR 0010 (placement), UAE PASS (REMAINING-TASKS §16)

## Context

UAE PASS covers verified identity at sign-in for UAE residents. Document and selfie KYC for everyone
else, and KYB for an academy before Academorix Pay payouts, needs a vendor. The plan proposes Didit
(KYC + KYB) as the first proof of concept and Veriff as the comparison. The platform must not be tied to
either, must not hold raw IDs or selfies, and must serve minors without ever asking a child for biometrics.

## Decision

1. **Placement.** One Encore service, `services/platform/verification` (product-agnostic: a second
   Figentra product needs it verbatim), own database, one Encore app (ADR 0033/0090: not NestJS, no
   separate deployable). Pure contract and rules live in `packages/academorix/domain/src/identity-verification`
   (ADR 0010: used by the service and by apps that show a badge).
2. **Orchestration is ours, the check is the vendor's.** The service owns cases, attempts, policy,
   consent, normalized outcomes, review decisions, audit and retention. Identity (`platform/identity`)
   keeps credentials and sessions; domain services decide what a result permits. A result is a fact
   (`VerificationSummary`), never a permission: **a verified business does not grant admin rights**, and a
   registry match does not prove the onboarding person may sign for it (`authority_not_proven`).
3. **Provider-neutral adapters.** `IndividualVerificationProvider` and `BusinessVerificationProvider` are
   separate interfaces (KYC and KYB differ); an adapter may implement one or both. Adapters return
   Academorix enums only: `VerificationStatus`, `ReasonCode`, minimized `facts`. No provider status name,
   no raw payload, crosses the adapter. KYB returns a parent decision plus linked parties; each party that
   policy requires gets its own individual case, linked to the parent.
4. **Statuses and reasons** are separate. 13 statuses with an explicit transition table
   (`canTransitionVerification`); terminal states re-open only through a new attempt, an appeal (`needs_review`) or
   re-verification. Reason codes carry the why; `possible_duplicate` and `data_mismatch` are restricted
   (reviewers only), the rest are safe for the subject.
5. **Policy versioning.** A `VerificationPolicy` per purpose (`staff_onboarding`, `guardian_step_up`,
   `tenant_admin`, `business_payouts`) with country list, checks, validity, evidence retention, attempt
   cap. A change is a new version; a case records the version it ran under. AML screening off by default.
   Policies ship with an empty country list until 17.1 is decided.
6. **Minors.** `allowMinorSubject` is `false` in the type: a child never submits a document or selfie; a
   guardian consents and the relationship is proofed separately (never inferred from a guardian's KYC).
7. **Events** are versioned (`version: 1`) on `encore.dev/pubsub` and carry ids, status, safe reasons,
   tenant, policy version and correlation id. No document data. Published from an outbox row written in
   the same transaction as the state change.
8. **Webhooks** are `api.raw` endpoints per provider: signature over the exact raw body, timestamp/replay
   check, idempotent by provider event id, queued durably. Provider secrets are `secret()` declarations,
   values set by the owner per environment.
9. **Tenancy.** Every table has `tenant_id`, RLS ENABLE + FORCE, and runs under `withTenant`. Tenant and
   subject come from `AuthData`, never from the request. Reviewer endpoints are platform-operator only,
   with MFA, and audited. A cross-tenant miss is `notFound`.
10. **Kill switch.** Each provider is behind a flag (settings service) so one can be turned off without a deploy.

## PII (goes into the service's `AGENTS.md`)

| Data | Where | Notes |
| --- | --- | --- |
| Document images, selfie, liveness video, biometric template | **Never stored by us** | stay at the vendor; shortest vendor retention; we keep only `evidenceRef` for deletion |
| Document number / personal ID number | **Never stored** | duplicate detection, if needed, uses a salted hash held by the vendor result, not a column of ours |
| Normalized facts (document country/type/expiry, adult yes/no) | `verification` DB | the subject, operators; never a tenant admin beyond the summary |
| Safe reason codes | case + summary | the subject and the requesting domain service |
| Restricted reason codes (`possible_duplicate`, `data_mismatch`) | case | reviewers only; never in events, summaries or notifications |
| Business registration number, tax id, ownership, directors, representative | `verification` DB, encrypted at rest | restricted business-onboarding data: operators and the academy's owner for their own tenant |
| Consent records (who, for whom, purpose, notice version, language, time, withdrawal) | `verification` DB | guardian, operators; append-only |
| Reviewer decisions and notes | `verification` DB | operators only; every read and write audited |
| Provider webhook events | minimized, short retention | no payload beyond ids unless an incident needs it |

## Retention

Per purpose and per data class (evidence, case metadata, consent, audit), set in the policy; no single
global number before counsel signs off (REMAINING-TASKS 18.8, 7.1). A deletion request deletes at the
vendor, removes our references, and leaves a minimal tombstone in the audit log.

## Consequences

- 17.4 builds the service against this contract; the Didit adapters implement the two interfaces and a
  fake adapter backs the tests, so no test needs a vendor credential.
- 17.1 (countries, roles, when KYB is required) and 17.2 (coverage, DPA, pricing) must land before any
  policy has a non-empty country list; nothing is enforced before that.
- Adding a vendor is one adapter plus a flag; no schema change.
