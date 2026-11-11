# verification — agent guide

Provider-neutral identity verification (backlog 17; plan `docs/plans/identity-verification-kyc-kyb.md`).
Product-agnostic: it returns a result, the domain service decides what it permits.

- Tenant, subject and academy root come from `AuthData` only. Case tables: `withTenant` + RLS ENABLE + FORCE.
- Provider status names never leave `providers/<name>.ts`; the domain speaks `domain.ts` statuses and reasons.
- Webhooks: signature over the raw body + replay window, ledger keyed by provider event, forward-only status.
- Kill switch: new sessions only start while `verification.provider.<key>` is on (`activeKycProvider()`); webhooks use `kycProvider()` so in-flight results still land.
- Secrets: `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId` (`secrets.ts`); values set by a human.
- Retention: `retention.ts` (cron in `jobs.ts`) is the only cross-academy read (bypass clause); provider delete first, then mark.
- Events: `verification-case-decided` v1 (`events.ts`) on terminal results — ids, status, reason code only.
- Review console (17.5, `review.ts`): Operator Flag + second factor + roster capability `verification_review`, else `not_found`. `withPrivileged` (bypass clause) only for the reviewer queue and case reads; decisions write through `withTenant` in the case's academy.
- KYB (`kyb.ts`): owner / admin only; the business case has no subject user. Its status is `aggregateKyb` over the entity result and the required people's own cases — never set it directly.
- Never store a document image, selfie, biometric or full provider response; never log them.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Case (subject user id, purpose, claimed country, status, safe reason) | `verification_cases` | subject and owner / admin only; no name, DOB or document number |
| Provider session id, attempt result | `verification_attempts` | ids and normalized result only |
| Evidence reference + deletion deadline | `verification_evidence` | a pointer to provider-held evidence, never the evidence |
| Consent (who, notice version, locale, time) | `verification_consents` | append-only; withdrawal sets `withdrawn_at` |
| Reviewer decisions + subject appeals (actor, action, reason code, notes, status before / after) | `verification_reviews` | append-only; reviewers only (notes never reach the subject or the audit log; restricted codes such as `suspected_fraud` reach the subject as no reason) |
| KYB parties (business case, member user id or null, role, required, linked case, source, opaque `person_ref` for provider-named people) | `verification_parties` | owner / admin only; no name, DOB or ownership share; `person_ref` is a keyed hash, not reversible to a name; the matching email is used transiently and never stored |
| Webhook ledger (provider event key) | `verification_webhook_events` | global, no personal data |
