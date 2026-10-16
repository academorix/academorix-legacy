# verification — agent guide

Provider-neutral identity verification (backlog 17; ADR 0012; plan `docs/plans/identity-verification-kyc-kyb.md`).
Product-agnostic: it returns a result, the domain service decides what it permits. A verified business never grants admin rights.

- Tenant, subject and academy root come from `AuthData` only. Tenant tables: `withTenant` + RLS ENABLE + FORCE.
- Provider status names, warning codes and payload fields never leave `providers/<name>.ts`.
- Every state change goes through `store.ts` (`moveCase`, `applyUpdate`); audit + domain events are staged in the outbox in the same transaction.
- Webhooks: HMAC over the whole body (never Didit's envelope-only `X-Signature-Simple`), 300 s replay window, ledger keyed by provider event id, ordering by the provider's record time; tenant from our own `verification_session_routes`, never from the body.
- Policies (`policy.ts`) are append-only versions; a change is a new version + a new pinned hash.
- Service middlewares: `humanOnly`, `readOnlyGuard`, `impersonationGuard`; the member-side writes also refuse `actingFor` (an operator under support access never starts or changes a document / selfie check). The public webhook is outside them.
- Minors: never a subject; an under-18 result is never auto-verified (`minor_subject` → review).
- Secrets: `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId` (`secrets.ts`); values set by a human.
- Never store or log a document image, selfie, biometric, name, date of birth, document / registration / tax number or a full provider response.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Case (subject user id, purpose, claimed country, status, reason codes, policy version + hash) | `verification_cases` | the subject; owner / admin see status + **safe** reasons; restricted reasons (`possible_duplicate`, `data_mismatch`) never leave the service (reviewers, 17.5) |
| Person facts (document country / type / expiry, adult yes-no) | `verification_cases.facts` | the subject only; derived at the provider boundary, DOB / name / number dropped there |
| Business facts (registry legal name, status, provenance, **last 4** of the registration number, ownership coverage) | `verification_cases.facts` | restricted: the academy's owners; full registration / tax number never stored |
| Key people (provider party id, roles, ownership in basis points, provenance, check status) | `verification_parties` | owner / admin; no name, email, phone or DOB |
| Provider session id, attempt result | `verification_attempts`, `verification_session_routes` | ids and normalized results only |
| Evidence reference + deletion deadline / erasure flag | `verification_evidence` | a pointer to provider-held evidence; deleted at the provider by the evidence job, tombstone in the audit log |
| Consent (who, notice version, locale, time, withdrawal) | `verification_consents` | append-only except `withdrawn_at` |
| Outbox (audit + `verification-changed` messages) | `verification_outbox` | ids, statuses, safe reasons; published rows deleted after 7 days |
| Webhook ledger (provider event key, outcome) | `verification_webhook_events` | global, no personal data |
