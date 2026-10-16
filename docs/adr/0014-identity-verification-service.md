# 0014 — Identity verification (KYC + KYB): `services/platform/verification`

- Status: Accepted (architecture and contract). Policy contents wait on the owner: launch countries, roles
  and when KYB is required (REMAINING-TASKS 17.1); vendor coverage, DPA and price (17.2); retention per
  data class (counsel, 18.8 / 7.1). Until then every policy has an empty country list and requires nothing.
- Date: 2026-10-16
- Deciders: the owner (request 2026-10-15, adapted in REMAINING-TASKS §17); Claude (design, row 17.3)
- Builds on: `docs/plans/identity-verification-kyc-kyb.md`, ADR 0006 (Academorix Pay), ADR 0010
  (placement), ADR 0011 (organizations, account-owned business entities), UAE PASS (REMAINING-TASKS §16)

## Context

UAE PASS covers verified identity at sign-in for UAE residents. Document and selfie KYC for everyone
else, and KYB for an academy's legal entity before Academorix Pay payouts, needs a vendor. The plan
proposes Didit (KYC + KYB) as the first proof of concept and Veriff as the comparison. The platform must
not be tied to either, must not hold raw IDs or selfies, and must serve minors without ever asking a child
for biometrics.

The plan was written for a NestJS service with Doppler secrets. This repo is one Encore app (services
grouped under `services/<group>/`), secrets are Encore `secret()`s, tenant data is Postgres with RLS
ENABLE + FORCE under `withTenant`, events are `encore.dev/pubsub` topics and webhooks are `api.raw`.

## Decision

1. **Placement.** One Encore service, `services/platform/verification`, with its own database, in the
   one Encore app (no separate deployable, no NestJS). It is a platform service: product rules (which
   role needs which check) are policies it is given, not code in it. The pure contract (statuses,
   reasons, policy shape and validation, events, adapter interfaces, KYB aggregation) lives in
   `@academorix/domain` → `src/identity-verification/` (ADR 0010: pure rules both apps and services need;
   apps read `VerificationSummary` for badges). It moves with the domain split like every other folder.
2. **Orchestration is ours, the check is the vendor's.** The service owns cases, attempts, policy
   versions, consent records, normalized outcomes, evidence references, review decisions, audit, retention
   and events. Identity (`platform/identity`) keeps credentials, sessions and MFA. Domain services decide
   what a result permits. A result is a fact (`VerificationSummary`), never a permission: **a verified
   business does not grant admin rights**, and a registry match does not prove the onboarding person may
   bind the entity (`authority_not_proven`; the representative's authority is its own check).
3. **Subjects.** A person subject is a user (`usr_…`), always an adult. A business subject is a legal
   entity (`ent_…`, `tenancy.business_entities`), which is account-owned and shared by the
   organization's academies (ADR 0011); its case carries `account_id` and uses the same account-isolation
   RLS shape as `business_entities`, so every academy of the organization sees one KYB result. Person
   cases are per academy: a coach in two academies is verified per academy (own consent, own policy);
   reuse across academies needs the subject's consent and is not in v1.
4. **Provider-neutral adapters.** `IndividualVerificationProvider` and `BusinessVerificationProvider` are
   separate interfaces; an adapter may implement both. Adapters return Academorix enums only
   (`ProviderOutcomeStatus`, `ReasonCode`, `PersonFacts`), never a provider status name or a raw payload.
   The decision is fetched server-side (`getDecision`); a client "success" callback is never trusted.
   KYB returns one parent decision with registry facts (each with its source: registry, document,
   declared) and linked parties; `partiesRequiringKyc` applies the policy (roles, UBO threshold) and each
   such party gets its own `business_party` case linked to the parent.
5. **Statuses and reasons are separate.** 13 statuses with an explicit transition table
   (`canTransitionVerification`): terminal states (`verified`, `rejected`, `expired`, `cancelled`) re-open
   only through a new attempt, an appeal (`needs_review`) or re-verification; every open state can be
   `cancelled` (consent withdrawn). Reason codes carry the why. `possible_duplicate`, `data_mismatch` and
   `screening_possible_match` are restricted (reviewers only); summaries and events go through
   `safeReasons` / `toVerificationSummary`.
6. **KYB aggregation.** `aggregateBusinessStatus`: the parent is `verified` only when the entity check is
   verified and every required party is verified; parties still working keep it `awaiting_user`
   (`linked_persons_pending`, `representative_pending`), which is not a failure; a rejected or expired
   required party sends it to `needs_review`, never to an automatic rejection. A missing officer or UBO
   from the registry is a coverage gap, not a rejection.
7. **Policy versioning.** A `VerificationPolicy` per purpose (`staff_onboarding`, `guardian_step_up`,
   `tenant_admin`, `business_payouts`, `business_party`): countries, person checks, AML flag (off by
   default), validity, retention per data class, attempt cap, notice version, KYB rules (accepted sources,
   parties needing KYC, UBO threshold, representative authority). A change is a new version
   (`isValidNextPolicyVersion`); a case records the version it ran under. `validateVerificationPolicy`
   refuses to switch a policy on (non-empty countries) while a retention class is undecided (`null`) or the
   notice version is empty, so nothing is enforced before the human decisions exist. A tenant may switch on
   only purposes the platform allows and can never lower a platform control.
8. **Minors.** `allowMinorSubject` is the literal `false`. `verificationRequirementFor` answers
   `guardian_route` for a minor: the guardian consents and, when a policy needs it, is verified as
   themself (`guardian_step_up`). The guardian ↔ child relationship is proofed separately and never
   inferred from a guardian's KYC result.
9. **Expiry.** A verified result lapses at the earlier of the policy validity and the document's expiry
   (`verificationExpiresAt`); a daily job moves it to `expired` and publishes
   `verification.reverification-required`.
10. **Events** are versioned (`version: 1`) on one topic, `verification-events`, discriminated by `name`
    (`VERIFICATION_EVENTS`; the plan's `guardian.*` / `organization.*` names fold into `verification.*`,
    the subject kind and `parentCaseId` tell them apart). They carry ids, status, safe reasons, tenant,
    subject id, policy version and a correlation id; no document data and no names. They are published
    from an outbox row written in the same transaction as the state change.
11. **Webhooks** are `api.raw` endpoints per provider (`/verification/webhooks/<provider>`): signature over
    the exact raw body, timestamp replay window (injected clock), idempotent by provider event id, then
    queued durably; a bad signature answers 401 and stores nothing (`WebhookVerificationError`). Provider
    secrets are `secret()` declarations, values set by the owner per environment.
12. **Tenancy and access.** Every tenant-owned table has `tenant_id` (business cases also `account_id`),
    RLS ENABLE + FORCE, and runs under `withTenant`. Tenant and subject come from `AuthData` and the
    server's own records, never from the request. Reviewer endpoints are platform-operator only, behind a
    least-privilege reviewer role with MFA, every read and decision audited (`ReviewDecision` needs a
    reason code). A cross-tenant miss is `not_found`. Isolation tests ship with each table.
13. **Kill switch.** Each provider sits behind a settings flag so it can be turned off without a deploy;
    with no provider on, `supports` is false and cases go to `needs_review` (manual path), never silently
    to `verified`.

## PII (copied into `services/platform/verification/AGENTS.md` when the service lands)

| Data | Where | Notes |
| --- | --- | --- |
| Document images, selfie, liveness video, biometric template | **Never stored by us** | stay at the vendor under the shortest vendor retention; we keep only an `EvidenceReference` to delete them |
| Document number / personal ID number, full date of birth, full name from the document | **Never stored** | duplicate detection uses the vendor's feature; an in-house keyed token would need its own ADR |
| Normalized person facts (document country / type / expiry, adult yes / no) | `verification` DB | the subject and reviewers; tenant admins and domain services see only the summary |
| Safe reason codes | case, summary, events | the subject, the academy's admins, the requesting domain service |
| Restricted reason codes (`possible_duplicate`, `data_mismatch`, `screening_possible_match`) | case only | reviewers only; never in events, summaries, notifications or analytics |
| Business registration number, tax id, registry facts, ownership, directors / UBOs, representative | `verification` DB, registration number encrypted at rest | restricted business-onboarding data: reviewers and the entity's organization owners / admins; never in events, logs or notifications |
| Consent records (who, purpose, legal basis, notice version, language, time, withdrawal) | `verification` DB, append-only | the person themself, reviewers |
| Reviewer decisions and notes | `verification` DB | reviewers only; every read and write audited |
| Provider launch URLs / SDK tokens | memory and the client only | short-lived; never logged or stored past expiry |
| Provider webhook events | `verification` DB, ids only | no payload beyond ids unless an incident needs it; short retention |

## Retention

Per purpose and per data class (`vendor_evidence`, `case_metadata`, `consent`, `review`,
`webhook_event`), set in the policy; no global number before counsel signs off. A deletion request deletes
at the vendor (`deleteEvidence`), removes our references, and leaves a minimal tombstone in the audit log.

## Consequences

- 17.4 builds the service on this contract: a fake adapter backs the tests (no vendor credential), the
  Didit adapters implement the two interfaces, the policy engine stores policy versions validated by
  `validateVerificationPolicy`.
- 17.5 builds the reviewer console on `REVIEW_ACTIONS` / `REVIEW_ACTION_STATUS`; 17.6 reads
  `VerificationSummary` for badges and gates (Pay activation reads the business summary, never a
  permission).
- Adding a vendor is one adapter plus a flag; no schema change.
- Person verification is per academy in v1, which can mean a second paid check for a coach working at two
  academies.

## Revival trigger

Revisit cross-academy reuse of a person result when a coach-at-several-academies case shows real cost,
and move the contract into a product-free `packages/figentra/*` package when a second product needs it.
