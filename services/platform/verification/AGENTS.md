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
- Requirement register (ACA-2444, `requirements.ts`, `requirement-domain.ts`): owner / admin send a
  `requirement_document` upload (their own) per kind and requester; Ops reviewers use the review
  gate above. A document is opened only through `files.ownedFileUrl` (5 minutes), and each opening
  is recorded in the academy's audit log (`record.viewed`) and the operator trail before the link is
  returned. A reference is masked to its last 4 everywhere; the full value only through the reveal
  (step-up + operator reason), whose audit record and trail line carry the reason, never the value.
  Decisions need step-up and an operator reason; reject / send again also carry the reason the
  academy sees. The operator's reason never reaches the academy. Stripe's "currently due" items are
  not copied here: the board reads them from commerce (keys only, never a value).
- Asking an academy for a document (`askRequirement`, `POST /verification/review/academies/:id/requirement-asks`):
  the review gate, step-up and an operator reason; the path names the academy asked (Ops works
  across academies, as support's `/support/operator/tenants/:id/…` do), and the academy's root comes from tenancy as that academy. The requirement opens
  as `asked` (not in the review queue until the academy sends), the history records `ask` with the
  reason (reviewers only), the audit record is `requirement.asked` (who, when, why, kind, requester)
  and the trail has a line. The academy's owners and admins (iam holders at the root) get
  `account.requirement_requested`, in-app and email, naming the kind only: never a value, a document
  or the reason. The academy answers with its own upload (`submitRequirement`), which joins the asked
  requirement. Asking again while the same kind and requester is open is refused.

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
| Requirements (kind, requester, state, document file id, reference, sender, academy-facing reason) | `requirements` | the academy's owners / admins and Ops reviewers (`verification_review`); the reference is shown masked (last 4) and revealed in full only with step-up + reason, audited without the value; the document stays in the private bucket and is signed for 5 minutes per audited opening |
| Requirement history (actor, action, file id, academy reason, operator reason, state before / after) | `requirement_decisions` | append-only; the operator's reason is for reviewers only and never reaches the academy; an `ask` entry carries the asking reviewer and their reason, no file |
| "Document asked for" notice (requirement id, kind) | `platform/notifications` inbox + the `event-notice` email | the academy's owners and admins; the kind only, never a value, a document or the reviewer's reason |
